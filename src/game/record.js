import { copy } from './squad.js';
import { standings } from './league.js';
import { lineupPower, production } from './match.js';
import { averageRating } from './ratings.js';

const counters = ['appearances', 'minutes', 'goals', 'shots', 'saves', 'yellows', 'reds'];
const divisions = ['A', 'B'];
const byDivision = (fn, list = divisions) => Object.fromEntries(list.map(div => [div, fn(div)]));

// Única mutação: campos derivados. Sem preparar XI, recuperar atletas ou consumir RNG.
export function prepareCloudState(c) {
  for (const t of c.clubs) t.teamStrength = lineupPower(t, c.live?.sides?.find(side => side.id === t.id));
  return c;
}

export function playerTotals(p) {
  // No checkpoint, careerTotals só contém as edições ENCERRADAS. O retorno inclui a atual.
  const prev = p.careerTotals ?? {};
  const total = Object.fromEntries(counters.map(k => [k, (prev[k] ?? 0) + p[k]]));
  total.ratingSumTenths = (prev.ratingSumTenths ?? 0) + (p.ratingSumTenths ?? 0);
  total.ratedGames = (prev.ratedGames ?? 0) + (p.ratedGames ?? 0);
  total.averageMatchRating = averageRating(total.ratingSumTenths, total.ratedGames);
  return total;
}
export function bestPlayers(c, div) {
  return c.clubs.filter(t => t.division === div).flatMap(t => t.players.filter(p => p.minutes > 0)
    .map(p => ({ id: p.id, name: p.name, clubId: t.id, minutes: p.minutes,
      merit: Math.round((production(p) + p.minutes / 150) * 10) / 10 })))
    .sort((a, b) => b.merit - a.merit || a.minutes - b.minutes).slice(0, 5);
}
export function leagueSnapshot(c, rankedDivisions = divisions) {
  return { tables: byDivision(div => standings(c, div)),
    topScorers: byDivision(div => c.clubs.filter(t => t.division === div)
      .flatMap(t => t.players.filter(p => p.goals > 0).map(p => ({ id: p.id, name: p.name, clubId: t.id, goals: p.goals, minutes: p.minutes })))
      .sort((a, b) => b.goals - a.goals || a.minutes - b.minutes).slice(0, 10), rankedDivisions),
    bestPlayers: byDivision(div => bestPlayers(c, div), rankedDivisions) };
}
function playerRow(p) {
  // Lista positiva: fotos, proveniência, textos de scouting e edições anteriores não se repetem por rodada.
  const { id, name, position, age, overall, potential, fitness, injury, suspension, yellowCycle, shutoutMinutes } = p;
  return { id, name, position, age, overall, potential, rating: p.rating ?? null,
    fitness, injury, suspension, yellowCycle, shutoutMinutes,
    ...Object.fromEntries(counters.map(k => [k, p[k]])), matchRating: p.matchRating ?? null,
    averageMatchRating: p.averageMatchRating ?? null, ratedGames: p.ratedGames ?? 0,
    ratingSumTenths: p.ratingSumTenths ?? 0, careerTotals: playerTotals(p) };
}
function clubRow(t) {
  const { id, name, division, formation, lineup, tactics, morale, form, wins, reds, yellows, teamStrength } = t;
  return { id, name, division, formation, lineup, tactics, morale, form, wins, reds, yellows, teamStrength,
    players: t.players.map(playerRow) };
}
// Normalmente zero ou uma rodada entre saves. Se o chamador adiar o consumo, não perder a anterior.
// Nenhuma súmula de IA, elenco anual ou fila é enumerável/serializada na carreira.
const pending = new WeakMap();
function enqueue(c, season, round, data) {
  const queue = pending.get(c) ?? [];
  queue.push({ season, round, data: copy(data) }); // desacopla inclusive da escalação editável e de history
  pending.set(c, queue);
}
function snapshot(c, matches, final) {
  prepareCloudState(c);
  const summary = final ?? leagueSnapshot(c);
  return { version: 1, clubId: c.clubId, seasonFinal: !!final, matches, clubs: c.clubs.map(clubRow),
    tables: summary.tables, topScorers: summary.topScorers, bestPlayers: summary.bestPlayers,
    ...(final && { champions: final.champions, promoted: final.promoted, relegated: final.relegated }) };
}
export function closeRoundRecord(c, matches) {
  const { season, round } = c.lastMatch;
  const final = round === 38 ? c.history[c.history.length - 1] : null;
  enqueue(c, season, round, snapshot(c, matches, final));
  c.lastMatch.roundRecordVersion = 1; // após recarregar, não reemitir uma versão parcial do arquivo imutável
}

// Um save v1 antigo guardava só a súmula do técnico. Os demais confrontos têm no máximo placar.
// Não usar o plantel ao vivo para inventar o estado de ontem, nem gerar notas a partir de acumulados.
export function captureLegacyRound(c) {
  const m = c.lastMatch;
  if (!m || m.roundRecordVersion || m.season !== c.season || !Number.isInteger(m.round) ||
      m.round < 1 || m.round > 38 || m.round !== c.round - 1) return;
  const matches = [];
  for (const division of divisions) for (const f of c.fixtures[division][m.round - 1]) {
    if (f.home === m.home && f.away === m.away) matches.push({ ...m, division });
    else if (f.score) matches.push({ division, home: f.home, away: f.away, score: f.score, scoreOnly: true });
  }
  const final = m.round === 38 ? c.history.find(log => log.season === m.season) : null;
  // Só os dois clubes da partida em curso podem ter números parciais. A tabela
  // ainda não recebeu o placar/cartões dela; artilharia e mérito individuais, sim.
  const data = c.live ? { version: 1, clubId: c.clubId, seasonFinal: false, matches,
    unavailableClubIds: [c.live.home, c.live.away],
    ...leagueSnapshot(c, divisions.filter(div => div !== c.clubs.find(t => t.id === c.live.home).division)),
    clubs: c.clubs.filter(t => t.id !== c.live.home && t.id !== c.live.away)
      .map(t => clubRow({ ...t, teamStrength: lineupPower(t) })) } : snapshot(c, matches, final);
  data.legacy = true;
  data.snapshotTiming = c.live ? 'partialLegacyCheckpoint' : 'legacyCheckpoint';
  enqueue(c, m.season, m.round, data);
  m.roundRecordVersion = 1;
}

// Consumir no MESMO objeto c, antes de serializá-lo; entregar o lote ao journal junto ao checkpoint.
// Em falha de gravação local o chamador deve reter/repetir esse mesmo lote, não chamar take para recriá-lo.
export function importRoundRecords(c) {
  const records = takeRoundRecords(c);
  const recorded = new Set(records.map(r => `${r.season}:${r.round}`));
  // O legado guardava os placares das rodadas anteriores até a próxima virada.
  // Arquive o que ainda existe, sem simular de novo nem atribuir o elenco de hoje ao passado.
  for (let round = 1; round < c.round; round++) {
    if (recorded.has(`${c.season}:${round}`)) continue;
    const matches = divisions.flatMap(division => (c.fixtures[division][round-1] ?? [])
      .filter(f => Array.isArray(f.score)).map(f => ({ ...f, division, scoreOnly:true })));
    if (matches.length) records.push({season:c.season,round,data:{version:1,clubId:c.clubId,legacy:true,matches,clubs:[]}});
  }
  return records.sort((a,b) => a.season-b.season || a.round-b.round);
}
export function takeRoundRecords(c) {
  captureLegacyRound(c);
  const records = pending.get(c) ?? [];
  pending.delete(c);
  return records;
}
