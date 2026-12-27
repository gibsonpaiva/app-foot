import { goalSummary } from './goals.js';
import './styles.css';
import './library.css';
import { badge, brand, button, empty, h, heading, n, panel, stat } from './kit.js';
import { title } from '../cloud/payload.js';

const rows = value => Array.isArray(value) ? value : [];
const decimal = value => Number.isFinite(value) ? value.toFixed(1).replace('.', ',') : '—';
const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
function updated(value) {
  const stamp = Date.parse(value);
  return Number.isFinite(stamp) ? `Atualizado em ${h(date.format(stamp))}` : 'Data não registrada';
}
function nameForm(migrate) {
  return `<form data-form="${migrate ? 'import' : 'new'}" class="af-lib-form">
    <label>Nome do save<input data-title required autocomplete="off" placeholder="Ex.: Minha primeira temporada"></label>
    <button class="btn ${migrate ? '' : 'primary'}">${migrate ? 'Importar carreira local' : 'Começar nova carreira'}</button></form>`;
}
function saveList(slots, confirming = null) {
  if (!slots.length) return empty('Nenhum save nesta biblioteca', 'Comece uma carreira ou entre em uma biblioteca usando o código de outro aparelho.');
  return `<ul class="af-slots">${slots.map((s,i) => `<li>${badge({id:s.clubId})}<div class="grow"><strong>${h(s.name)}</strong><p class="fine">Temporada ${n(s.season)} · ${s.round===39 ? 'Temporada encerrada' : `Rodada ${n(s.round)}`} · Clube: ${h(s.clubId ?? 'não registrado')}</p><p class="fine">${updated(s.updatedAt)} · Revisão ${n(s.rev)}${s.pending ? ' · Sincronização pendente' : ''}</p></div>${s.id===confirming ? `<div class="af-confirm" role="group" aria-label="Confirmar exclusão"><p>Apagar “${h(s.name)}” definitivamente? O save e o arquivo de rodadas somem da biblioteca, em todos os aparelhos conectados. Isso não pode ser desfeito.</p><div class="af-slot-actions">${button('confirm-delete','Sim, apagar','btn danger',`data-index="${i}"`)}${button('cancel-delete','Cancelar','btn',`data-index="${i}" autofocus`)}</div></div>`
  : `<div class="af-slot-actions">${button('open','Abrir save','btn',`data-index="${i}" aria-label="Abrir save: ${h(s.name)}"`)}${button('delete','Apagar','btn danger',`data-index="${i}" aria-label="Apagar save: ${h(s.name)}"`)}</div>`}</li>`).join('')}</ul>`;
}
const archiveForm = `<form class="af-lib-form" data-form="archive">
  <label>Save<select data-slot required></select></label>
  <label>Temporada<input data-season type="number" inputmode="numeric" min="1" max="999999" step="1" required></label>
  <label>Rodada<input data-round type="number" inputmode="numeric" min="1" max="38" step="1" required></label>
  <button class="btn">Consultar rodada</button></form><div data-record></div>`;
const issuePanel = panel('Neste aparelho','Conectar outro aparelho',`<p>Use <b>QR Code para celular</b> no rodapé para conectar sem digitar. Se preferir, gere um código manual. Só compartilhe com quem pode abrir e alterar seus saves.</p>
  <div class="actions">${button('issue','Gerar código')}</div><div data-issued hidden><label>Código de conexão<input data-code readonly autocomplete="off" spellcheck="false"></label>
  <p class="fine">Use em até 10 minutos. Gerar outro código ou QR Code substitui o anterior.</p>${button('hide-code','Ocultar código','text-link')}</div>`);
const joinPanel = panel('Aparelho que recebe o acesso','Entrar com um código',`<p>Digite o código do outro aparelho para trocar de biblioteca. Os saves da biblioteca atual não serão transferidos. Antes de sair dela, mantenha outro aparelho conectado a ela se quiser voltar.</p>
  <form class="af-lib-form" data-form="pair" autocomplete="off"><label>Código do outro aparelho<input data-join required spellcheck="false" autocapitalize="none" autocorrect="off" autocomplete="off"></label><button class="btn">Entrar nessa biblioteca</button></form>`);

