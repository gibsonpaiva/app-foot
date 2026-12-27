import { playerValue, cashOf, marketState, nextWindowText, searchPlayers, findPlayer, negotiation, offers, history } from '../game/market.js';
import { h,n,club,name,icon,money,button,heading,panel,stat,badge } from './kit.js';

const codes={GK:'GOL',DF:'DEF',MF:'MEI',FW:'ATA'};
const order=Object.keys(codes);
const tabs={buscar:'Buscar',propostas:'Propostas',vender:'Vender',historico:'Histórico'};
const noFilters=()=>({pos:'',minOverall:null,maxAge:null,maxPrice:null,clubId:''});
// Estado da tela: fica só na memória da UI, fora da URL e do save.
export const freshMarket=()=>({tab:'buscar',filters:noFilters(),page:1});

const amountText=value=>Number.isFinite(value)?value.toFixed(1).replace('.',','):'';
export function parseAmount(text) {
  const raw=String(text??'').trim();
  const value=Number(raw.includes(',')?raw.replace(/\./g,'').replace(',','.'):raw);
  if (!raw || !Number.isFinite(value) || value<=0) throw new Error('Informe um valor em R$ milhões, por exemplo 12,5.');
  return value;
}
export function readFilters(data) {
  const whole=key=>{const v=String(data.get(key)??'').trim();return v&&Number.isFinite(Number(v))?Number(v):null;};
  const price=String(data.get('maxPrice')??'').trim();
  return {pos:data.get('pos')||'',minOverall:whole('minOverall'),maxAge:whole('maxAge'),maxPrice:price?parseAmount(price):null,clubId:data.get('clubId')||''};
}
const position=p=>`<span class="pos pos-${h(p.position)}">${h(codes[p.position])}</span>`;
const clubLine=(c,id)=>`<small>${badge(club(c,id))}${name(c,id)}</small>`;
const note=text=>`<p class="fine">${text}</p>`;

function topBar(c,state) {
  const right=state
    ? `<div><b>Dia ${n(state.day)} de ${n(state.days)}</b>${button('market-advance',state.day>=state.days?'Encerrar janela':`Avançar dia ${icon('next')}`,'btn primary')}</div>`
    : `<span>${h(nextWindowText(c))}</span>`;
  return `<section class="panel market-bar"><div><span>Caixa</span><strong>${money(cashOf(c))}</strong></div>${right}</section>`;
}
function filterForm(c,f) {
  const option=(value,label,current)=>`<option value="${h(value)}" ${String(value)===String(current)?'selected':''}>${h(label)}</option>`;
  const clubs=['A','B'].map(div=>`<optgroup label="Série ${div}">${c.clubs.filter(t=>t.division===div&&t.id!==c.clubId).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')).map(t=>option(t.id,t.name,f.clubId)).join('')}</optgroup>`).join('');
  return `<form class="market-filters" data-form="market-search">
    <label>Posição<select name="pos">${option('','Todas',f.pos)}${order.map(key=>option(key,codes[key],f.pos)).join('')}</select></label>
    <label>Geral mínimo<input name="minOverall" type="number" inputmode="numeric" min="1" max="99" value="${h(f.minOverall??'')}"></label>
    <label>Idade máxima<input name="maxAge" type="number" inputmode="numeric" min="15" max="50" value="${h(f.maxAge??'')}"></label>
    <label>Preço máx. (R$ mi)<input name="maxPrice" inputmode="decimal" autocomplete="off" value="${h(f.maxPrice==null?'':amountText(f.maxPrice))}"></label>
    <label>Clube<select name="clubId">${option('','Todos',f.clubId)}${clubs}</select></label>
    <div><button class="btn primary" type="submit" name="search">Filtrar</button>${button('market-clear','Limpar','btn subtle')}</div>
  </form>`;
}
function search(c,ui,open) {
  if (ui.filters.clubId===c.clubId) ui.filters.clubId='';
  const result=searchPlayers(c,ui.filters,ui.page);
  ui.page=result.page;
  const rows=result.rows.map(row=>{
    const p=findPlayer(c,row.playerId)?.player;
    if (!p) return '';
    const body=`${position(p)}<span class="grow"><b>${h(p.name)}</b>${clubLine(c,row.clubId)}</span><span class="market-nums"><strong class="rating">Geral ${n(p.overall)}</strong><span>${money(row.value)}</span></span>`;
    // Com a janela fechada a linha só mostra o cartão.
    return `<li>${open
      ? `<button type="button" class="market-row" data-act="market-player" data-id="${h(p.id)}" data-card="${h(p.id)}" aria-haspopup="dialog">${body}</button>`
      : `<div class="market-row" tabindex="0" data-card="${h(p.id)}">${body}</div>`}</li>`;
  }).join('');
  const pager=result.pages>1?`<div class="spread pager">${button('market-prev',`${icon('back')} Anterior`,'btn',result.page<=1?'disabled':'')}<span class="fine">${n(result.page)} / ${n(result.pages)}</span>${button('market-next',`Próxima ${icon('next')}`,'btn',result.page>=result.pages?'disabled':'')}</div>`:'';
  return filterForm(c,ui.filters)+`<div class="market-results">${rows?`<ul class="market-list">${rows}</ul>`:note('Nenhum jogador com esses filtros.')}</div>`+pager;
}
function proposals(c,list,open) {
  if (!list.length) return note('Nenhuma proposta no momento.');
  return `<ul class="market-list">${list.map(o=>{
    const p=findPlayer(c,o.playerId)?.player;
    if (!p) return '';
    const attrs=`data-id="${h(o.id)}"`;
    return `<li><div class="market-row" tabindex="0" data-card="${h(p.id)}">${position(p)}<span class="grow"><b>${h(p.name)}</b>${clubLine(c,o.buyerId)}</span><span class="market-nums"><strong class="rating">${money(o.amount)}</strong></span></div>${open?`<div class="market-actions">${button('offer-accept','Aceitar','btn primary',attrs)}${button('offer-reject','Recusar','btn',attrs)}${button('offer-counter','Contrapropor','btn',`${attrs} aria-haspopup="dialog"`)}</div>`:''}</li>`;
  }).join('')}</ul>`;
}
function selling(c,open) {
  const players=[...club(c,c.clubId).players].sort((a,b)=>order.indexOf(a.position)-order.indexOf(b.position)||b.overall-a.overall||a.name.localeCompare(b.name,'pt-BR'));
  return `<ul class="market-list">${players.map(p=>{
    const listed=p.forSale!=null, attrs=`data-id="${h(p.id)}"`;
    const action=!open?'':listed?button('sell-remove','Retirar','btn',attrs):button('market-sell','Colocar à venda','btn subtle',`${attrs} aria-haspopup="dialog"`);
    return `<li class="market-sale"><div class="market-row" tabindex="0" data-card="${h(p.id)}">${position(p)}<span class="grow"><b>${h(p.name)}</b><small>Geral ${n(p.overall)}${listed?` · <em>À venda · ${money(p.forSale)}</em>`:''}</small></span></div>${action}</li>`;
  }).join('')}</ul>`;
}
function log(c) {
  const list=history(c);
  if (!list.length) return note('Nenhuma transferência registrada.');
  return `<ul class="market-list market-log">${list.map(t=>`<li class="${[t.fromId,t.toId].includes(c.clubId)?'my-row':''}" data-card="${h(t.playerId)}"><b>${h(t.name)}</b>: ${name(c,t.fromId)} → ${name(c,t.toId)} · ${money(t.value)}</li>`).join('')}</ul>`;
}
export function marketView(c,ui) {
  const state=marketState(c), open=Boolean(state), received=offers(c);
  const tab=Object.hasOwn(tabs,ui.tab)?ui.tab:'buscar';
  const body=tab==='propostas'?proposals(c,received,open):tab==='vender'?selling(c,open):tab==='historico'?log(c):search(c,ui,open);
  const segments=`<div class="segments" role="group" aria-label="Seções do mercado">${Object.entries(tabs).map(([key,label])=>button('market-tab',key==='propostas'&&received.length?`${label} (${n(received.length)})`:label,'',`data-value="${key}" aria-pressed="${key===tab}"`)).join('')}</div>`;
  return heading(`Diretoria / ${n(c.season)}`,'Mercado.')+topBar(c,state)+`<div class="toolbar">${segments}</div><section class="panel">${body}</section>`;
}

