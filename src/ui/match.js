import { goalSummary } from './goals.js';
import { currentRating } from '../game/match.js';
import { formatRating, ratingExplanation } from '../game/ratings.js';
import './match-ratings.css';
import { soundOn } from '../audio.js';
import { standings } from '../game/league.js';
import { activePlayer } from '../game/squad.js';
import { forcedSubs } from '../game/index.js';
import { h,n,pad,club,icon,link,button,empty,heading,panel,badge,stat } from './kit.js';
const kinds={start:'Início',goal:'Gol',save:'Defesa',shot:'Finalização',block:'Bloqueio',post:'Trave',yellow:'Amarelo',red:'Vermelho',injury:'Lesão',sub:'Troca',halftime:'Intervalo',end:'Fim'};
function events(m) {
  return m.events?.length ? `<ol class="feed">${[...m.events].reverse().map(e=>`<li class="${e.type==='goal'?'gol':''}"><time>${n(e.minute)}′</time><div><span>${h(Object.hasOwn(kinds,e.type)?kinds[e.type]:'Lance')}</span><p>${h(e.text)}</p></div></li>`).join('')}</ol>` : empty('Aguardando lances','O primeiro lance aparece assim que a bola rolar.');
}
function stats(m) {
  return [['Posse de bola','possession','%'],['Finalizações','shots','']].map(([title,key,suffix])=>{const [a,b]=m[key]||[], total=a+b;
    return `<div class="comparison"><div><b>${n(a)}${suffix}</b><span>${title}</span><b>${n(b)}${suffix}</b></div><meter min="0" max="100" value="${total?n(100*a/total):50}" aria-label="${title} do mandante"></meter></div>`;}).join('');
}
export function clock(m) { return `${m.halftime?'Intervalo':m.paused?'Pausado':m.minute===90?'Encerrado':'Ao vivo'} · ${pad(m.minute)}′`; }
export const scoreboard = m => `${n(m.score?.[0])}<i>:</i>${n(m.score?.[1])}`;
const statsByPlayer = side => new Map((side?.stats ?? []).map(s => [String(s.id), s]));
const minutesPlayed = s => s?.minutes > 0 ? `${n(s.minutes)}′` : '—';
function liveRatings(m, teams) {
  const tables = teams.map((team, i) => {
    const stats = statsByPlayer(m.sides?.[i]);
    // O reserva já tem uma linha oculta: uma troca só precisa revelá-la no próximo tick.
    const rows = (team?.players ?? []).map(p => {
      const s = stats.get(String(p.id));
      return `<tr data-player="${h(p.id)}" data-position="${h(p.position)}"${s ? '' : ' hidden'}><th scope="row">${h(p.name)}</th><td>${minutesPlayed(s)}</td><td>${formatRating(currentRating(m,i,s,p.position))}</td></tr>`;
    }).join('');
    return `<details class="live-ratings"><summary>${i === 0 ? 'Mandante' : 'Visitante'} · ${h(team?.name)}</summary><table><caption class="sr">Atuação atual de ${h(team?.name)}</caption><thead><tr><th scope="col">Atleta</th><th scope="col">Min.</th><th scope="col">Nota</th></tr></thead><tbody data-rating-side="${i}">${rows}</tbody></table></details>`;
  }).join('');
  return panel('Notas ao vivo','Atuação atual (0–10)',tables+'<p class="fine">Abra um time para ver quem participou. A nota acompanha o placar e os minutos de cada atleta. Sem minutos: —.</p>');
}
function updateLiveRatings(root, m) {
  for (const body of root.querySelectorAll('[data-rating-side]')) {
    const i = Number(body.dataset.ratingSide), stats = statsByPlayer(m.sides[i]);
    for (const row of body.rows) {
      const s = stats.get(row.dataset.player);
      if (!s) continue;
      if (row.hidden) row.hidden = false;
      const minutes = minutesPlayed(s), grade = formatRating(currentRating(m,i,s,row.dataset.position));
      if (row.cells[1].textContent !== minutes) row.cells[1].textContent = minutes;
      if (row.cells[2].textContent !== grade) row.cells[2].textContent = grade;
    }
  }
}
export function updateMatch(root,m,feedChanged) {
  const q=s=>root.querySelector(s);
  q('[data-clock]').textContent=clock(m);
  q('[data-score]').innerHTML=scoreboard(m);
  q('[data-time]').value=m.minute;
  q('[data-stats]').innerHTML=stats(m);
  updateLiveRatings(root,m);
  if (feedChanged) q('[data-feed]').innerHTML=events(m);
}
function roundImpact(c,m) {
  let impact=m.impact;
  if (!impact) { // Súmula de um save antigo: não deduzir posição anterior a partir do placar.
    const row=standings(c,club(c,c.clubId).division).find(r=>r.id===c.clubId);
    const i=m.home===c.clubId?0:1, diff=m.score[i]-m.score[1-i];
    impact={ afterRank:row.rank, afterPoints:row.pts, beforePoints:row.pts-(diff>0?3:diff===0?1:0) };
  }
  const { beforeRank,afterRank,beforePoints,afterPoints }=impact;
  const rank=beforeRank!=null?`${n(beforeRank)}º → ${n(afterRank)}º`:`${n(afterRank)}º${m.round===1?' (estreia)':''}`;
  return panel('Rodada encerrada','Impacto na classificação',`<dl class="metrics">${stat('Posição',rank)}${stat('Pontos',`${n(beforePoints)} → ${n(afterPoints)} (+${n(afterPoints-beforePoints)})`)}</dl>`,link('classificacao','Ver tabela','text-link'));
}
function appearanceRatings(m, teams, clubs=[]) {
  const panels = (m.sides ?? []).map((side,i) => {
    // Quem foi vendido depois do jogo já está em outro clube: o nome vem de qualquer elenco.
    const players = new Map([...clubs.flatMap(t => t.players ?? []), ...(teams[i]?.players ?? [])].map(p => [p.id, p.name]));
    const rows = (side.stats ?? []).filter(s => s.minutes > 0);
    if (!rows.some(s => Number.isFinite(s.matchRating))) return '';
    return `<h3>${h(teams[i]?.name)}</h3><div class="table-scroll"><table><thead><tr><th>Atleta</th><th>Minutos</th><th>Nota (0–10)</th></tr></thead><tbody>${rows.map(s => `<tr><th scope="row">${h(players.get(s.id) ?? s.id)}</th><td>${n(s.minutes)}′</td><td>${formatRating(s.matchRating)}</td></tr>`).join('')}</tbody></table></div>`;
  }).join('');
  return panel('Súmula individual','Notas de atuação',panels ? panels + `<p class="fine">${h(ratingExplanation)}</p>` : '<p>Esta súmula não tem notas de atuação registradas.</p>');
}
export function matchView(c,live,fast) {
  const m=live?c.live:c.lastMatch;
  if (!m) return heading('Central de jogos',live?'Sem partida em andamento.':'Súmula indisponível.')+empty('A bola ainda não rolou','Inicie uma partida na tela Início para acompanhar o placar.')+link('inicio','Ir para o início');
  const teams=[m.home,m.away].map(id=>club(c,id));
  const side=(i,label)=>`<div class="score-side">${badge(teams[i],true)}<b>${h(teams[i]?.name)}</b><small>${label}</small></div>`;
  return heading(`Central de jogos / Rodada ${pad(m.round)}`,live?'Dia de jogo.':'Apito final.',live?'Transmissão da rodada · 90 minutos de jogo em cerca de 60 segundos.':'Súmula da sua partida no Brasileirão.')+
    `<section class="scorecard"><header><span class="edition">${icon('signal')} SINAL DE CAMPO</span><span data-clock class="live-clock">${clock(m)}</span></header><div class="score-line">${side(0,'Mandante')}<strong data-score aria-label="Placar">${scoreboard(m)}</strong>${side(1,'Visitante')}</div><progress data-time max="90" value="${n(m.minute)}" aria-label="Minutos disputados"></progress><div class="score-bottom"><span>00′</span><b>SÉRIE A / ${n(m.season)}</b><span>90′</span></div></section>`+
    (live ? '' : goalSummary(m,new Map(teams.filter(Boolean).map(t => [t.id,t]))))+
    (live ? `<div class="actions match-controls">${button(m.paused?'resume':'pause',m.paused?`${icon('play')} ${m.halftime?'Iniciar 2º tempo':'Retomar'}`:`${icon('pause')} Pausar jogo`,'btn primary',m.paused&&forcedSubs(c).length?'disabled':'')}${m.paused?button('bench',`${icon('pitch')} Banco de reservas`):''}${button('speed',`${icon('fast')} ${fast?'Voltar a 1×':'Acelerar a 4×'}`,'btn',`aria-pressed="${fast}"`)}${button('sound',`${soundOn()?'Som ligado':'Som desligado'}`,'btn',`aria-pressed="${soundOn()}"`)}</div>` : `<div class="callout">${icon('trophy')}<div><span class="kicker">Nome do jogo</span><h2>${h(m.mvp||'Sem destaque registrado')}</h2></div>${link(c.round===39?'temporada':'inicio',(c.round===39?'Balanço da temporada':'Próxima rodada')+' '+icon('arrow'),'btn primary')}</div>`)+
    (live?liveRatings(m,teams):roundImpact(c,m)+appearanceRatings(m,teams,c.clubs))+
    `<div class="overview match-grid">${panel('Números do jogo','Frente a frente',`<div data-stats>${stats(m)}</div>`,`<span class="fine">${h(teams[0]?.short)} / ${h(teams[1]?.short)}</span>`)}${panel('Minuto a minuto','Linha do tempo',`<div data-feed>${events(m)}</div>`)}</div>`;
}
export function pauseSheet(c) {
  const m=c.live, t=club(c,c.clubId), side=m.sides?.find(s=>s.id===t.id);
  const missing=t.players.filter(p=>t.lineup.includes(p.id)&&!activePlayer(p,side));
  const alert=missing.length?`<p class="lineup-warning">Fora de campo: ${missing.map(p=>`${h(p.name)} (${side.sentOff.includes(p.id)?'expulso':p.injury?'lesionado':'suspenso'})`).join(' · ')}.</p>`:'';
  const forced=forcedSubs(c);
  const must=forced.length?`<p class="lineup-warning" role="alert"><b>Troca obrigatória:</b> ${forced.map(p=>h(p.name)).join(', ')} ${forced.length>1?'estão lesionados e precisam':'está lesionado e precisa'} sair. Toque no jogador em Elenco e escolha um reserva para retomar a partida.</p>`:'';
  const resume = button('resume', `${icon('play')} ${m.halftime?'Iniciar 2º tempo':'Retomar partida'}`, m.halftime&&!forced.length?'btn':'btn primary', forced.length?'disabled':'');
  const lineup = link('elenco', `${icon('pitch')} ${m.halftime&&!forced.length?'Fazer substituições':'Escalação e tática'}`, m.halftime&&!forced.length?'btn primary':'btn');
  return `<span class="kicker">Banco de reservas / ${n(m.minute)}′</span><h2 id="sheet-title">${m.halftime?'Intervalo':'Jogo pausado.'}</h2><p>${m.halftime?'Você pode fazer substituições e ajustar a tática antes de iniciar o segundo tempo.':'O relógio só volta a correr quando você retomar a partida.'}</p><div class="mini-score">${h(club(c,m.home)?.short)} <b>${n(m.score[0])} : ${n(m.score[1])}</b> ${h(club(c,m.away)?.short)}</div><dl class="metrics">${stat('Esquema',h(t.formation))}${stat('Trocas usadas',`${n(side?.subs||0)} / 5`)}</dl>${alert}${must}<div class="sheet-actions">${m.halftime||forced.length?lineup+resume:resume+lineup}${link('inicio','Sair para o início','text-link')}</div>`;
}
export function installView(canPrompt,installed) {
  return heading('Guia de bolso','Instalar AppFoot.','Leve sua prancheta para a tela inicial.')+
    (installed?`<div class="callout">${icon('check')}<b>O AppFoot está aberto como aplicativo.</b></div>`:canPrompt?`<div class="actions">${button('install',icon('instalar')+' Instalar neste dispositivo','btn primary')}</div>`:'')+
    `<div class="overview">${panel('iOS / iPadOS','No iPhone ou iPad',`<ol class="steps"><li>Abra esta página no <b>Safari</b>.</li><li>Toque em <b>Compartilhar</b> (quadrado com seta para cima). Se necessário, abra o menu de mais opções.</li><li>Escolha <b>Adicionar à Tela de Início</b>. Se aparecer, ative <b>Abrir como App</b> e confirme em <b>Adicionar</b>.</li></ol>`)}${panel('Android / Computador','Em outros dispositivos',`<ol class="steps"><li>Abra o AppFoot em um navegador compatível, como Chrome ou Edge.</li><li>No menu do navegador ou na barra de endereço, procure <b>Instalar aplicativo</b> ou <b>Adicionar à tela inicial</b>.</li><li>Confirme e abra pelo novo ícone. A opção depende do navegador e da configuração desta instalação.</li></ol>`)}</div>`+panel('Disponibilidade','Jogar sem conexão','<p><appfoot-offline></appfoot-offline></p>')+panel('Armazenamento','Cuide da sua carreira','<p>Continue pelo mesmo navegador ou aplicativo em que começou. Limpar os dados do site ou usar navegação privada pode apagar seu progresso.</p>');
}
