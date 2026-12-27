import { nextFixture, standings } from '../game/index.js';
import { activePlayer } from '../game/squad.js';
import { bestPlayers } from '../game/season.js';
import { marketState, offers } from '../game/market.js';
import { sectors,h,n,pad,club,name,icon,href,link,button,tag,empty,heading,panel,stat,badge,engraving } from './kit.js';

const go = (page,label,params) => link(page,`${label} ${icon('arrow')}`,'text-link',params);
const half = r => r <= 19 ? 'Turno' : 'Returno';
const score = f => f.score ? `${n(f.score[0])} : ${n(f.score[1])}` : '×';
const turn = c => Math.min(c.round,38);
const matchCTA = c => c.live ? link('ao-vivo',`Voltar à partida ${icon('arrow')}`,'btn dark') : button('kick',`Jogar rodada ${icon('play')}`,'btn dark');
function teamBlock(t,rank='') { return `<div class="team-block">${badge(t,true)}<b>${h(t?.name)}${rank?` <span class="team-rank" title="${n(rank)}º na tabela" aria-label="${n(rank)}º na tabela">${n(rank)}º</span>`:''}</b></div>`; }
// Posição do adversário na tabela; antes do primeiro jogo a ordem ainda não diz nada.
function opponentRank(c,id) {
  if (id===c.clubId) return '';
  const row=standings(c,club(c,id).division).find(r=>r.id===id);
  return row?.played ? row.rank : '';
}
export function picker(c,snapshot,selected) {
  const teams=(c || snapshot)?.clubs?.filter(t=>t.division === 'A') || [];
  const active=teams.find(t=>t.id === selected), season=c?.season ?? snapshot?.season;
  return heading(c?.needsClub ? 'Mercado de técnicos' : 'Carreira / Contratação',c?.needsClub ? 'Um novo vestiário.' : 'Escolha seu clube.',c?.needsClub ? 'Seu clube caiu para a Série B. Assuma um dos participantes da nova Série A para continuar.' : 'O primeiro apito é seu. Escolha quem você vai comandar na Série A.') +
    `<section class="ticket picker-ticket">${engraving}<div class="ticket-inner"><span class="edition">${icon('pitch')} CADERNO DO TÉCNICO</span><h2${active ? ' class="chosen-club"' : ''}>${active ? badge(active,true)+'<span>'+h(active.name)+'</span>' : 'A vaga é sua.'}</h2><p>${active ? `${n(active.players?.length)} atletas no elenco · Série A` : `${n(teams.length)} clubes na disputa · Edição ${n(season)}`}</p>${active ? sectors(active) : ''}${button('sign',`${active ? 'Assumir clube' : 'Selecione um clube'} ${icon('arrow')}`,'btn dark',active ? '' : 'disabled')}</div><div class="stub"><span>BR / A</span><b>${n(season)}</b></div></section>`+
    panel('Diretório / Série A','Clubes disponíveis',teams.length ? `<div class="club-grid">${teams.map(t=>`<button type="button" class="club-choice" data-act="pick" data-id="${h(t.id)}" aria-pressed="${t === active}">${badge(t)}<span>${h(t.name)}<small>${h(t.short)}</small></span>${t === active ? icon('check') : ''}</button>`).join('')}</div><p class="fine">${h((c || snapshot).label)}</p>` : empty('Nenhum clube disponível','Não foi possível carregar a edição. Reabra o aplicativo para tentar novamente.'));
}
function feature(c,f) {
  if (!f) return `<section class="ticket"><div class="ticket-inner">${engraving}<span class="edition">${icon('trophy')} EDIÇÃO ENCERRADA</span><h2>Fim de temporada.</h2>${link('temporada',`Ver balanço ${icon('arrow')}`,'btn dark')}</div></section>`;
  return `<section class="ticket">${engraving}<div class="ticket-inner"><div class="ticket-line"><span class="edition">${icon('pitch')} JOGO DE CAPA</span><span class="ink-pill">${c.live ? 'Em andamento' : 'Próxima partida'}</span></div><div class="versus">${teamBlock(club(c,f.home),opponentRank(c,f.home))}<span>${c.live ? score(c.live) : '×'}</span>${teamBlock(club(c,f.away),opponentRank(c,f.away))}</div><div class="ticket-footer"><span>Brasileirão · Série A<br><b>${half(c.round)} / Rodada ${pad(c.round)}</b></span>${matchCTA(c)}</div></div><div class="stub"><span>JORNADA</span><b>${pad(c.round)}</b></div></section>`;
}
function fixtureRows(c,list) {
  if (!list?.length) return empty('Sem confrontos','Não há jogos publicados para esta rodada.');
  return `<ul class="fixtures">${list.map(f=>{const mine=[f.home,f.away].includes(c.clubId);return `<li class="${mine?'mine':''}"><span>${name(c,f.home)} ${badge(club(c,f.home))}</span><b aria-label="${f.score?'Placar':'Contra'}">${score(f)}</b><span>${badge(club(c,f.away))} ${name(c,f.away)}</span></li>`;}).join('')}</ul>`;
}
function clubRun(c,t) {
  const played=[], upcoming=[];
  const mine=f=>f.home===t.id || f.away===t.id;
  const addRound=(round,r,year)=>{
    const f=round.find(mine);
    if (!f) return;
    const home=f.home===t.id, opponent=name(c,home?f.away:f.home);
    const label=`<span>${n(year)} · Rodada ${pad(r)} · ${home?'Casa':'Fora'}</span><b>${opponent}</b>`;
    if (f.score) {
      const gf=f.score[home?0:1], ga=f.score[home?1:0];
      played.push(`<li><div>${label}</div><strong>${gf>ga?'Vitória':gf===ga?'Empate':'Derrota'} · ${n(gf)} : ${n(ga)}</strong></li>`);
    } else if (r!==c.live?.round) upcoming.push(`<li><div>${label}</div></li>`);
  };
  const rounds=c.fixtures[t.division], past=c.round-1;
  if (past<5) c.formTail?.forEach((round,i)=>{if (i>=past) addRound(round,34+i,c.season-1);});
  // Até cinco resultados anteriores e três adversários; o jogo em curso já está na capa.
  const start=Math.max(0,past-5), end=Math.min(rounds.length,past+3+(c.live?1:0));
  for (let i=start;i<end;i++) addRound(rounds[i],i+1,c.season);
  const list=(rows,fallback)=>rows.length?`<ol class="club-run">${rows.join('')}</ol>`:`<p class="fine">${fallback}</p>`;
  return `<div class="overview">${panel('Forma do clube','Últimos cinco resultados',list(played,'Nenhum resultado anterior registrado para este clube.'),c.lastMatch?go('resumo','Súmula'): '')}${panel('Calendário do clube','Próximos adversários',list(upcoming,'Não há outro confronto agendado nesta edição.'),go('partidas','Agenda'))}</div>`;
}
// Só existe com a janela aberta.
function marketNotice(c) {
  const state=marketState(c);
  if (!state) return '';
  const total=offers(c).length;
  return `<div class="notice market-note"><span><b>Janela aberta · dia ${n(state.day)} de ${n(state.days)}${total?` · ${n(total)} proposta${total===1?'':'s'}`:''}</b> · jogar a rodada encerra</span>${go('mercado','Ver')}</div>`;
}
export function home(c) {
  const t=club(c,c.clubId), row=standings(c,t.division).find(r=>r.id===t.id), f=nextFixture(c);
  const side=c.live?.sides.find(s=>s.id===t.id), unavailable=t.players.filter(p=>!activePlayer(p,side));
  const active=t.lineup.length-unavailable.filter(p=>t.lineup.includes(p.id)).length;
  return heading(`Caderno do técnico / ${n(c.season)}`,'Início.',`O dia de jogo do ${h(t.name)}.`)+marketNotice(c)+feature(c,f)+`<div class="overview">${panel('01 / Campanha','Seu campeonato',`<dl class="metrics">${stat('Posição',n(row.rank)+'º')}${stat('Pontos',n(row.pts))}${stat('Jogos',n(row.played))}</dl>`,go('classificacao','Tabela'))}${panel('02 / Vestiário','Prancheta',`<dl class="metrics">${stat('Esquema',h(t.formation))}${stat('Titulares aptos',n(active))}${stat('Desfalques',n(unavailable.length))}</dl>`,go('elenco','Ajustar'))}</div>` + clubRun(c,t);
}
function series(page,div,params={}) { return `<nav class="segments" aria-label="Divisão">${['A','B'].map(d=>`<a data-nav href="${href(page,{...params,serie:d})}" ${d===div?'aria-current="true"':''}>Série ${d}</a>`).join('')}</nav>`; }
export function agenda(c,q) {
  const div=q.get('serie')==='B'?'B':'A', wanted=Number(q.get('rodada')), r=Number.isInteger(wanted)&&wanted>=1&&wanted<=38?wanted:turn(c);
  const select=`<label class="inline-select">Rodada <select data-change="round" data-div="${div}">${Array.from({length:38},(_,i)=>`<option value="${i+1}" ${r===i+1?'selected':''}>${pad(i+1)} · ${half(i+1)}</option>`).join('')}</select></label>`;
  return heading(`Competição / ${n(c.season)}`,'Partidas.','As 38 rodadas do campeonato, do primeiro turno ao apito final.')+
    `<div class="toolbar">${series('partidas',div,{rodada:r})}${select}</div>`+panel(`${half(r)} / Série ${div}`,`Rodada ${pad(r)}`,fixtureRows(c,c.fixtures?.[div]?.[r-1])+`<div class="spread pager">${r>1?link('partidas',`${icon('back')} Anterior`,'btn',{rodada:r-1,serie:div}):'<span></span>'}${r<38?link('partidas',`Próxima ${icon('next')}`,'btn',{rodada:r+1,serie:div}):''}</div>`,tag(r<c.round?'Encerrada':r===c.round?'Rodada atual':'Agendada'))+
    (div==='A' && r===c.round ? `${marketNotice(c)}<div class="actions">${matchCTA(c)}</div>` : div==='A' && c.lastMatch?.round===r ? go('resumo','Ver sua súmula') : '');
}
export function duelList(c,games,notice='') {
  const list=games.length ? `<ol class="duel-list">${games.map(g=>{
    const home=g.home===g.clubId, diff=(g.score[0]-g.score[1])*(home?1:-1);
    const result=diff>0?'Vitória':diff<0?'Derrota':'Empate';
    return `<li><div><small>${n(g.season)} · Rodada ${pad(g.round)} · ${home?'Casa':'Fora'}</small><span>${name(c,g.home)} <b>${n(g.score[0])} × ${n(g.score[1])}</b> ${name(c,g.away)}</span></div>${tag(result)}</li>`;
  }).join('')}</ol>` : `<p class="fine">${notice?'Nenhum confronto disponível neste aparelho.':'Nenhum confronto encerrado registrado contra este clube.'}</p>`;
  return list+(notice?`<p class="fine" role="status">${h(notice)}</p>`:'');
}
export function duelSheet(c,{opponent,games,notice}) {
  return `<span class="kicker">Histórico do técnico</span><h2 id="sheet-title">Contra ${name(c,opponent)}</h2><p>Seus últimos três confrontos, do mais recente ao mais antigo.</p><div data-duel-list>${duelList(c,games,notice)}</div>`;
}
function tableBody(c,rows,div,interactive=false) {
  if (!rows?.length) return empty('Tabela indisponível','Não há classificação nesta edição.');
  const teamCell=id=>{
    const label=badge(club(c,id))+name(c,id);
    return interactive ? button('duels',label,'team-inline duel-club',`data-id="${h(id)}" aria-haspopup="dialog" aria-label="Ver meus confrontos contra ${name(c,id)}"`) : `<span class="team-inline">${label}</span>`;
  };
  return `<div class="table-scroll" role="region" aria-label="Classificação da Série ${div}, deslize para ver todas as colunas" tabindex="0"><table><caption class="sr">Classificação da Série ${div}</caption><thead><tr>${['#','Clube','Pts','J','V','E','D','GP','GC','SG'].map(s=>`<th scope="col">${s}</th>`).join('')}</tr></thead><tbody>${rows.map((r,i)=>`<tr ${interactive?'data-duel-row':''} class="${r.id===c.clubId?'my-row':''}"><td><span class="rank ${div==='B'&&i<4?'up':div==='A'&&i>=16?'down':''}">${pad(i+1)}</span></td><th scope="row">${teamCell(r.id)}</th>${[r.pts,r.played,r.w,r.d,r.l,r.gf,r.ga,r.gd??r.gf-r.ga].map(x=>`<td>${n(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div><p class="fine">${div==='A'?'17º ao 20º: descenso para a Série B.':'1º ao 4º: acesso à Série A.'} SG: saldo de gols.${interactive?' Toque em um clube para ver seus confrontos.':''}</p>`;
}
function leaders(c,rows,merit=false) {
  if (!rows?.length) return merit ? empty('Sem destaques registrados','O ranking considera apenas atletas que entraram em campo.') : empty('A rede ainda não balançou','A artilharia aparece depois do primeiro gol na divisão.');
  return `<ol class="leaders">${rows.map((p,i)=>`<li><small>${pad(i+1)}</small>${badge(club(c,p.clubId))}<span><b>${h(p.name)}</b><small>${name(c,p.clubId)}</small></span><strong>${merit?h(p.merit.toLocaleString('pt-BR')):n(p.goals)} <small>${merit?'pts':'gols'}</small></strong></li>`).join('')}</ol>`+(merit?'<p class="fine">Mérito acumulado por gols, defesas, chutes, minutos e atuação defensiva sem sofrer gol. Cartões descontam pontos.</p>':'');
}
export function classification(c,q) {
  const div=q.get('serie')==='B'?'B':'A';
  const tabs={tabela:'Tabela',artilharia:'Artilharia',destaques:'Melhores jogadores'};
  const tab=Object.hasOwn(tabs,q.get('aba'))?q.get('aba'):'tabela';
  let body;
  if (tab==='tabela') body=tableBody(c,standings(c,div),div,true);
  else if (tab==='destaques') body=leaders(c,bestPlayers(c,div),true);
  else {
    const scorers=c.clubs.filter(t=>t.division===div).flatMap(t=>t.players.filter(p=>p.goals>0).map(p=>({name:p.name,goals:p.goals,minutes:p.minutes,clubId:t.id}))).sort((a,b)=>b.goals-a.goals||a.minutes-b.minutes).slice(0,10);
    body=leaders(c,scorers);
  }
  return heading(`Almanaque / ${n(c.season)}`,'Classificação.')+`<div class="toolbar">${series('classificacao',div,{aba:tab})}<nav class="segments" aria-label="Ranking">${Object.entries(tabs).map(([key,label])=>link('classificacao',label,key===tab?'on':'',{serie:div,aba:key})).join('')}</nav></div>`+panel(`Série ${div} / Temporada`,tabs[tab],body);
}
function archiveCard(c,a) {
  const names=ids=>(ids||[]).map(id=>name(c,id)).join(' · ')||'Sem registro';
  return panel(`Memória / ${n(a.season)}`,`Brasileirão ${n(a.season)}`,`<dl class="archive-list"><div><dt>Campeão da Série A</dt><dd>${name(c,a.champions?.A)}</dd></div><div><dt>Campeão da Série B</dt><dd>${name(c,a.champions?.B)}</dd></div><div><dt>Subiram à Série A</dt><dd>${names(a.promoted)}</dd></div><div><dt>Caíram à Série B</dt><dd>${names(a.relegated)}</dd></div></dl>${['A','B'].map(div=>`<details><summary>Série ${div} · tabela, artilharia e destaques</summary>${tableBody({clubs:c.clubs,clubId:a.clubId},a.tables?.[div],div)}<h3>Artilheiros da edição</h3>${leaders(c,a.topScorers?.[div])}${a.bestPlayers?.[div]?`<h3>Melhores jogadores</h3>${leaders(c,a.bestPlayers[div],true)}`:''}</details>`).join('')}`,icon('trophy'));
}
export function seasonView(c,end) {
  if (end && c.round!==39) return heading('Arquivo do campeonato','Temporada em andamento.',`A edição ${n(c.season)} está na rodada ${pad(c.round)}. O balanço fica disponível após a rodada 38.`)+link('inicio','Voltar ao início','btn primary');
  const history=c.history||[], last=history[history.length-1];
  return heading('Arquivo do campeonato',end?'Fim de temporada.':'Histórico.',end?'Os resultados das 38 rodadas estão fechados.':'Títulos, acessos, quedas e artilheiros de cada edição encerrada.')+
    (end&&c.round===39?`<div class="callout">${icon('trophy')}<div><b>${last?.relegated?.includes(c.clubId)?'Seu clube foi rebaixado.':'A próxima edição espera por você.'}</b><p>${last?.relegated?.includes(c.clubId)?'Ao virar a temporada, escolha outro clube da Série A.':'A divisão de cada clube e os elencos serão atualizados.'}</p></div>${button('season','Iniciar próxima temporada','btn primary')}</div>`:'')+
    (history.length?(end?[last]:[...history].reverse()).map(a=>archiveCard(c,a)).join(''):empty('O arquivo começa na rodada 38','Ao terminar a primeira temporada, o balanço da edição fica disponível aqui.'));
}
function managerStats(c) {
  const campaigns=c.history.map(a=>a.tables.A.find(row=>row.id===a.clubId));
  // Na rodada 39 a edição atual já está no arquivo. A nova escolha de clube ainda não é uma campanha.
  if (c.round!==39 && !c.needsClub) campaigns.push(standings(c,club(c,c.clubId).division).find(r=>r.id===c.clubId));
  const sum=k=>campaigns.reduce((v,r)=>v+(r?.[k]??0),0);
  return panel('Carreira do técnico','Campanha acumulada',`<dl class="metrics">${[['Jogos','played'],['Vitórias','w'],['Empates','d'],['Derrotas','l'],['Pontos','pts']].map(([label,k])=>stat(label,n(sum(k)))).join('')}</dl>`);
}
export function careerView(c,snapshot,cloud=false) {
  return heading('Área técnica','Carreira.',cloud?'Gerencie esta carreira na sua biblioteca privada.':'Gerencie sua trajetória neste dispositivo.')+(c?panel('Carreira em andamento',h(club(c,c.clubId)?.name || 'Clube pendente'),`<dl class="metrics">${stat('Temporada',n(c.season))}${stat('Rodada',c.round>38?'Final':pad(c.round))}${stat('Edições completas',n(c.history?.length))}</dl><div class="actions">${link(c.needsClub?'clubes':c.live?'ao-vivo':c.round===39?'temporada':'inicio','Continuar carreira '+icon('arrow'),'btn primary')}${go('historico','Histórico')}</div>`):panel('Primeira convocação','Sem carreira em andamento',link('clubes','Escolher meu clube '+icon('arrow'),'btn primary')))+
    (c?managerStats(c):'')+panel('Caderno de dados','Sobre esta edição',`<p>${h((c || snapshot)?.label || 'Edição local')}</p><p class="fine">${h((c || snapshot)?.source || 'Fonte não informada.')}. Os atributos são estimativas para a simulação.</p><a class="text-link" href="./credits.txt">Créditos do pacote instalado ${icon('arrow')}</a>`)+(cloud?panel('Biblioteca privada','Começar outra carreira',`<p>Volte para Meus saves e crie outro save. Sua carreira atual continua na biblioteca.</p>${button('library','Voltar para Meus saves')}`):c?panel('Dados locais','Reiniciar carreira',`<p>Apaga a carreira deste dispositivo, inclusive o histórico. Você poderá escolher um novo clube.</p>${button('reset','Reiniciar carreira…','btn danger')}`):'');
}