function teamName(clubs, id) { return clubs.get(id)?.name ?? id ?? 'Clube não registrado'; }
function scoreLine(match, clubs) {
  return `${teamName(clubs, match.home)} ${n(match.score?.[0])} × ${n(match.score?.[1])} ${teamName(clubs, match.away)}`;
}
function teamReport(t, side, label) {
  const players = rows(t?.players), stats = rows(side?.stats).filter(p => p.minutes > 0);
  const clubName = t?.name ?? label;
  const appearances = new Map(stats.map(p => [p.id,p]));
  const hasMatchRatings = stats.some(p => Number.isFinite(p.matchRating));
  // Uma importação parcial pode ter a súmula, mas não o elenco daquele clube.
  const playersToShow = players.length ? players : stats.map(p => ({ id:p.id, name:p.name ?? p.id }));
  const body = playersToShow.length ? `<p class="fine">Nota e médias de atuação: escala de 0 a 10. O traço indica dado não registrado.</p>
    <div class="table-scroll" tabindex="0" role="region" aria-label="Notas de ${h(clubName)}"><table><caption class="sr">Desempenho individual de ${h(clubName)}</caption><thead><tr>${['Atleta',hasMatchRatings?'Nota na partida':'Última nota registrada','Média na temporada','Média na carreira'].map(s=>`<th scope="col">${s}</th>`).join('')}</tr></thead><tbody>${playersToShow.map(p => `<tr><th scope="row">${h(p.name)}</th><td>${decimal(hasMatchRatings ? appearances.get(p.id)?.matchRating : p.matchRating)}</td><td>${decimal(p.averageMatchRating)}</td><td>${decimal(p.careerTotals?.averageMatchRating)}</td></tr>`).join('')}</tbody></table></div>` : '<p>O arquivo não traz dados individuais deste clube.</p>';
  return `<details><summary>${h(clubName)} · Forças e atletas</summary><dl class="metrics">${[['Defesa','defense'],['Meio-campo','midfield'],['Ataque','attack']].map(([s,k])=>stat(s,decimal(t?.teamStrength?.[k]))).join('')}</dl>${body}</details>`;
}
function matchReport(match, clubs) {
  return `${goalSummary(match,clubs)}${[match.home,match.away].map((id,i) => {
    const sides=rows(match.sides), side=sides.find(s=>s.id===id) ?? sides[i];
    return teamReport(clubs.get(id), side, teamName(clubs,id));
  }).join('')}`;
}

