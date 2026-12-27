import { activePlayer, roleFit, slots } from '../game/squad.js';
import { currentRating } from '../game/match.js';
import { formatRating as grade, ratingExplanation } from '../game/ratings.js';
import { playerTotals } from '../game/season.js';
import { playerValue } from '../game/market.js';
import { sectors,h,n,pad,icon,href,link,button,tag,empty,heading,panel,stat,portrait,money } from './kit.js';
const positions={GK:'Goleiro',DF:'Defensor',MF:'Meio-campista',FW:'Atacante'};
const codes={GK:'GOL',DF:'DEF',MF:'MEI',FW:'ATA'};
// Nome e efeito de cada característica na partida (cartão do jogador e ficha).
const traits={finishing:['Finalização','converte mais chutes e faltas'],heading:['Cabeceio','mais gols de cabeça'],crossing:['Cruzamento','cria mais cabeçadas e assistências'],passing:['Passe','mais assistências'],playmaking:['Armação','mais assistências'],'penalty-saving':['Defesa de pênaltis','pega mais pênaltis'],reflexes:['Reflexos','defende mais chutes'],dribbling:['Drible','cava mais faltas e pênaltis'],pace:['Velocidade','finaliza mais com a bola rolando'],marking:['Marcação','adversário converte menos'],tackling:['Desarme','adversário cria menos chances'],positioning:['Posicionamento','goleiro pega mais cabeçadas; na linha, finaliza mais'],'rushing-out':['Saída do gol','pega mais chutes'],stamina:['Resistência','cansa menos']};
const traitList=list=>`<ul class="trait-list">${list.map(key=>{
  const [label,effect='sem efeito na partida']=Object.hasOwn(traits,key)?traits[key]:[key];
  return `<li><b>${h(label)}</b> · <span>${h(effect)}</span></li>`;
}).join('')}</ul>`;
const forms=['4-4-2','4-3-3','3-5-2'];
const tactics=[['stance','Postura',['Defensiva','Equilibrada','Ofensiva']],['marking','Marcação',['Leve','Normal','Intensa']],['tempo','Ritmo',['Cadenciado','Normal','Acelerado']]];
function absences(p,side) {
  const reasons=[];
  if (side?.sentOff.includes(p.id)) reasons.push('Expulso nesta partida');
  else if (side?.used.includes(p.id) && !side.lineup.includes(p.id)) reasons.push('Já substituído: não pode voltar nesta partida');
  for (const [k,label] of [['injury','Lesão'],['suspension','Suspensão']]) if (p[k]) reasons.push(`${label}: ${n(p[k])} rodada${p[k]===1?'':'s'}`);
  return reasons.join(' · ');
}
const profileLink=(p,label,cls='')=>link('perfil',label,cls,{atleta:p.id});
const fitness=p=>Math.max(0,Math.min(100,Math.round(Number(p.fitness)||0)));
const starterButton=(p,label,cls,origin,detail='')=>button('starter',label,cls,`data-id="${h(p.id)}" data-card="${h(p.id)}" data-origin="${origin}" aria-haspopup="dialog"${origin==='campo'?` aria-label="Opções de ${h(p.name)}${detail}"`:''}`);
const lastName=p=>String(p.name).trim().split(/\s+/).pop();
function penalty(position,role) {
  return `−${n((1-roleFit(position,role))*100)}%`;
}
function roleNote(position,role) {
  return position===role ? `Posição natural (${codes[role]}), sem penalidade.` : `Improviso: ${codes[position]} em ${codes[role]}, ${penalty(position,role)} de força por posição.`;
}
export function formationSheet(t, plan) {
  const { formation, gaps, unavailable } = plan;
  const manual = unavailable.length
    ? `<p>Titular indisponível: ${h(unavailable.join(', '))}. Para manter sua escolha de atletas, cancele e faça a troca em Elenco.</p>`
    : `<p>Para manter os mesmos onze, escolha quem vai jogar fora da posição natural. Depois, toque nesse titular e escolha <b>Substituir</b> para colocar um especialista do banco na vaga.</p>
       <form data-form="formation" class="sheet-actions">${gaps.map(({slot, role, candidates}) =>
         `<label>Vaga ${slot+1} · ${positions[role]}<br><select required name="slot-${slot}"><option value="" selected disabled>Escolha um titular</option>${candidates.map((id, i) => {
           const p = t.players.find(player => player.id === id);
           return `<option value="${i}">${h(p.name)} · ${codes[p.position]} → ${codes[role]} (${penalty(p.position,role)} de força)</option>`;
         }).join('')}</select></label>`).join('')}<button class="btn primary" type="submit">Confirmar improviso${gaps.length>1?'s':''}</button></form>`;
  return `<span class="kicker">Elenco · Pré-jogo</span><h2 id="sheet-title">Escalar no ${h(formation)}</h2>${manual}
    <div class="sheet-actions"><p>A escalação automática escolhe pela força; <b>Preparo</b> põe os mais descansados de cada posição. Ambas só aplicam o esquema se houver especialistas aptos para todas as vagas.</p>${button('auto',`Escalação automática · ${h(formation)}`)}${button('rested',`Preparo · ${h(formation)}`)}${button('cancel',`Cancelar · manter ${h(t.formation)}`)}</div>`;
}
function pitch(t,side,roles) {
  return `<div class="pitch" aria-label="Escalação no campo"><i class="pitch-circle" aria-hidden="true"></i>${['FW','MF','DF','GK'].map(role=>`<div class="pitch-row">${roles.map((r,i)=>{
    if (r!==role) return '';
    const p=t.players.find(x=>x.id===t.lineup[i]);
    if (!p) return '<span>Vago</span>';
    const issue=side?.sentOff.includes(p.id)?'Expulso':p.injury?'Lesionado':p.suspension?'Suspenso':'';
    const note=issue||(p.position!==r?`Improviso ${penalty(p.position,r)}`:'');
    const fit=fitness(p);
    return starterButton(p,`<span class="marker-top"><b>${pad(i+1)}</b><em class="marker-fit${fit<50?' low':''}">${fit}%</em></span><span>${h(lastName(p))}</span>${note?`<small>${h(note)}</small>`:''}`,`marker${issue?' inactive':note?' improvised':''}`,'campo',`, preparo ${fit}%`);
  }).join('')}</div>`).join('')}</div>`;
}
// Ao vivo vale a nota atual; fora da partida, a média da temporada. Encerrada a temporada, não há nota.
function ratingValue(c,t) {
  const m=c.live;
  const i=m ? m.sides.findIndex(side=>side.id===t.id) : -1;
  if (i>=0) { // clube fora desta partida (cartão do mercado) cai na média da temporada
    const stats=new Map((m.sides[i]?.stats ?? []).map(s=>[s.id,s]));
    return p=>currentRating(m,i,stats.get(p.id),p.position);
  }
  if (c.round < 39) return p=>p.minutes > 0 && p.ratedGames > 0 ? p.averageMatchRating : null;
  return null;
}
function rosterRating(c,t) {
  const value=ratingValue(c,t);
  return value ? p=>`Média: ${grade(value(p))}` : ()=>'';
}
// Conteúdo do cartão flutuante; a abertura e a posição ficam em app.js.
export function playerCard(c,t,p) {
  const rating=ratingValue(c,t);
  const facts=[['Geral',n(p.overall)],['Preparo',fitness(p)+'%']];
  if (rating) facts.push(['Média',grade(rating(p))]);
  facts.push(['Valor',money(playerValue(p))]);
  return `<strong class="pc-name">${h(p.name)}</strong><span class="pc-sub">${h(positions[p.position])} · ${n(p.age)} anos</span><dl class="pc-facts">${facts.map(([label,value])=>`<div><dt>${label}</dt><dd>${h(value)}</dd></div>`).join('')}</dl>`+
    (p.traits?.length?traitList(p.traits.slice(0,2)):'<span class="pc-sub">Sem características registradas</span>');
}
// Linha única sob o nome: indisponibilidade (se houver), barra de preparo e nota.
function playerMeta(p,rating,warning='') {
  const fit=fitness(p), score=rating(p);
  return `<span class="player-meta">${warning?`<span class="lineup-warning">${h(warning)}</span>`:''}<span class="fit" role="img" aria-label="Preparo ${fit}%"><span class="fit-track"><i style="width:${fit}%"></i></span><b>${fit}%</b></span>${score?`<span>${h(score)}</span>`:''}</span>`;
}
function roster(t,side,players,roles,rating) {
  if (!players.length) return empty('Nenhum atleta nesta lista','Consulte os outros setores do elenco.');
  return `<ul class="roster">${players.map(p=>{
    const role=roles[t.lineup.indexOf(p.id)], missing=absences(p,side);
    const improvised=role && p.position!==role;
    const label=`<span class="pos pos-${h(p.position)}">${h(codes[p.position])}</span><span class="grow"><b>${h(p.name)}</b>${playerMeta(p,rating,missing)}${improvised?`<small class="lineup-warning">${roleNote(p.position,role)}</small>`:''}</span><strong class="rating">Geral ${n(p.overall)}</strong>${icon(role?'swap':'next')}`;
    return `<li>${role ? starterButton(p,label,'roster-player','lista') : `<a data-nav data-card="${h(p.id)}" draggable="false" href="${href('perfil',{atleta:p.id})}" class="roster-player">${label}</a>`}</li>`;
  }).join('')}</ul>`;
}
// Somente dados de apresentação. A decisão é revalidada por swapPlayer ao escolher o reserva.
export function playerSheet(c,t,p,showReserves) {
  const index=t.lineup.indexOf(p.id);
  if (index<0) throw new Error('Este atleta já não está entre os titulares.');
  const role=slots(t.formation)[index], side=c.live?.sides.find(s=>s.id===t.id);
  const eligible=t.players.filter(r=>!t.lineup.includes(r.id) && activePlayer(r,side) && !side?.used.includes(r.id));
  const reason=c.round===39 ? 'A temporada terminou.' : c.live && !c.live.paused ? 'Pause a partida para substituir.' :
    side?.sentOff.includes(p.id) ? 'O jogador expulso não pode ser substituído.' : side?.subs>=5 ? 'As cinco substituições já foram usadas.' :
    !eligible.length ? 'Não há reservas disponíveis para entrar.' : '';
  const rating = c.live ? rosterRating(c,t) : ()=>'';
  const header=`<span class="kicker">${showReserves?'Substituir titular':'Titular'} · ${h(codes[p.position])}</span><h2 id="sheet-title">${h(p.name)}</h2><p>Geral ${n(p.overall)} · Preparo ${n(p.fitness)}%${rating(p)?' · '+rating(p):''}${p.position!==role?' · Vaga atual: '+codes[role]:''}</p>`;
  if (!showReserves) return header+`<div class="sheet-actions">${button('pick-reserve',icon('swap')+' Substituir','btn primary',reason?'disabled':'')}${profileLink(p,icon('elenco')+' Ver perfil','btn')}</div>`+(reason?`<p>${h(reason)}</p>`:'');
  if (reason) return header+`<p role="status">${h(reason)}</p>`;

  eligible.sort((a,b)=>b.overall-a.overall || b.fitness-a.fitness || a.name.localeCompare(b.name,'pt-BR'));
  const same=eligible.filter(r=>r.position===p.position);
  const other=eligible.filter(r=>r.position!==p.position);
  function group(title,list) {
    if (!list.length) return '';
    return `<section class="reserve-group"><h3>${title}</h3><ul>${list.map(r=>`<li>${button('bring-in',
      `<span class="pos pos-${h(r.position)}">${codes[r.position]}</span><span class="grow"><b>${h(r.name)}</b>${playerMeta(r,rating)}${r.position!==role?`<small>${roleNote(r.position,role)}</small>`:''}</span><strong class="rating">Geral ${n(r.overall)}</strong>`,
      'reserve-option',`data-id="${h(r.id)}" data-card="${h(r.id)}"`)}</li>`).join('')}</ul></section>`;
  }
  // A posição do jogador e a função da vaga podem divergir por improviso manual.
  const naturalForSlot=other.filter(r=>r.position===role);
  return header+'<p>Toque no reserva que vai entrar.</p>'+
    (same.length?group(`Mesma posição · ${codes[p.position]}`,same):`<p class="fine">Sem reserva apto da mesma posição (${codes[p.position]}).</p>`)+
    group(`Posição natural da vaga · ${codes[role]}`,naturalForSlot)+group('Outras posições',other.filter(r=>r.position!==role));
}
const tacticText=p=>tactics.map(([key,,labels])=>labels[(p.tactics?.[key]??0)+1]??'—').join(' · ');
// Na tela fica só o botão; a lista e o formulário abrem num painel, para não ocupar espaço.
function presetButton(c) {
  const total=c.presets?.length??0;
  return `<div class="preset-box">${button('presets',`Esquemas salvos${total?` (${n(total)})`:''}`,'btn','aria-haspopup="dialog"')}</div>`;
}
export function presetSheet(c) {
  const list=c.presets??[], locked=c.round===39 || Boolean(c.live&&!c.live.paused);
  const rows=list.length
    ? `<ul class="preset-list">${list.map(p=>`<li><div class="grow"><strong>${h(p.name)}</strong><p class="fine">${h(p.formation)} · ${h(tacticText(p))}</p></div><div class="preset-actions">${button('preset-apply','Aplicar','btn',`data-id="${h(p.id)}" aria-label="Aplicar o esquema ${h(p.name)}" ${locked?'disabled':''}`)}${button('preset-delete','Apagar','btn danger',`data-id="${h(p.id)}" aria-label="Apagar o esquema ${h(p.name)}"`)}</div></li>`).join('')}</ul>`
    : '<p class="fine">Nenhum esquema salvo ainda.</p>';
  return `<span class="kicker">Plano de jogo</span><h2 id="sheet-title">Esquemas salvos</h2>${rows}<form class="preset-form" data-form="preset"><label>Salvar formação e tática atuais como<input data-preset-name maxlength="30" required autocomplete="off" placeholder="Ex.: Retranca fora de casa"></label><button class="btn primary" type="submit">Salvar</button></form>`;
}
// Top 10 do seu elenco na temporada. O cartão do jogador abre ao passar o mouse ou segurar o dedo.
function ranking(title,rows,value,fallback) {
  const list=rows.length
    ? `<ol class="leaders">${rows.slice(0,10).map((p,i)=>`<li><small>${pad(i+1)}</small><span><a data-nav data-card="${h(p.id)}" draggable="false" href="${href('perfil',{atleta:p.id})}"><b>${h(p.name)}</b></a><small>${h(positions[p.position])}</small></span><strong>${value(p)}</strong></li>`).join('')}</ol>`
    : `<p class="fine">${fallback}</p>`;
  return panel('Top 10',title,list);
}
export function statistics(c,t) {
  const games=Math.max(0,...t.players.map(p=>p.appearances??0)), minimum=Math.max(1,Math.min(3,games));
  const by=(value,filter)=>t.players.filter(filter).sort((a,b)=>value(b)-value(a)||a.minutes-b.minutes||a.name.localeCompare(b.name,'pt-BR'));
  const goals=by(p=>p.goals,p=>p.goals>0);
  const assists=by(p=>p.assists??0,p=>p.assists>0);
  const ratings=by(p=>p.averageMatchRating,p=>p.ratedGames>=minimum);
  return link('elenco',`${icon('back')} Elenco`,'text-link')+heading(`Prancheta / ${h(t.short)}`,'Estatísticas.',`${h(t.name)} · Temporada ${n(c.season)}.`)+
    `<div class="overview stats-grid">${ranking('Gols',goals,p=>n(p.goals),'Ninguém marcou ainda nesta temporada.')}`+
    ranking('Assistências',assists,p=>n(p.assists),'Nenhuma assistência registrada ainda.')+
    ranking(`Melhores médias`,ratings,p=>grade(p.averageMatchRating),'Ainda não há jogos suficientes para uma média.')+'</div>'+
    (ratings.length?`<p class="fine">Médias: mínimo de ${n(minimum)} ${minimum===1?'jogo':'jogos'}.</p>`:'');
}
export function squad(c,t) {
  const side=c.live?.sides?.find(s=>s.id===t.id), locked=c.round===39 || Boolean(c.live&&!c.live.paused);
  const roles=slots(t.formation), lineup=t.lineup.map(id=>t.players.find(p=>p.id===id)).filter(Boolean);
  const rating=rosterRating(c,t);
  const reserves=t.players.filter(p=>!t.lineup.includes(p.id)), active=lineup.filter(p=>activePlayer(p,side)).length;
  return heading(`Prancheta / ${h(t.short)}`,'Elenco.',`${h(t.name)} · ${n(t.players.length)} jogadores registrados.`)+
    link('estatisticas',`Estatísticas ${icon('next')}`,'text-link stats-link')+
    (c.live?`<div class="callout">${icon('pause')}<div><b>Partida pausada aos ${n(c.live.minute)}′</b><p>${n(side?.subs||0)} de 5 substituições usadas.</p></div>${link('ao-vivo','Voltar ao placar','btn primary')}</div>`:'')+
    `<div class="overview pitch-grid">${panel('Onze iniciais','Escalação',`<p class="lineup-hint">${side?'Toque em um titular para escolher quem entra.':'Toque em um titular para ver o perfil ou substituí-lo.'}</p>`+pitch(t,side,roles)+sectors(t,side)+`<div class="tool-group"><span class="kicker">Formação</span><div class="segments">${forms.map(f=>button('formation',f,'',`data-value="${f}" aria-pressed="${f===t.formation}" ${locked?'disabled':''}`)).join('')}</div></div>`,'<div class="lineup-tools">'+button('auto','Escalação automática','btn subtle',locked||side?'disabled':'')+button('rested','Preparo','btn subtle',locked||side?'disabled':'')+'</div>')}${panel('Plano de jogo','Tática',tactics.map(([key,title,labels])=>`<fieldset class="tool-group"><legend>${title}</legend><div class="segments">${labels.map((l,i)=>button('tactic',l,'',`data-key="${key}" data-value="${i-1}" aria-pressed="${t.tactics[key]===i-1}" ${locked?'disabled':''}`)).join('')}</div></fieldset>`).join('')+`<p class="fine">Ritmo e marcação mais intensos aumentam o desgaste.</p>`+presetButton(c))}</div>`+
    `<div class="overview roster-grid">${panel('Escalação','Titulares',roster(t,side,lineup,roles,rating),tag(`${n(active)} / ${n(lineup.length)} ativos`))}${panel('No banco','Reservas',roster(t,side,reserves,roles,rating),tag(n(reserves.length)))}</div>`;
}
function productionStats(p) {
  return `<dl class="metrics">${[['Jogos','appearances'],['Minutos','minutes'],['Gols','goals'],['Finalizações','shots'],['Defesas','saves'],['Amarelos','yellows'],['Vermelhos','reds']].map(([label,k])=>stat(label,n(p[k]))).join('')}${stat('Média de atuação (0–10)',grade(p.averageMatchRating))}${stat('Jogos com nota',n(p.ratedGames ?? 0))}</dl>`;
}
function progression(c,p) {
  const current=[c.season,p.overall,p.appearances,p.minutes,p.goals,p.averageMatchRating,p.ratedGames];
  const rows=[current,...(p.seasons??[]).slice().reverse()];
  return `<div class="table-scroll" tabindex="0" role="region" aria-label="Evolução por temporada"><table><caption class="sr">Edição atual e últimas cinco edições registradas</caption><thead><tr>${['Ano','Geral (1–99)','Jogos','Minutos','Gols','Média (0–10)','Jogos com nota'].map(s=>`<th scope="col">${s}</th>`).join('')}</tr></thead><tbody>${rows.map(([year,overall,games,minutes,goals,avg,count])=>`<tr><th scope="row">${n(year)}</th>${[overall,games,minutes,goals].map(v=>`<td>${n(v)}</td>`).join('')}<td>${grade(avg)}</td><td>${n(count ?? 0)}</td></tr>`).join('')}</tbody></table></div>`;
}
export function profile(c,t,id) {
  const p=t.players.find(v=>String(v.id)===id);
  if (!p) return heading('Elenco','Perfil indisponível.')+empty('Atleta não encontrado','O jogador pode ter deixado o elenco.')+link('elenco','Voltar ao elenco');
  const side=c.live?.sides?.find(s=>s.id===t.id), unavailable=absences(p,side);
  return link('elenco',`${icon('back')} Elenco`,'text-link')+heading(`Ficha técnica / ${h(t.short)}`,h(p.name))+
    `<section class="panel dossier"><div class="id-block">${portrait(p)}<div><span class="kicker">${h(t.name)}</span><h2>${h(positions[p.position])}</h2><p>${n(p.age)} anos · ${t.lineup.includes(p.id)?activePlayer(p,side)?'Titular':'Titular indisponível':'Reserva'}</p>${tag(h(unavailable || 'Disponível'))}</div></div><dl class="metrics">${stat('Geral (1–99)',n(p.overall))}${stat('Atuação na última partida do clube',grade(p.matchRating))}${stat('Potencial',n(p.potential))}${stat('Preparo',n(p.fitness)+'%')}</dl></section>`+
    `<div class="overview">${panel('Observação','Características',p.traits?.length?traitList(p.traits):empty('Sem características registradas','A fonte não detalhou as especialidades deste atleta.'))}${panel('Na temporada','Produção',productionStats(p))}</div>`+
    panel('Edições registradas','Totais na carreira',productionStats(playerTotals(p)))+
    panel('Nota e participação','Evolução por temporada',progression(c,p)+`<p class="fine">${h(ratingExplanation)} A média usa apenas partidas com nota registrada.</p>`)+
    panel('Origem dos dados','Relatório do observador',`<dl class="archive-list"><div><dt>Fonte</dt><dd>${h(p.source || 'Não informada')}</dd></div><div><dt>Confiança na estimativa</dt><dd>${Number.isFinite(p.confidence)?n(100*p.confidence)+'%':'Sem estimativa'}</dd></div><div><dt>Indisponibilidades</dt><dd>${h(unavailable||'Nenhuma registrada')}</dd></div></dl><p class="fine">A confiança descreve a evidência da nota, não o moral do jogador.</p>`);
}
