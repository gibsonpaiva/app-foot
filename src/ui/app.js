import './styles.css';
import './library.css';
import { createCareer, startMatch, tickMatch, forcedSubs, autoLineup, restedLineup, savePreset, deletePreset, applyPresetTactics, previewFormation, confirmFormation, setFormation, swapPlayer, setTactic, nextSeason, chooseClub } from '../game/index.js';
import { ensureMarket, findPlayer, negotiation, makeOffer, setForSale, offers, respondOffer, advanceDay } from '../game/market.js';
import { marketView, offerSheet, counterSheet, sellSheet, freshMarket, parseAmount, readFilters } from './market.js';
import { h,n,pad,club,icon,brand,href,link,button,heading,empty,badge } from './kit.js';
import { duelsAgainst,latestThree } from '../game/duels.js';
import { picker,home,agenda,classification,seasonView,careerView,duelSheet,duelList } from './league.js';
import { statistics,presetSheet,squad,profile,formationSheet,playerSheet,playerCard } from './squad.js';
import { BUILD } from '../version.js';
import { soundOn,setSound,unlockAudio,whistle,goalCheer } from '../audio.js';
import { matchView,pauseSheet,updateMatch,installView } from './match.js';

const mounts=new WeakMap();
const primary=[['inicio','Início'],['elenco','Elenco'],['partidas','Partidas'],['classificacao','Classificação'],['mercado','Mercado']];
const secondary=[['carreira','Carreira'],['historico','Histórico'],['instalar','Instalar app']];
const titles=Object.fromEntries([...primary,...secondary,['clubes','Escolha de clube'],['ao-vivo','Partida ao vivo'],['resumo','Súmula'],['perfil','Perfil'],['estatisticas','Estatísticas'],['temporada','Fim de temporada']]);
const group={clubes:'inicio',perfil:'elenco',estatisticas:'elenco','ao-vivo':'partidas',resumo:'partidas',temporada:'historico'};
const period=60000/90;
const message=e=>e instanceof Error ? e.message : 'Não foi possível concluir a operação.';
// Cartão do jogador: mouse ou foco de teclado abrem na hora; no toque, só segurando 500 ms.
function playerCards(root,content,signal) {
  const card=document.createElement('div');
  card.className='player-card';card.id='af-player-card';
  card.setAttribute('role','tooltip');card.setAttribute('popover','manual');
  let anchor=null, byKey=false, keyboard=false, touch=false, press=null, held=null, timer=0;
  const target=el=>el?.closest?.('[data-card]');
  function cancelPress() {clearTimeout(timer);press=null;}
  function hide() {
    cancelPress();
    anchor?.removeAttribute('aria-describedby');
    anchor=null;card.remove();
  }
  function place() {
    const box=anchor.getBoundingClientRect(), gap=8, width=card.offsetWidth, height=card.offsetHeight;
    const above=box.top-height-gap, y=above>=gap?above:box.bottom+gap;
    card.style.left=`${Math.max(gap,Math.min(box.left+(box.width-width)/2,document.documentElement.clientWidth-width-gap))}px`;
    card.style.top=`${Math.max(gap,Math.min(y,innerHeight-height-gap))}px`;
  }
  function show(el,fromKey=false) {
    hide();
    const html=el.isConnected&&content(el.dataset.card);
    if (!html) return;
    anchor=el;byKey=fromKey;card.innerHTML=html;
    // Dentro do dialog modal, o resto da página fica inerte; o popover põe o cartão por cima dele.
    (el.closest('dialog')||root).append(card);
    card.showPopover?.();
    el.setAttribute('aria-describedby',card.id);
    place();
  }
  // Rolagem e redimensionamento fecham; o cartão do teclado acompanha, pois o Tab também rola a tela.
  function follow() {
    cancelPress();
    if (!anchor) return;
    if (byKey) place(); else hide();
  }
  function release(e) {
    if (e.pointerType==='mouse'||!e.isPrimary) return;
    hide();
    const el=held;
    if (el) setTimeout(()=>{if(held===el)held=null;},400);
  }
  const on=(node,type,fn)=>node.addEventListener(type,fn,{signal,capture:true});
  on(root,'pointerover',e=>{const el=target(e.target);if(e.pointerType==='mouse'&&el&&!el.contains(e.relatedTarget))show(el);});
  on(root,'pointerout',e=>{if(e.pointerType==='mouse'&&anchor&&target(e.target)===anchor&&!anchor.contains(e.relatedTarget))hide();});
  on(document,'pointerdown',e=>{
    if (!e.isPrimary) return;
    keyboard=false;held=null;hide();
    touch=e.pointerType!=='mouse';
    const el=target(e.target);
    if (!touch||!el||!root.contains(el)) return;
    press={id:e.pointerId,x:e.clientX,y:e.clientY};
    timer=setTimeout(()=>{show(el);held=el;},500);
  });
  on(document,'pointermove',e=>{if(press&&e.pointerId===press.id&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>10)cancelPress();});
  on(document,'pointerup',release);
  on(document,'pointercancel',release);
  // Soltar depois de segurar não pode abrir o perfil nem efetivar a substituição.
  on(root,'click',e=>{if(held?.contains(e.target)){e.preventDefault();e.stopImmediatePropagation();held=null;}});
  on(root,'contextmenu',e=>{if(touch&&target(e.target))e.preventDefault();});
  on(root,'dragstart',e=>{if(target(e.target))e.preventDefault();});
  on(root,'focusin',e=>{const el=target(e.target);if(el&&keyboard&&el.matches(':focus-visible'))show(el,true);});
  on(root,'focusout',e=>{if(byKey&&anchor&&target(e.target)===anchor)hide();});
  // Com o cartão aberto, o primeiro Esc fecha só o cartão, não o dialog.
  on(document,'keydown',e=>{keyboard=true;if(e.key==='Escape'&&anchor){e.preventDefault();e.stopPropagation();hide();}});
  window.addEventListener('scroll',follow,{signal,capture:true,passive:true});
  window.addEventListener('resize',follow,{signal});
  window.addEventListener('blur',hide,{signal});
  return {hide};
}
/** Monta a UI no contêiner recebido e devolve uma função de desmontagem. O chamador é dono do save. */
export function mountApp(root,{snapshot,career=null,save,onReset,onLibrary,saveName,loadPastDuels,storageWarning=null}) {
  mounts.get(root)?.();
  const cloud=typeof onLibrary==='function';
  let leaving=false, writeBlocked=false;
  const controller=new AbortController(), opts={signal:controller.signal};
  let c=career, page='', selected=null, sheet='', timer=null, fast=false, resetting=false, disposed=false;
  let warning=storageWarning, feedback='', error=false, pending=Promise.resolve(), deferredInstall=null, trigger=null;
  let formationDraft=null, sheetPlayer=null, sheetMarket=null, marketUi=freshMarket();
  const at=()=>new URL(location.href), q=()=>at().searchParams, mine=()=>club(c,c?.clubId);
  const wanted=()=>q().get('tela') || 'inicio';
  function allowed(requested) {
    if (!Object.hasOwn(titles,requested)) return 'desconhecida';
    if (['instalar','carreira'].includes(requested)) return requested;
    if (!c) return 'clubes';
    if (c.needsClub && requested!=='historico') return 'clubes';
    return requested==='clubes'?'inicio':requested;
  }
  root.classList.add('appfoot');
  root.innerHTML='<a class="skip" href="#af-main">Pular para o conteúdo</a><div data-frame></div><dialog class="sheet" aria-labelledby="sheet-title"></dialog><div class="sr" aria-live="polite" aria-atomic="true" data-announcer></div>';
  const $=s=>root.querySelector(s), dialog=$('dialog'), frame=$('[data-frame]');
  const cards=playerCards(root,id=>{
    const found=c&&findPlayer(c,id);
    return found?playerCard(c,found.club,found.player):'';
  },controller.signal);
  function alerts() {
    const host=$('[data-alerts]');
    if (host) host.innerHTML=(warning?`<div class="notice warn" role="status">${icon('info')}<span>${h(warning)}</span></div>`:'')+(feedback?`<div class="notice ${error?'warn':''}" role="${error?'alert':'status'}">${icon(error?'info':'check')}<span>${h(feedback)}</span>${button('dismiss','×','dismiss','aria-label="Dispensar mensagem"')}</div>`:'');
  }
  function notify(text,isError=false) { feedback=text; error=isError; alerts(); }
  function persist() {
    if (!c || resetting || disposed) return;
    const value=c;
    const failed=err=>{
      if (disposed || value!==c) return;
      if (cloud) { writeBlocked=true; stop(); if (c.live) c.live.paused=true; }
      warning=`Não foi possível salvar a carreira. ${message(err)}${cloud?' O avanço foi interrompido. Libere espaço se necessário e reabra a última gravação.':''}`;
      render();
    };
    let write;
    try { write=Promise.resolve(save(value)); } catch(err) {write=Promise.reject(err);}
    const handled=write.catch(failed);
    // Na nuvem, uma falha local precisa impedir a troca; não esperar a publicação remota.
    pending=cloud ? write : handled;
  }
  function stop() { if (timer!==null) clearInterval(timer); timer=null; }
  function pause() {
    stop();
    if (c?.live&&!c.live.paused) {c.live.paused=true;persist();}
  }
  function run() {
    stop();
    if (page!=='ao-vivo'||!c?.live||c.live.paused||document.hidden||disposed) return;
    timer=setInterval(()=>{
      if (!c?.live||c.live.paused||document.hidden||page!=='ao-vivo') {pause();return;}
      try {
        const live=c.live, count=live.events.length;
        tickMatch(c); persist();
        if (live.events.slice(count).some(e=>e.type==='goal')) goalCheer();
        if (!c.live) {stop();fast=false;whistle(3);go('resumo',{},true);return;}
        if (c.live.paused) {stop();if (c.live.halftime) whistle(2);render();openSheet('bench');return;}
        const changed=c.live.events.length!==count;
        updateMatch(root,c.live,changed);
        if (changed) $('[data-announcer]').textContent=c.live.events.slice(count).map(e=>e.text).join(' ');
      } catch(e) {pause();render();notify(message(e),true);}
    },period/(fast?4:1));
  }
  function navigation(items,label,cls='') {
    return `<nav class="${cls}" aria-label="${label}">${items.map(([key,text])=>{
      const current=(group[page]||page)===key, disabled=(!c||c.needsClub)&&['elenco','partidas','classificacao','mercado',...(!c?['historico']:[])].includes(key);
      const item=disabled?`<span class="nav-disabled" aria-disabled="true">${icon(key==='historico'?'history':key)}${text}</span>`:`<a data-nav href="${href(key)}" ${current?'aria-current="page"':''}>${icon(key==='historico'?'history':key)}<span>${text}</span></a>`;
      // Só na barra lateral: passar o mouse (ou focar) em Elenco abre o atalho para Estatísticas ao lado.
      if (disabled||key!=='elenco'||cls!=='nav-list') return item;
      return `<div class="nav-group">${item}<div class="nav-fly"><a data-nav href="${href('estatisticas')}" ${page==='estatisticas'?'aria-current="page"':''}>Estatísticas</a></div></div>`;
    }).join('')}</nav>`;
  }
  function view() {
    switch(page) {
      case 'inicio': return home(c);
      case 'clubes': return picker(c,snapshot,selected);
      case 'partidas': return agenda(c,q());
      case 'classificacao': return classification(c,q());
      case 'elenco': return squad(c,mine());
      case 'mercado': return marketView(c,marketUi);
      case 'estatisticas': return statistics(c,mine());
      case 'perfil': return profile(c,mine(),q().get('atleta'));
      case 'resumo': case 'ao-vivo': return matchView(c,page==='ao-vivo',fast)+(cloud&&page==='resumo'?`<div class="actions">${button('library','Consultar rodadas em Meus saves')}</div>`:'');
      case 'temporada': case 'historico': return seasonView(c,page==='temporada');
      case 'carreira': return careerView(c,snapshot,cloud);
      case 'instalar': return installView(Boolean(deferredInstall),matchMedia('(display-mode: standalone)').matches||navigator.standalone===true);
      default: return heading('Navegação','Página não encontrada.')+link('inicio','Voltar ao início','btn primary');
    }
  }
  function keyOf(el) {
    if (!el||!frame.contains(el)) return null;
    const attrs=['data-act','data-id','data-origin','data-value','data-key','data-change','name','href'];
    const keys=attrs.filter(a=>el.hasAttribute(a));
    return keys.length?el.localName+keys.map(a=>`[${a}="${CSS.escape(el.getAttribute(a))}"]`).join(''):null;
  }
  function render(focusPage=false) {
    if (disposed) return;
    cards.hide();
    const focus=keyOf(document.activeElement), oldY=window.scrollY;
    const t=mine(), yr=n(c?.season??snapshot?.season);
    let content;
    try {content=view();} catch(e) {content=heading('Dados locais','Não foi possível abrir esta tela.')+empty('Dados indisponíveis',message(e))+link('carreira','Gerenciar carreira');}
    document.title=`${titles[page]||'Página indisponível'} · AppFoot`;
    frame.innerHTML=`<aside class="sidebar"><a class="brand" data-nav href="${href('inicio')}" aria-label="AppFoot, início">${brand}</a><div class="side-caption">CENTRAL DO TÉCNICO</div>${navigation(primary,'Navegação principal','nav-list')}<div class="side-caption aux">Fora de campo</div>${navigation(secondary,'Fora de campo','nav-list')}<footer class="side-footer">${icon('pitch')}<span>Futebol brasileiro<small>Caderno de temporada / ${yr}</small></span></footer></aside><div class="workspace"><header class="mast${cloud?' af-cloud-mast':''}"><a class="brand mobile-brand" data-nav href="${href('inicio')}" aria-label="AppFoot, início">${brand}</a><span class="mast-id">FUTEBOL BRASILEIRO <i></i> EDIÇÃO ${yr}</span>${cloud?`<div class="af-cloud-tools"><span class="af-save-name">${h(saveName)}</span><appfoot-sync role="status"></appfoot-sync>${button('library','Meus saves')}</div>`:''}<a class="identity" data-nav href="${href('carreira')}" aria-label="Abrir carreira">${t?badge(t):icon('carreira')}<span>${h(t?.short || 'Carreira')}</span>${icon('next')}</a></header><main id="af-main" tabindex="-1"><div data-alerts></div><article class="page ${focusPage?'arrive':''}">${content}</article><footer class="page-footer"><span>APPFOOT / ${yr} · Build ${BUILD}</span><div>${link('carreira','Carreira','')}${c?link('historico','Histórico',''):''}${link('instalar','Instalar app','')}</div></footer></main></div>${navigation(primary,'Abas principais','bottom-nav')}`;
    alerts();
    if (focusPage) {window.scrollTo(0,0);(frame.querySelector('h1')||$('#af-main')).focus({preventScroll:true});}
    else if (focus) {const visible=[...frame.querySelectorAll(focus)].find(el=>el.getClientRects().length);visible?.focus({preventScroll:true});window.scrollTo(0,oldY);}
  }
  function closeSheet(restore=true) {
    cards.hide();
    const was=sheet;sheet='';formationDraft=null;sheetPlayer=null;sheetMarket=null;
    if (dialog.open) dialog.close();
    if (restore && was) {
      const target=trigger&&frame.querySelector(trigger);
      (target||frame.querySelector('[data-act="resume"]')||frame.querySelector('h1'))?.focus({preventScroll:true});
    }
    trigger=null;
  }
  function positionPlayerSheet() {
    if (!dialog.open || !sheetPlayer || !matchMedia('(min-width:761px)').matches) return;
    const anchor=trigger && frame.querySelector(trigger);
    if (!anchor) return;
    const box=anchor.getBoundingClientRect(), gap=6, margin=12;
    const x=Math.max(margin, Math.min(box.left, document.documentElement.clientWidth-dialog.offsetWidth-margin));
    const below=box.bottom+gap, above=box.top-dialog.offsetHeight-gap;
    const y=Math.max(margin, Math.min(below+dialog.offsetHeight<=innerHeight-margin?below:above, innerHeight-dialog.offsetHeight-margin));
    dialog.style.setProperty('--player-x',`${x}px`);
    dialog.style.setProperty('--player-y',`${y}px`);
  }
  function openSheet(type,opener,data=null) {
    cards.hide();
    const source=keyOf(opener||document.activeElement)||trigger;
    const isPlayer=type==='player'||type==='reserves';
    const marketBody={offer:offerSheet,counter:counterSheet,sell:sellSheet}[type];
    const body=marketBody?marketBody(c,data):type==='duels'?duelSheet(c,data):isPlayer?playerSheet(c,mine(),data,type==='reserves'):type==='formation'?formationSheet(mine(),data):type==='bench'?pauseSheet(c):type==='presets'?presetSheet(c):`<span class="kicker">Dados deste dispositivo</span><h2 id="sheet-title">Apagar a carreira?</h2><p>Ao confirmar, você perde o elenco, os resultados e o histórico desta carreira. Essa ação não pode ser desfeita.</p><div class="sheet-actions">${button('cancel','Manter carreira','btn primary','autofocus')}${button('confirm-reset','Apagar e recomeçar','btn danger')}</div>`;
    if (sheet) closeSheet(false);
    trigger=source;sheet=type;formationDraft=type==='formation'?data:null;sheetPlayer=isPlayer?data:null;sheetMarket=marketBody?data:null;
    dialog.classList.toggle('market-sheet',Boolean(marketBody));
    dialog.classList.toggle('player-sheet',isPlayer);
    dialog.innerHTML=`<div class="handle" aria-hidden="true"></div>${button('cancel',icon('close'),'sheet-close','aria-label="Fechar painel"')}${body}<p data-sheet-error role="alert"></p>`;
    dialog.showModal();
    positionPlayerSheet();
    const focus=marketBody?'input, [data-act="market-accept-counter"]':type==='presets'?'[data-act="preset-apply"]:enabled':type==='reserves'?'[data-act="bring-in"]':type==='player'?'[data-act="pick-reserve"]:enabled, a[data-nav]':type==='formation'?'select':type==='bench'?(c.live.halftime?'a[data-nav]':'[data-act="resume"]'):'[data-act="cancel"][autofocus]';
    (dialog.querySelector(focus)||dialog.querySelector('.sheet-close')).focus({preventScroll:true});
    dialog.scrollTop=0;
  }
  function enter() {
    closeSheet(false);
    page=allowed(wanted());feedback='';
    if (page!=='ao-vivo') pause();
    render(true);
    if (page==='ao-vivo'&&c?.live?.paused) openSheet('bench');
  }
  function go(dest,params={},replace=false) {
    const url=at();
    for (const k of ['tela','serie','rodada','atleta','aba']) url.searchParams.delete(k);
    url.searchParams.set('tela',dest);for(const [k,v] of Object.entries(params)) url.searchParams.set(k,v);
    url.hash='';
    move(url,replace);
  }
  function move(url,replace=false) {
    if (url.href!==location.href) history[replace?'replaceState':'pushState'](history.state,'',url.href);
    enter();
  }
  function apply(fn,text) {fn();persist();render();if (text) notify(text);}
  function finishFormation(choices) {
    if (sheet!=='formation'||!formationDraft||!dialog.open||page!=='elenco') return;
    if (writeBlocked) throw new Error('Reabra a última gravação para voltar a jogar.');
    apply(()=>{confirmFormation(c,formationDraft,choices);closeSheet();},choices==='auto'?'Escalação automática aplicada.':choices==='rested'?'Time montado pelo preparo.':'Formação e titulares confirmados.');
  }
  // Muda a formação mantendo os titulares; se faltar especialista, abre a janela para escolher quem improvisa.
  function chooseFormation(v,trigger,done='Formação atualizada com os mesmos titulares.') {
    if (c.live) {apply(()=>setFormation(c,v),done==='Formação atualizada com os mesmos titulares.'?'Formação atualizada.':done);return;}
    if (mine().formation===v) return;
    const plan=previewFormation(c,v);
    if (plan.lineup) apply(()=>confirmFormation(c,plan,[]),done);
    else openSheet('formation',trigger,plan);
  }
  // Uma recusa ou contraproposta mantém o painel aberto, já atualizado.
  function sendOffer(amount) {
    const target=sheetMarket;
    let result;
    apply(()=>{result=makeOffer(c,target.playerId,amount);},'');
    if (result.status==='accepted') {closeSheet();notify(result.message);return;}
    openSheet('offer',null,target);
    dialog.querySelector('[data-sheet-error]').textContent=result.message;
  }
  function answerOffer(offerId,answer,amount) {
    const offer=offers(c).find(o=>String(o.id)===offerId);
    if (!offer) throw new Error('Esta proposta não está mais disponível.');
    let result;
    apply(()=>{result=respondOffer(c,offer.id,answer,amount);},'');
    if (sheet) closeSheet();
    notify(result.message);
  }
  function teamFrom(list,id) {const item=list?.find(x=>String(x.id)===id);if(!item)throw new Error('O registro selecionado não está disponível.');return item;}
  async function action(el) {
    const a=el.dataset.act, v=el.dataset.value;
    unlockAudio();
    if (writeBlocked && ['sign','kick','resume','auto','rested','preset-apply','preset-delete','formation','tactic','season','bring-in','market-advance','market-accept-counter','offer-accept','offer-reject','sell-remove'].includes(a)) throw new Error('Reabra a última gravação para voltar a jogar.');
    switch(a) {
      case 'dismiss': notify('');break;
      case 'pick': selected=teamFrom((c||snapshot).clubs,el.dataset.id).id;render();frame.querySelector('[data-act="sign"]')?.focus();break;
      case 'sign': {
        const t=(c||snapshot).clubs.find(t=>t.id===selected&&t.division==='A');if(!t)throw new Error('Escolha um clube da Série A.');
        if(c?.needsClub) chooseClub(c,t.id);else if(!c)c=createCareer(snapshot,t.id);else return;
        ensureMarket(c);marketUi=freshMarket();
        selected=null;persist();go('inicio',{},true);break;
      }
      case 'kick': if(!c.live)startMatch(c);fast=false;persist();go('ao-vivo');run();break;
      case 'pause': pause();render();openSheet('bench',frame.querySelector('[data-act="resume"]'));break;
      case 'bench': openSheet('bench',el);break;
      case 'resume': if(c?.live&&!document.hidden){const forced=forcedSubs(c);if(forced.length)throw new Error(`Troca obrigatória: ${forced.map(p=>p.name).join(', ')} está lesionado e precisa sair antes de retomar.`);closeSheet(false);delete c.live.halftime;c.live.paused=false;persist();render();frame.querySelector('[data-act="pause"]')?.focus({preventScroll:true});run();}break;
      case 'sound': setSound(!soundOn());render();break;
      case 'speed': fast=!fast;render();run();break;
      case 'duels': {
        if (page!=='classificacao') return;
        const opponent=teamFrom(c.clubs,el.dataset.id).id;
        const {games,years}=duelsAgainst(c,opponent);
        const lookup=years.length && loadPastDuels;
        const notice=lookup?'Consultando as rodadas de temporadas anteriores…':years.length?'Algumas temporadas antigas não estão disponíveis neste aparelho.':'';
        openSheet('duels',el,{opponent,games,notice});
        if (!lookup) break;
        const host=dialog.querySelector('[data-duel-list]');
        const stillOpen=()=>!disposed && sheet==='duels' && dialog.open && dialog.contains(host);
        try {
          const past=await loadPastDuels(opponent,years);
          if (stillOpen()) host.innerHTML=duelList(c,latestThree(opponent,[...games,...past]));
        } catch(e) {
          if (stillOpen()) host.innerHTML=duelList(c,games,message(e));
        }
        break;
      }
      case 'starter': {
        if (page!=='elenco') return;
        const p=teamFrom(mine().players,el.dataset.id);
        openSheet(c.live?'reserves':'player',el,p);break;
      }
      case 'pick-reserve':
        if (page==='elenco'&&sheet==='player'&&dialog.open) openSheet('reserves',null,sheetPlayer);
        break;
      case 'bring-in': {
        if (page!=='elenco'||sheet!=='reserves'||!dialog.open||!sheetPlayer) return;
        const t=mine(), out=sheetPlayer, incoming=teamFrom(t.players,el.dataset.id);
        if (t.lineup.includes(incoming.id)) throw new Error('O jogador escolhido já é titular.');
        const origin=trigger && frame.querySelector(trigger)?.dataset.origin;
        apply(()=>{swapPlayer(c,out.id,incoming.id);closeSheet(false);},`Sai ${out.name}. Entra ${incoming.name}.`);
        frame.querySelector(`button[data-act="starter"][data-id="${CSS.escape(String(incoming.id))}"][data-origin="${origin==='lista'?'lista':'campo'}"]`)?.focus({preventScroll:true});
        break;
      }
      case 'market-tab': marketUi.tab=v;render();break;
      case 'market-prev': case 'market-next':
        marketUi.page+=a==='market-next'?1:-1;render();
        frame.querySelector('.market-results')?.scrollIntoView({block:'nearest'});
        break;
      case 'market-clear': marketUi.filters=freshMarket().filters;marketUi.page=1;render();break;
      case 'market-advance': {
        if (page!=='mercado') return;
        let result;
        apply(()=>{result=advanceDay(c);},'');
        const count=(list,one,many)=>list.length?` · ${list.length} ${list.length===1?one:many}`:'';
        notify((result.closed?'Janela encerrada':`Dia ${result.day} de 5`)+count(result.transfers,'negócio','negócios')+(result.closed?'':count(result.offers,'proposta nova','propostas novas'))+'.');
        break;
      }
      case 'market-player': if (page==='mercado') openSheet('offer',el,{playerId:el.dataset.id});break;
      case 'market-accept-counter': {
        if (sheet!=='offer'||!dialog.open) return;
        const {counter}=negotiation(c,sheetMarket.playerId);
        if (counter!=null) sendOffer(counter);
        break;
      }
      case 'offer-accept': if (page==='mercado') answerOffer(el.dataset.id,'accept');break;
      case 'offer-reject': if (page==='mercado') answerOffer(el.dataset.id,'reject');break;
      case 'offer-counter': if (page==='mercado') openSheet('counter',el,{offerId:el.dataset.id});break;
      case 'market-sell': if (page==='mercado') openSheet('sell',el,{playerId:el.dataset.id});break;
      case 'sell-remove': if (page==='mercado') apply(()=>setForSale(c,el.dataset.id,null),'Jogador retirado da venda.');break;
      case 'auto':
        if (sheet==='formation') finishFormation('auto');
        else apply(()=>autoLineup(c),'Escalação automática aplicada.');
        break;
      case 'rested':
        if (sheet==='formation') finishFormation('rested');
        else apply(()=>restedLineup(c),'Time montado pelo preparo.');
        break;
      case 'formation': chooseFormation(v,el);break;
      case 'presets': if (page==='elenco') openSheet('presets',el);break;
      case 'preset-apply': {
        const preset=(c.presets??[]).find(p=>p.id===el.dataset.id);
        if (!preset) throw new Error('Esquema não encontrado.');
        closeSheet(false);
        const change=mine().formation!==preset.formation&&!c.live ? !previewFormation(c,preset.formation).lineup : false;
        apply(()=>applyPresetTactics(c,preset.id),change?`Tática de “${preset.name}” aplicada. Confirme a formação ${preset.formation}.`:`Esquema “${preset.name}” aplicado.`);
        chooseFormation(preset.formation,frame.querySelector('[data-act="presets"]'),`Esquema “${preset.name}” aplicado.`);
        if (!sheet) frame.querySelector('[data-act="presets"]')?.focus({preventScroll:true});
        break;
      }
      case 'preset-delete': {
        let name='';
        apply(()=>{name=deletePreset(c,el.dataset.id);},'');
        openSheet('presets',frame.querySelector('[data-act="presets"]')); // a lista continua aberta, já sem o apagado
        break;
      }
      case 'tactic': apply(()=>setTactic(c,el.dataset.key,Number(v)),'Instrução tática atualizada.');break;
      case 'season': nextSeason(c);selected=null;persist();go(c.needsClub?'clubes':'inicio',{},true);break;
      case 'library': {
        if (!cloud||leaving) return;
        leaving=true;
        try {pause();await pending;if (!disposed) await onLibrary();}
        finally {leaving=false;if(!disposed&&c?.live?.paused) render();}
        break;
      }
      case 'reset': if(!cloud)openSheet('reset',el);break;
      case 'cancel': closeSheet();break;
      case 'confirm-reset': {
        if(cloud||sheet!=='reset'||!dialog.open||resetting) return;
        resetting=true;dialog.querySelectorAll('button').forEach(b=>b.disabled=true);
        try {await pending;await onReset();if(disposed)return;c=null;selected=null;fast=false;marketUi=freshMarket();go('clubes',{},true);} finally {resetting=false;dialog.querySelectorAll('button').forEach(b=>b.disabled=false);}
        break;
      }
      case 'install': if(deferredInstall){const event=deferredInstall;deferredInstall=null;await event.prompt();await event.userChoice;if(!disposed)render();}break;
    }
  }
  function failed(e) {if(disposed)return;if(sheet)dialog.querySelector('[data-sheet-error]').textContent=message(e);else notify(message(e),true);}
  root.addEventListener('click',e=>{
    const el=e.target.closest('a[data-nav],button[data-act]') || e.target.closest('tr[data-duel-row]')?.querySelector('button[data-act="duels"]');
    if (!el||!root.contains(el)||el.disabled) return;
    if (leaving||resetting) {e.preventDefault();return;}
    if(el.matches('a')) {if(e.button||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;e.preventDefault();move(new URL(el.href));}
    else action(el).catch(failed);
  },opts);
  root.addEventListener('submit',e=>{
    const form=e.target;
    if (form.matches('[data-form="preset"]')) {
      e.preventDefault();
      if (leaving||resetting) return;
      try {
        if (writeBlocked) throw new Error('Reabra a última gravação para voltar a jogar.');
        let result;
        apply(()=>{result=savePreset(c,form.querySelector('[data-preset-name]').value);},'');
        closeSheet();
        notify(result.updated?`Esquema “${result.name}” atualizado com a formação e a tática atuais.`:`Esquema “${result.name}” salvo.`);
      } catch(err){failed(err);}
      return;
    }
    if (form.matches('[data-form="market-search"]')) {
      e.preventDefault();
      if (leaving||resetting) return;
      try {
        marketUi.filters=readFilters(new FormData(form));marketUi.page=1;
        feedback='';render();
      } catch(err){failed(err);}
      return;
    }
    if (form.matches('[data-form="offer"],[data-form="counter"],[data-form="sell"]')) {
      e.preventDefault();
      if (leaving||resetting||!sheetMarket||!dialog.open) return;
      try {
        if (writeBlocked) throw new Error('Reabra a última gravação para voltar a jogar.');
        const amount=parseAmount(new FormData(form).get('amount'));
        if (form.dataset.form==='offer') sendOffer(amount);
        else if (form.dataset.form==='counter') answerOffer(sheetMarket.offerId,'counter',amount);
        else {
          const {playerId}=sheetMarket;
          apply(()=>setForSale(c,playerId,amount),'');
          closeSheet();
          notify('Jogador colocado à venda.');
        }
      } catch(err){failed(err);}
      return;
    }
    if (form.matches('[data-form="formation"]')) {
      e.preventDefault();
      if (leaving||resetting||!formationDraft) return;
      try {
        const data=new FormData(form);
        finishFormation(formationDraft.gaps.map(({slot,role,candidates})=>({slot,role,id:candidates[data.get(`slot-${slot}`)]})));
      } catch(err){failed(err);}
      return;
    }
  },opts);
  root.addEventListener('change',e=>{if(!leaving&&e.target.matches('[data-change="round"]'))go('partidas',{serie:e.target.dataset.div,rodada:e.target.value});},opts);
  root.addEventListener('error',e=>{if(e.target instanceof HTMLImageElement)e.target.hidden=true;},{...opts,capture:true});
  dialog.addEventListener('cancel',e=>{e.preventDefault();if(!resetting)closeSheet();},opts);
  dialog.addEventListener('click',e=>{if(e.target!==dialog||resetting)return;const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeSheet();},opts);
  function suspend() {if(c?.live&&!c.live.paused){pause();render();if(page==='ao-vivo'&&!sheet)openSheet('bench');}}
  // Espaço pausa a partida ao vivo; não interfere em campos de texto nem com a janela aberta.
  let spaceUsed=false;
  document.addEventListener('keydown',e=>{
    if (e.code!=='Space'||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||e.target.closest?.('input,select,textarea,[contenteditable]')) return;
    if (page!=='ao-vivo'||!c?.live||c.live.paused||dialog.open||leaving||resetting||disposed) return;
    e.preventDefault(); spaceUsed=true;
    if (e.repeat) return;
    pause();render();openSheet('bench',frame.querySelector('[data-act="resume"]'));
  },opts);
  // Teclas 1 a 5 abrem as abas principais (Início, Elenco, Partidas, Classificação, Mercado), na ordem do menu.
  // Não agem em campos de texto, com uma janela aberta, com tecla modificadora ou sem clube escolhido.
  document.addEventListener('keydown',e=>{
    const tab=/^(?:Digit|Numpad)([1-5])$/.exec(e.code)?.[1];
    if (!tab||e.key!==tab||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||e.repeat||e.target.closest?.('input,select,textarea,[contenteditable]')) return;
    if (!c||c.needsClub||dialog.open||leaving||resetting||disposed) return;
    e.preventDefault();
    const dest=primary[tab-1][0];
    if (dest!==page) go(dest);
  },opts);
  document.addEventListener('keyup',e=>{if(e.code==='Space'&&spaceUsed){e.preventDefault();spaceUsed=false;}},opts);
  window.addEventListener('resize',positionPlayerSheet,opts);
  window.addEventListener('popstate',enter,opts);
  window.addEventListener('pagehide',suspend,opts);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend();},opts);
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferredInstall=e;if(page==='instalar')render();},opts);
  window.addEventListener('appinstalled',()=>{deferredInstall=null;if(page==='instalar')render();},opts);
  function unmount() {if(disposed)return;pause();disposed=true;controller.abort();closeSheet(false);root.replaceChildren();root.classList.remove('appfoot');mounts.delete(root);}
  mounts.set(root,unmount);
  if (c) try {ensureMarket(c);} catch(e) {warning??=message(e);}
  pause();enter();
  return unmount;
}