/** Exibe a lista inicial antes de resolver. O chamador monta/desmonta o jogo e é dono da sessão entregue. */
export async function showLibrary(root, { repo, legacy=null, openGame, invite=null }) {
  const page = document.createElement('div');
  page.className = 'appfoot af-library';
  page.innerHTML = `<a class="skip" href="#af-library-main">Pular para o conteúdo</a>
    <header class="mast"><span class="brand">${brand}</span><appfoot-sync role="status"></appfoot-sync></header>
    <main id="af-library-main" tabindex="-1" class="page">${heading('Central do técnico / Biblioteca','Meus saves','Sua biblioteca é privada. Você não precisa de senha nem de e-mail para jogar.')}
    <div class="af-lib-message" role="status" aria-atomic="true"></div><div class="af-lib-error" role="alert" tabindex="-1"></div>
    ${invite?.code ? `<section class="panel" data-invite><span class="kicker">Convite por QR Code</span><h2>Conectar este aparelho?</h2><p>Confirme se você escaneou o QR Code do seu AppFoot. Os aparelhos poderão abrir e alterar os saves da mesma biblioteca.</p><div class="actions">${button('accept-invite','Conectar e abrir meus saves','btn primary')}${button('skip-invite','Agora não')}</div></section>` : ''}
    <fieldset data-controls ${invite?.code?'hidden':''}><legend class="sr">Gerenciar biblioteca</legend>
    ${panel('Biblioteca privada','Carreiras salvas','<div data-list></div>',button('refresh','Atualizar lista','btn subtle'))}
    <div class="${legacy ? 'overview' : ''}">${panel('Primeiro apito','Novo save',nameForm(false))}${legacy ? panel('Carreira encontrada neste aparelho','Importar carreira local','<p>Continue a carreira antiga em um save separado. A cópia local será mantida.</p>'+nameForm(true)) : ''}</div>
    ${panel('Almanaque','Arquivo de rodadas','<p>Consulte confrontos e atletas de uma rodada encerrada sem abrir a carreira.</p>'+archiveForm)}
    <div class="overview">${issuePanel}${joinPanel}</div></fieldset></main>`;
  page.addEventListener('error', e => { if (e.target instanceof HTMLImageElement) e.target.hidden = true; }, true);
  root.replaceChildren(page);
  const $ = q => page.querySelector(q), active = () => page.parentNode===root;
  const controls = $('[data-controls]'), choose = $('[data-slot]'), record = $('[data-record]');
  const archive = $('[data-form="archive"]');
  let slots=[], matches=[], clubs=new Map(), busy=false, confirming=null;
  document.title='Meus saves · AppFoot';
  $('h1').focus();

  function notice(text='', error=false) {
    $('.af-lib-message').textContent=error ? '' : text;
    const alert=$('.af-lib-error');
    alert.textContent=error ? text : '';
    if(error) alert.focus();
  }
  function hideCode() { $('[data-code]').value=''; $('[data-issued]').hidden=true; }
  function clearRecord() { record.replaceChildren(); matches=[]; clubs=new Map(); }
  function defaultRound() {
    clearRecord();
    const s=slots[choose.selectedIndex];
    $('[data-season]').value=s?.season ?? '';
    $('[data-round]').value=s ? Math.max(1,Math.min(38,s.round-1)) : '';
  }
  function replaceList(next) {
    const oldId=slots[choose.selectedIndex]?.id;
    slots=next; confirming=null;
    $('[data-list]').innerHTML=saveList(slots);
    choose.replaceChildren(...slots.map(s=>new Option(`${s.name} · ${s.season} · ${s.clubId}`)));
    const index=slots.findIndex(s=>s.id===oldId);
    if(index>=0) choose.selectedIndex=index;
    archive.hidden=!slots.length;
    defaultRound();
  }
  async function refresh(success='Lista atualizada.') {
    try {
      const next=await repo.list();
      if(!active()) return;
      replaceList(next);
      notice(navigator.onLine===false ? 'Sem conexão. Exibindo a lista disponível neste aparelho.' : success);
    } catch {
      if(!active()) return;
      replaceList([]);
      $('[data-list]').innerHTML=empty('Lista indisponível','Verifique a conexão e use Atualizar lista para tentar de novo.');
      notice('Não foi possível carregar a biblioteca.',true);
    }
  }
  async function run(label, work, failure) {
    if(busy || !active()) return;
    const previous=document.activeElement;
    busy=true; controls.disabled=true; notice(label);
    try { await work(); }
    catch { if(active()) notice(failure,true); }
    finally {
      busy=false; controls.disabled=false;
      if(active() && page.contains(previous) && document.activeElement===document.body) previous.focus({preventScroll:true});
    }
  }
  function displayRecord(data, season, number, slot) {
    matches=rows(data.matches); clubs=new Map(rows(data.clubs).map(t=>[t.id,t]));
    record.innerHTML=`<h3 tabindex="-1">${h(slot.name)} · ${n(season)} · Rodada ${n(number)}</h3>${data.legacy ? '<p class="fine">Arquivo importado. Os dados de elenco refletem o momento da importação e alguns detalhes podem estar ausentes.</p>' : ''}`;
    if(matches.length) {
      record.insertAdjacentHTML('beforeend','<label>Confronto<select data-match></select></label><div data-report></div>');
      const select=$('[data-match]');
      select.replaceChildren(...matches.map(m=>new Option(`Série ${m.division} · ${scoreLine(m,clubs)}`)));
      select.selectedIndex=Math.max(0,matches.findIndex(m=>m.home===data.clubId || m.away===data.clubId));
      $('[data-report]').innerHTML=matchReport(matches[select.selectedIndex],clubs);
    } else record.insertAdjacentHTML('beforeend','<p>Nenhum confronto registrado nesta rodada.</p>');
    record.querySelector('h3').focus();
  }
  async function consult() {
    const slot=slots[choose.selectedIndex], season=$('[data-season]').valueAsNumber, number=$('[data-round]').valueAsNumber;
    if(!slot || !archive.reportValidity()) return;
    clearRecord();
    await run('Consultando a rodada…',async()=>{
      const data=await repo.round(slot.id,season,number);
      if(!active()) return;
      if(data===null) record.innerHTML=empty('Rodada sem arquivo',`Não há registro da rodada ${number} de ${season} neste save.`);
      else displayRecord(data,season,number,slot);
      notice(data===null ? 'Nenhum arquivo encontrado.' : 'Arquivo da rodada carregado.');
    },'Não foi possível consultar a rodada. Sem conexão, somente arquivos já disponíveis neste aparelho podem ser lidos.');
  }
  async function join(code) {
    await run('Conectando à biblioteca…',async()=>{
      $('[data-join]').value=''; hideCode(); replaceList([]);
      try { await repo.pair(code); }
      catch(e) {
        // Mesmo sem confirmação, o vínculo pode ter mudado. Nunca reapresentar a lista anterior por suposição.
        await refresh();
        if(active()) notice(/biblioteca com saves/.test(e?.message) ? 'Este aparelho já tem saves em outra biblioteca. Nenhum save foi apagado ou movido.' : /pendentes/.test(e?.message) ? 'Aguarde o envio dos saves pendentes antes de trocar de biblioteca.' : 'Não foi possível confirmar a conexão com a biblioteca. Verifique a internet e o código. Se ele expirou ou já foi usado, gere outro.',true);
        return;
      }
      await refresh('Aparelho conectado. A lista já é da nova biblioteca.');
    },'Não foi possível entrar na biblioteca. Reconecte e atualize a lista.');
  }
  page.addEventListener('submit',e=>{
    e.preventDefault();
    if(busy) return;
    const form=e.target, kind=form.dataset.form;
    if(kind==='archive') {void consult();return;}
    if(kind==='pair') {
      const input=$('[data-join]'), code=input.value.trim();
      if(!/^[A-Za-z0-9_-]{32}$/.test(code)) {input.setCustomValidity('Digite os 32 caracteres do código, respeitando maiúsculas e minúsculas.');input.reportValidity();return;}
      void join(code);return;
    }
    if(kind!=='new' && kind!=='import') return;
    const input=form.querySelector('[data-title]'); let name;
    try {name=title(input.value);} catch {input.setCustomValidity('Informe um nome de 1 a 120 caracteres, sem caracteres de controle.');input.reportValidity();return;}
    void run('Abrindo carreira…',()=>openGame(kind==='import' ? {session:null,name,imported:legacy} : {session:null,name}), 'Não foi possível iniciar a carreira. Verifique a conexão e tente novamente.');
  });
  page.addEventListener('click',e=>{
    const b=e.target.closest('button[data-act]');
    if(!b||busy) return;
    switch(b.dataset.act) {
      case 'accept-invite': case 'skip-invite': {
        if(!invite?.code) return;
        const code=invite.code; invite=null;
        $('[data-invite]').remove(); controls.hidden=false;
        if(b.dataset.act==='accept-invite') void join(code);
        else void run('Carregando a biblioteca…',()=>refresh(),'Não foi possível carregar a lista.');
        break;
      }
      case 'delete': {
        const s=slots[Number(b.dataset.index)];
        if(!s) return;
        confirming=s.id; notice('');
        $('[data-list]').innerHTML=saveList(slots,confirming);
        $('[data-act="cancel-delete"]')?.focus();
        break;
      }
      case 'cancel-delete': {
        const i=slots.findIndex(s=>s.id===confirming);
        confirming=null;
        $('[data-list]').innerHTML=saveList(slots);
        $(`[data-act="delete"][data-index="${i}"]`)?.focus();
        break;
      }
      case 'confirm-delete': {
        const s=slots.find(row=>row.id===confirming);
        if(!s) return;
        void run('Apagando o save…',async()=>{
          try { await repo.remove(s.id); }
          catch(e) {
            if(/04-apagar|Feche este save|Publique a cópia/.test(e?.message)) {if(active()) notice(e.message,true);return;}
            throw e;
          }
          if(!active()) return;
          await refresh(`Save “${s.name}” apagado.`);
        },'Não foi possível apagar o save. Apagar exige conexão com a internet; confira a conexão e tente de novo.');
        break;
      }
      case 'refresh': void run('Atualizando a lista…',()=>refresh(),'Não foi possível atualizar a lista.'); break;
      case 'open': {
        const s=slots[Number(b.dataset.index)];
        if(s) void run('Abrindo save…',async()=>{
          const session=await repo.open(s.id);
          if(!active()) {session.close?.();return;}
          try { await openGame({session,name:s.name}); }
          catch(e) { if(active()) session.close?.(); throw e; }
        },'Save indisponível. Confira a conexão e atualize a lista. Sem internet, abra um save já disponível neste aparelho.');
        break;
      }
      case 'issue': hideCode();void run('Gerando código…',async()=>{
        const code=await repo.pairCode();
        if(!active()) return;
        $('[data-code]').value=code; $('[data-issued]').hidden=false;
        notice('Código gerado. Digite-o no outro aparelho.');
      },'Não foi possível gerar o código. Conecte-se à internet e tente novamente.').then(()=>{if(active()&&!$('[data-issued]').hidden) $('[data-code]').focus();});break;
      case 'hide-code': hideCode();notice('Código oculto.');$('[data-act="issue"]').focus();break;
    }
  });
  page.addEventListener('input',e=>{
    if(e.target.matches('[data-title],[data-join]')) e.target.setCustomValidity('');
    if(e.target.matches('[data-season],[data-round]')) clearRecord();
  });
  page.addEventListener('change',e=>{
    if(e.target===choose) defaultRound();
    if(e.target.matches('[data-match]')) $('[data-report]').innerHTML=matchReport(matches[e.target.selectedIndex],clubs);
  });
  if(invite?.code) { $('[data-act="accept-invite"]').focus(); return; }
  await run('Carregando a biblioteca…',()=>refresh('Biblioteca carregada.'),'Não foi possível carregar a lista.');
  if(invite && active()) notice('QR Code incompleto. Gere outro no aparelho de origem e escaneie novamente.',true);
}
