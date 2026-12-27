import { badge, h, n, panel } from './kit.js';

// Usado tanto na súmula do apito final quanto no arquivo imutável de rodadas.
export function goalSummary(match, clubs) {
  const events = match.events?.filter(e => e.type === 'goal') ?? [];
  const goals = events.length ? events : (match.goals ?? []);
  let body;
  if (!goals.length || match.scoreOnly) {
    const nil = match.score?.[0] === 0 && match.score?.[1] === 0;
    body = `<p>${nil ? 'A partida terminou sem gols.' : 'O arquivo contém o placar, mas não informa quem participou dos gols.'}</p>`;
  } else {
    body = `<ol class="goal-list">${goals.map(g => {
      const id = g.team ?? g.clubId ?? g.teamId, team = clubs.get(id);
      const playerName = pid => team?.players?.find(p => p.id === pid)?.name;
      const scorer = g.scorerName || playerName(g.player ?? g.playerId) || g.name || g.text || 'Autor não registrado';
      const passer = g.assistName || (g.assist != null && playerName(g.assist));
      const credit = passer || (g.assist === null ? 'Sem assistência' : 'Não registrada');
      const how = g.own ? 'contra' : g.penalty ? 'pênalti' : g.freeKick ? 'falta' : g.header ? 'de cabeça' : '';
      return `<li><div class="goal-meta">${badge(team ?? {id})}<span>${h(team?.short || team?.name || id || 'Clube não registrado')}</span><time>${n(g.minute)}′</time></div><div class="goal-credit"><small>Gol</small><strong>${h(scorer)}${how ? ` (${how})` : ''}</strong></div><div class="goal-credit"><small>Assistência</small><b>${h(credit)}</b></div></li>`;
    }).join('')}</ol>`;
  }
  return panel('Súmula da partida','Gols e assistências',body);
}
