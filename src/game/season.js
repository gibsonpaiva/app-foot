import { currentCoachResults } from './duels.js';
import { academy, clamp, prepareXI, random, resetStats } from './squad.js';
import { schedule } from './league.js';
import { lineupPower, production } from './match.js';
import { captureLegacyRound, leagueSnapshot, playerTotals, prepareCloudState } from './record.js';
import { openWindow, paySeason } from './market.js';
export { bestPlayers, playerTotals } from './record.js';

function closePlayerSeason(p, year, overall) {
  p.careerTotals = playerTotals(p);
  // Cinco linhas anuais por atleta; os totais continuam mesmo quando uma linha sai.
  const history = p.seasons ??= [];
  history.push([year, overall, p.appearances, p.minutes, p.goals, p.averageMatchRating ?? null, p.ratedGames ?? 0]);
  if (history.length > 5) history.shift();
}
// Registra a edição encerrada antes da troca de divisão e do zeramento dos atletas.
export function archive(c) {
  const { tables, topScorers, bestPlayers } = leagueSnapshot(c);
  paySeason(c, tables);
  c.history.push({ season: c.season, clubId: c.clubId, coachResults: currentCoachResults(c), tables, topScorers, bestPlayers,
    champions: { A: tables.A[0].id, B: tables.B[0].id }, promoted: tables.B.slice(0, 4).map(r => r.id),
    relegated: tables.A.slice(-4).map(r => r.id), retired: [], graduates: [] });
}
function develop(c, p) {
  const usage = Math.min(1, p.minutes / 2400);
  // Produção por 90 minutos; denominador mínimo atenua amostras curtas.
  const performance = clamp(production(p) * 90 / (3 * Math.max(900, p.minutes)), -1, 1);
  const offset = p.position === 'GK' ? 2 : 0;
  if (p.age <= 27 + offset && p.overall < p.potential) {
    const step = Math.floor(random(c) * 1.8 + usage * 1.7 + (p.age <= 22 ? .8 : 0) + performance);
    p.overall = Math.min(p.potential, p.overall + Math.max(0, step));
  } else if (p.age >= 30 + offset) {
    const drop = Math.floor(random(c) * 1.4 + (p.age - 30 - offset) * .32 + (1 - usage) * .5 - performance);
    p.overall = Math.max(1, p.overall - Math.max(0, drop));
  }
  p.age++;
  const threshold = 34 + offset;
  return p.age >= threshold && (p.age >= threshold + 7 || random(c) < .12 + (p.age - threshold) * .105);
}
export function nextSeason(c) {
  if (c.round !== 39 || c.live) throw new Error('Termine as 38 rodadas antes de iniciar outra temporada.');
  const log = c.history[c.history.length - 1];
  if (!log || log.season !== c.season) throw new Error('A edição encerrada não consta no histórico.');
  // Uma edição encerrada na versão anterior ainda tem o calendário completo neste ponto.
  log.coachResults ??= currentCoachResults(c);
  captureLegacyRound(c); // última chance de ler os elencos completos da edição antiga
  c.needsClub = log.relegated.includes(c.clubId);
  // Sem calendário histórico: só a cauda necessária para completar a forma na virada.
  // Após uma queda ainda não sabemos qual clube da próxima Série A será escolhido.
  const candidates=new Set(c.needsClub ? [...log.tables.A.slice(0,16).map(r=>r.id), ...log.promoted] : [c.clubId]);
  c.formTail=c.fixtures.A.slice(-5).map((round,i)=>round.concat(c.fixtures.B[c.fixtures.B.length-5+i])
    .filter(f=>candidates.has(f.home)||candidates.has(f.away)));
  c.season++;
  for (const team of c.clubs) {
    if (log.relegated.includes(team.id)) team.division = 'B';
    else if (log.promoted.includes(team.id)) team.division = 'A';
    // Uma vaga por aposentadoria, no mesmo setor. Repõe sem inflar o elenco.
    const roster = [...team.players];
    roster.forEach((p, i) => {
      const previousOverall = p.overall;
      if (develop(c, p)) {
        log.retired.push({ id: p.id, name: p.name, clubId: team.id, position: p.position, age: p.age });
        const youth = academy(c, team, p.position);
        team.players[i] = youth;
        log.graduates.push({ id: youth.id, name: youth.name, clubId: team.id, position: youth.position });
      } else {
        closePlayerSeason(p, log.season, previousOverall);
        resetStats(p);
        p.fitness = 100;
        p.injury = 0;
        // Suspensão já imposta na última rodada vale na abertura; cartões acumulados zeram.
      }
    });
    Object.assign(team, { morale: 50, form: 0, wins: 0, reds: 0, yellows: 0 });
    prepareXI(c, team, team.id === c.clubId);
  }
  c.fixtures = schedule(c);
  c.round = 1;
  c.live = null;
  c.lastMatch = null;
  return openWindow(prepareCloudState(c), 'pre'); // com needsClub, abre depois de chooseClub
}
export function chooseClub(c, id) {
  if (!c.needsClub || c.live) throw new Error('Não há troca de clube pendente.');
  const team = c.clubs.find(t => t.id === id);
  if (!team || team.division !== 'A') throw new Error('Escolha um clube da Série A desta temporada.');
  if (c.formTail) c.formTail=c.formTail.map(round=>round.filter(f=>f.home===id || f.away===id));
  c.clubId = id;
  c.needsClub = false;
  prepareXI(c, team, false);
  team.teamStrength = lineupPower(team);
  return c.round === 1 ? openWindow(c, 'pre') : c;
}