const amountForm=(form,label,value,submit,cls='btn primary')=>`<form class="market-form" data-form="${form}" novalidate><label>${label}<input name="amount" inputmode="decimal" autocomplete="off" value="${h(amountText(value))}"></label><button class="${cls}" type="submit">${submit}</button></form>`;
const unavailable='<h2 id="sheet-title">Indisponível</h2><p>Este item não está mais no mercado.</p>';

export function offerSheet(c,{playerId}) {
  const found=findPlayer(c,playerId);
  if (!found || found.club.id===c.clubId || !marketState(c)) return unavailable;
  const {player:p,club:t}=found, deal=negotiation(c,p.id), value=playerValue(p);
  const countered=deal.counter!=null;
  const blocked=deal.closed || (deal.attemptsLeft<=0 && !countered);
  const actions=blocked?'<p role="status">O clube não negocia mais este jogador nesta janela.</p>':
    (countered?`<p>Contraproposta: <b>${money(deal.counter)}</b></p><div class="sheet-actions">${button('market-accept-counter',`Aceitar ${money(deal.counter)}`,'btn primary')}</div>`:'')+
    (deal.attemptsLeft>0?amountForm('offer','Sua oferta (R$ mi)',value,'Ofertar',countered?'btn':'btn primary'):'');
  return `<span class="kicker">Oferta · ${h(codes[p.position])}</span><h2 id="sheet-title">${h(p.name)}</h2><p>${h(t.name)} · Geral ${n(p.overall)} · ${n(p.age)} anos</p><dl class="metrics market-facts">${stat('Valor',money(value))}${stat('Caixa',money(cashOf(c)))}${stat('Tentativas',n(deal.attemptsLeft))}</dl>${actions}`;
}
export function counterSheet(c,{offerId}) {
  const offer=offers(c).find(o=>String(o.id)===offerId), p=offer&&findPlayer(c,offer.playerId)?.player;
  if (!p) return unavailable;
  return `<span class="kicker">Contraproposta</span><h2 id="sheet-title">${h(p.name)}</h2><p>${name(c,offer.buyerId)} ofereceu ${money(offer.amount)}.</p>${amountForm('counter','Seu preço (R$ mi)',Math.max(offer.amount,playerValue(p)),'Contrapropor')}`;
}
export function sellSheet(c,{playerId}) {
  const p=club(c,c.clubId).players.find(x=>String(x.id)===playerId);
  if (!p) return unavailable;
  return `<span class="kicker">Vender · ${h(codes[p.position])}</span><h2 id="sheet-title">${h(p.name)}</h2><p>Geral ${n(p.overall)} · ${n(p.age)} anos</p>${amountForm('sell','Preço (R$ mi)',playerValue(p),'Colocar à venda')}`;
}
