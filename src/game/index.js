// API pública ESM. O único estado necessário para continuar é a própria carreira JSON.
import { activePlayer, arrange, available, copy, initializePlayer, positions, prepareXI, slots } from './squad.js';
import { formationPlan, requireReadyXI, restoreOpeningRoles } from './formation.js';
import { nextFixture, schedule, standings } from './league.js';
import { context, finishMatch, kickoff, lineupPower, playMinute, substitute } from './match.js';
import { archive } from './season.js';
import { captureLegacyRound, closeRoundRecord, prepareCloudState } from './record.js';
import { closeWindow, ensureMarket, MARKET, openWindow, payRound } from './market.js';
export { prepareCloudState, takeRoundRecords } from './record.js';
export { nextFixture, standings } from './league.js';
export { nextSeason, chooseClub } from './season.js';

const validId = id => (typeof id === 'string' && id.length > 0) || Number.isSafeInteger(id);
function validate(snapshot, clubId) {
  if (!snapshot || !Number.isInteger(snapshot.season) || !Array.isArray(snapshot.clubs) ||
      ![snapshot.homeGoals, snapshot.awayGoals].every(n => Number.isFinite(n) && n >= 0)) {
    throw new Error('Snapshot inválido: confira a temporada, os clubes e as médias de gols.');
  }
  const clubs = new Set(), players = new Set();
  for (const team of snapshot.clubs) {
    if (!team || !validId(team.id) || clubs.has(team.id) || !['A', 'B'].includes(team.division) || !Array.isArray(team.players)) {
      throw new Error('Clube inválido ou repetido no snapshot.');
    }
    clubs.add(team.id);
    for (const p of team.players) {
      if (!p || !validId(p.id) || players.has(p.id) || !positions.includes(p.position) ||
          ![p.overall, p.potential, p.age].every(Number.isFinite)) throw new Error('Jogador inválido ou repetido no snapshot.');
      players.add(p.id);
    }
  }
  if (!snapshot.clubs.some(t => t.id === clubId && t.division === 'A')) throw new Error('Escolha um clube da Série A.');
  for (const div of ['A', 'B']) if (snapshot.clubs.filter(t => t.division === div).length !== 20) {
    throw new Error(`A Série ${div} precisa de 20 clubes.`);
  }
}
export function createCareer(snapshot, clubId) {
  validate(snapshot, clubId);
  // O catálogo original continua identificado por edição/revisão + IDs. O checkpoint
  // leva os campos de jogo e apresentação offline, não dossiês de importação por atleta.
  const { season, origin, importedAt, label, source, homeGoals, awayGoals } = snapshot;
  const clubs = snapshot.clubs.map(({ id, name, short, division, crest, color, players }) => ({
    id, name, short, division, crest, color, players: players.map(p => {
      const { id, name, age, position, rating, overall, potential, confidence, source, traits, photo } = p;
      return { id, name, age, position, rating, overall, potential, confidence, source, traits, photo };
    })
  }));
  const c = { ...copy({ season, origin, importedAt, label, source, homeGoals, awayGoals, clubs }),
    catalogSeason: season, version: 1, round: 1, clubId, live: null, lastMatch: null,
    history: [], needsClub: false, seed: Math.floor(Math.random() * 0x100000000), youthSerial: 0 };
  for (const team of c.clubs) {
    Object.assign(team, { lineup: [], formation: '4-4-2', tactics: { stance: 0, marking: 0, tempo: 0 },
      morale: 50, form: 0, wins: 0, reds: 0, yellows: 0 });
    team.players.forEach(initializePlayer);
    prepareXI(c, team, false);
  }
  c.fixtures = schedule(c);
  return prepareCloudState(ensureMarket(c));
}
function managed(c) {
  if (c.needsClub) throw new Error('Escolha seu novo clube da Série A.');
  return c.clubs.find(t => t.id === c.clubId);
}
function editable(c) {
  const team = managed(c);
  if (c.round === 39) throw new Error('A temporada terminou.');
  if (c.live && !c.live.paused) throw new Error('Pause a partida para fazer alterações.');
  return team;
}
function teamsFor(c, match) {
  return [match.home, match.away].map(id => c.clubs.find(t => t.id === id));
}
function refreshEditedTeam(c, team) {
  team.teamStrength = lineupPower(team, c.live?.sides.find(s => s.id === team.id));
  return c;
}
function commitXI(c, team, formation, lineup) {
  const teamStrength = lineupPower({ ...team, formation, lineup });
  Object.assign(team, { formation, lineup, teamStrength });
  return c;
}
export function autoLineup(c, formation) { return naturalLineup(c, formation, 'strength', 'A escalação automática'); }
export function restedLineup(c, formation) { return naturalLineup(c, formation, 'rested', 'A escalação por preparo'); }
function naturalLineup(c, formation, by, label) {
  const team = editable(c);
  if (c.live) throw new Error(`${label} só está disponível antes da partida.`);
  formation ??= team.formation;
  const roles = slots(formation), lineup = arrange(team.players.filter(available), formation, [], true, by);
  const labels = { GK: 'goleiro', DF: 'defensor', MF: 'meio-campista', FW: 'atacante' };
  const missing = roles.filter((_, i) => lineup[i] === null).map(r => labels[r]);
  if (missing.length) throw new Error(`Sem especialista apto para cada vaga (${missing.join(', ')}). Escolha outro esquema ou faça a escalação manual. Nada foi alterado.`);
  return commitXI(c, team, formation, lineup);
}
export function previewFormation(c, formation) {
  const team = editable(c);
  if (c.live) throw new Error('Esta escolha é apenas para o pré-jogo.');
  return { ...formationPlan(team, formation), from: team.formation, before: [...team.lineup] };
}
export function confirmFormation(c, draft, choices) {
  const team = editable(c);
  if (c.live || team.formation !== draft.from || team.lineup.length !== draft.before.length || team.lineup.some((id, i) => id !== draft.before[i])) {
    throw new Error('A escalação mudou. Feche o painel e escolha a formação novamente.');
  }
  if (choices === 'rested') return restedLineup(c, draft.formation);
  return choices === 'auto' ? autoLineup(c, draft.formation) : setFormation(c, draft.formation, choices);
}
export function setFormation(c, formation, choices = []) {
  const team = editable(c);
  slots(formation); // Rejeita a formação antes de alterar qualquer estado.
  if (team.formation === formation) return c;
  if (c.live) {
    team.formation = formation;
    const xi = team.lineup.map(id => team.players.find(p => p.id === id));
    team.lineup = arrange(xi, formation);
    const side = c.live.sides.find(s => s.id === team.id);
    side.formation = formation;
    side.lineup = [...team.lineup];
    return refreshEditedTeam(c, team);
  }
  const plan = formationPlan(team, formation, choices);
  if (plan.unavailable.length) requireReadyXI(team);
  if (!plan.lineup) throw new Error('Escolha nominalmente um titular para cada vaga antes de confirmar.');
  return commitXI(c, team, formation, plan.lineup);
}
export function swapPlayer(c, outId, inId) {
  const team = editable(c);
  const out = team.lineup.indexOf(outId), incoming = team.players.find(p => p.id === inId);
  if (out === -1 || !incoming || inId === outId) throw new Error('Escolha um titular e outro atleta do clube.');
  if (!available(incoming)) throw new Error('O atleta está lesionado ou suspenso.');
  const other = team.lineup.indexOf(inId);
  const side = c.live?.sides.find(s => s.id === team.id);
  if (other !== -1) {
    if (side && (side.sentOff.includes(inId) || side.sentOff.includes(outId) || !available(team.players.find(p => p.id === outId)))) {
      throw new Error('A troca de posições exige dois atletas em campo.');
    }
    [team.lineup[out], team.lineup[other]] = [inId, outId];
    if (side) side.lineup = [...team.lineup];
  } else if (side) {
    const i = c.live.home === team.id ? 0 : 1;
    substitute(c.live, context(c.live, teamsFor(c, c.live))[i], outId, inId);
  } else team.lineup[out] = inId;
  return refreshEditedTeam(c, team);
}
export function setTactic(c, key, value) {
  const team = editable(c);
  if (!['stance', 'marking', 'tempo'].includes(key) || ![-1, 0, 1].includes(value)) {
    throw new Error('Informe uma tática válida e um inteiro entre -1 e 1.');
  }
  team.tactics[key] = value;
  return refreshEditedTeam(c, team);
}
// Esquemas salvos: só formação e tática, com nome. Nunca guardam quem joga. Ficam em c.presets, junto da carreira.
const PRESET_LIMIT = 20, PRESET_NAME = 30;
const sameName = (a, b) => a.toLocaleLowerCase('pt-BR') === b.toLocaleLowerCase('pt-BR');
export function savePreset(c, name) {
  const team = managed(c);
  const label = typeof name === 'string' ? name.trim() : '';
  if (!label || [...label].length > PRESET_NAME || /[\x00-\x1f\x7f]/.test(label)) {
    throw new Error(`Dê um nome de 1 a ${PRESET_NAME} caracteres ao esquema.`);
  }
  const { stance, marking, tempo } = team.tactics;
  const data = { name: label, formation: team.formation, tactics: { stance, marking, tempo } };
  const list = c.presets ??= [];
  const same = list.find(p => sameName(p.name, label));
  if (same) { Object.assign(same, data); return { name: label, updated: true }; }
  if (list.length >= PRESET_LIMIT) throw new Error(`Limite de ${PRESET_LIMIT} esquemas. Apague um para salvar outro.`);
  c.presetSerial = (c.presetSerial ?? 0) + 1; // contador próprio: não consome o gerador da partida
  list.push({ id: `e${c.presetSerial}`, ...data });
  return { name: label, updated: false };
}
export function deletePreset(c, id) {
  const i = (c.presets ?? []).findIndex(p => p.id === id);
  if (i < 0) throw new Error('Esquema não encontrado.');
  return c.presets.splice(i, 1)[0].name;
}
// Aplica só a tática. A formação passa pelo mesmo fluxo da tela (confirmFormation/setFormation), que preserva os titulares.
export function applyPresetTactics(c, id) {
  const team = editable(c);
  const preset = (c.presets ?? []).find(p => p.id === id);
  if (!preset) throw new Error('Esquema não encontrado.');
  slots(preset.formation);
  for (const key of ['stance', 'marking', 'tempo']) {
    if (![-1, 0, 1].includes(preset.tactics?.[key])) throw new Error('Esquema salvo com tática inválida.');
  }
  Object.assign(team.tactics, preset.tactics);
  refreshEditedTeam(c, team);
  return preset;
}
export function startMatch(c) {
  const team = managed(c);
  if (c.live) throw new Error('Já há uma partida em andamento.');
  const fixture = nextFixture(c);
  if (!fixture || fixture.score) throw new Error('Não há partida disponível nesta rodada.');
  requireReadyXI(team); // Antes de registrar a rodada ou preparar o adversário.
  captureLegacyRound(c); // lê os elencos da rodada anterior antes de o mercado fechar
  closeWindow(c);
  c.live = kickoff(c, teamsFor(c, fixture));
  return c.live;
}
// Titulares lesionados do técnico que ainda podem ser trocados (há troca sobrando e reserva apto).
// Enquanto houver algum, a partida não corre. Sem troca ou reserva possível, o jogo segue com um a menos.
export function forcedSubs(c) {
  const m = c.live;
  if (!m) return [];
  const team = managed(c), side = m.sides.find(s => s.id === team.id);
  if (!side || side.subs >= 5) return [];
  const bench = team.players.some(p => !side.lineup.includes(p.id) && activePlayer(p, side) && !side.used.includes(p.id));
  if (!bench) return [];
  return side.lineup.map(id => team.players.find(p => p.id === id)).filter(p => p?.injury && !side.sentOff.includes(p.id));
}
export function tickMatch(c) {
  const m = c.live;
  if (!m) throw new Error('Inicie uma partida antes de avançar o relógio.');
  if (m.paused) return m;
  if (forcedSubs(c).length) { m.paused = true; return m; } // save antigo ou retomada sem a troca obrigatória
  const ctx = context(m, teamsFor(c, m));
  playMinute(c, m, ctx);
  if (m.minute === 45) {
    m.paused = true;
    m.halftime = true;
    m.events.push({ minute: 45, type: 'halftime', text: 'Fim do primeiro tempo.', team: null, player: null });
  }
  if (m.minute < 90) {
    for (const { team, side } of ctx) team.teamStrength = lineupPower(team, side);
    if (!m.paused && forcedSubs(c).length) m.paused = true; // lesão do técnico: troca obrigatória
    return m;
  }
  captureLegacyRound(c); // também para uma carreira antiga retomada já em campo
  const mine = nextFixture(c);
  const division = managed(c).division;
  const standing = () => standings(c, division).find(r => r.id === c.clubId);
  const before = standing(); // Antes de lançar o placar e os cartões no desempate.
  m.division = division; // também preenche uma partida legada retomada
  finishMatch(m, ctx, mine);
  c.live = null;
  const matches = [];
  for (const div of ['A', 'B']) for (const f of c.fixtures[div][c.round - 1]) {
    if (f === mine) { matches.push(m); continue; }
    if (f.score !== null) { // placar já fechado em calendário importado, sem súmula de campo
      matches.push({ division: div, home: f.home, away: f.away, score: f.score, scoreOnly: true });
      continue;
    }
    const teams = teamsFor(c, f), ai = kickoff(c, teams), aiCtx = context(ai, teams);
    while (ai.minute < 90) playMinute(c, ai, aiCtx);
    finishMatch(ai, aiCtx, f);
    matches.push(ai);
  }
  const after = standing(); // Inclui os outros nove resultados da divisão.
  m.impact = { beforeRank: before.played ? before.rank : null, afterRank: after.rank,
    beforePoints: before.pts, afterPoints: after.pts };
  c.lastMatch = copy(m);
  c.round++;
  payRound(c, matches);
  if (c.round === 39) archive(c);
  else for (const team of c.clubs) {
    const human = team.id === c.clubId;
    if (human) restoreOpeningRoles(team, m.sides.find(s => s.id === team.id));
    prepareXI(c, team, human, human);
  }
  closeRoundRecord(c, matches);
  if (c.round === MARKET.midRound) openWindow(c, 'mid');
  return c.lastMatch;
}
