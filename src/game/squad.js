export const positions = ['GK', 'DF', 'MF', 'FW'];
const formations = new Map([
  ['4-4-2', [1, 4, 4, 2]], ['4-3-3', [1, 4, 3, 3]], ['3-5-2', [1, 3, 5, 2]],
]);
export const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
export const copy = value => JSON.parse(JSON.stringify(value));
export const available = p => !p.injury && !p.suspension;
export const activePlayer = (p, side) => available(p) && !side?.sentOff.includes(p.id);
export function slots(formation) {
  const counts = formations.get(formation);
  if (!counts) throw new Error('Formação desconhecida.');
  return counts.flatMap((count, i) => Array(count).fill(positions[i]));
}

// O único gerador usado pelo motor. O estado uint32 faz parte do save.
export function random(c) {
  c.seed = (Math.imul(c.seed, 1664525) + 1013904223) >>> 0;
  return c.seed / 4294967296;
}
export function integer(c, lo, hi) {
  return lo + Math.floor(random(c) * (hi - lo + 1));
}
export function resetStats(p) {
  Object.assign(p, { assists: 0, goals: 0, minutes: 0, appearances: 0, shots: 0, saves: 0,
    yellows: 0, reds: 0, yellowCycle: 0, shutoutMinutes: 0,
    matchRating: null, averageMatchRating: null, ratedGames: 0, ratingSumTenths: 0 });
  delete p.ownGoals; // só existe em quem marcou contra
  delete p.recentRatings;
}
export function initializePlayer(p) {
  resetStats(p);
  Object.assign(p, { fitness: 100, injury: 0, suspension: 0 });
  return p;
}

// Confidence é a confiança na estimativa da fonte, não o moral esportivo.
// Encaixe: linha = posição natural, coluna = vaga (GK, DF, MF, FW). Jogador de linha no gol e goleiro na
// linha rendem pouco (~15 a 25%), para o improviso extremo ser um risco real no chute e na defesa.
const fit = [[1, .25, .21, .18], [.17, 1, .84, .60], [.15, .84, 1, .85], [.15, .55, .85, 1]];
export const roleFit = (position, role) => fit[positions.indexOf(position)][positions.indexOf(role)];
// Curva do preparo (0 a 100): suave e crescente. 100→1,00; 80→0,96; 60→0,85; 40→0,70; 37→0,67; 0→0,35.
export function fitnessFactor(fitness) {
  const x = 1 - clamp(Number.isFinite(fitness) ? fitness : 100, 0, 100) / 100;
  return 1 - (1.108 * x * x - .458 * x * x * x);
}
// Única força efetiva do motor: overall × encaixe na vaga × preparo.
export function strength(p, role) {
  return p.overall * roleFit(p.position, role) * fitnessFactor(p.fitness);
}
// Primeiro preenche todos os setores com especialistas; só depois improvisa.
// Limite do modo 'rested': só concorre quem tem overall até 15 pontos abaixo do melhor da posição.
export const RESTED_FLOOR = 15;
function restedBetter(a, b) {
  const fa = a.fitness ?? 100, fb = b.fitness ?? 100;
  return fa !== fb ? fa > fb : a.overall !== b.overall ? a.overall > b.overall : String(a.name).localeCompare(String(b.name), 'pt-BR') < 0;
}
// by = 'strength' (padrão) escolhe pela força; by = 'rested' escolhe os mais descansados dentro do piso de overall.
export function arrange(pool, formation, fixed = [], naturalOnly = false, by = 'strength') {
  const roles = slots(formation);
  const ids = roles.map((_, i) => fixed[i] ?? null);
  const remaining = pool.filter(p => !ids.includes(p.id));
  for (const specialists of naturalOnly ? [true] : [true, false]) {
    for (let i = 0; i < roles.length; i++) {
      if (ids[i] !== null) continue;
      let best = -1;
      const rested = by === 'rested' && specialists;
      const top = rested ? Math.max(-Infinity, ...remaining.filter(p => p.position === roles[i]).map(p => p.overall)) : 0;
      for (let j = 0; j < remaining.length; j++) {
        const p = remaining[j];
        if (specialists && p.position !== roles[i]) continue;
        if (rested && p.overall < top - RESTED_FLOOR) continue;
        if (best === -1 || (rested ? restedBetter(p, remaining[best]) : strength(p, roles[i]) > strength(remaining[best], roles[i]))) best = j;
      }
      if (best !== -1) ids[i] = remaining.splice(best, 1)[0].id;
    }
  }
  return ids;
}

const firstNames = ['Caio', 'Rafael', 'Bruno', 'Lucas', 'Davi', 'André', 'Heitor', 'Vítor', 'Igor', 'Renan', 'João', 'Thiago'];
const surnames = ['Matos', 'Siqueira', 'Ramos', 'Barros', 'Lopes', 'Santos', 'Duarte', 'Ferraz', 'Costa', 'Moura', 'Viana', 'Silveira', 'Gomes', 'Garcia'];
export function academy(c, club, position) {
  const mean = club.players.reduce((n, p) => n + p.overall, 0) / Math.max(1, club.players.length);
  const overall = clamp(Math.round(mean) - integer(c, 5, 13), 20, 85);
  let id;
  do { id = `base:${++c.youthSerial}`; } while (c.clubs.some(t => t.players.some(p => p.id === id)));
  return initializePlayer({ id, name: `${firstNames[integer(c, 0, firstNames.length - 1)]} ${surnames[integer(c, 0, surnames.length - 1)]}`,
    position, age: integer(c, 17, 20), overall, potential: Math.min(99, overall + integer(c, 6, 18)),
    confidence: 1, source: 'Simulado · AppFoot', traits: [] });
}
export function prepareXI(c, club, preserve, naturalReplacements = false) {
  const pool = club.players.filter(available);
  const roles = slots(club.formation);
  while (pool.length < 11) {
    const role = roles.find(r => pool.filter(p => p.position === r).length < roles.filter(s => s === r).length);
    const youth = academy(c, club, role);
    club.players.push(youth);
    pool.push(youth);
  }
  const fixed = preserve ? club.lineup.map(id => pool.some(p => p.id === id) ? id : null) : [];
  const lineup = arrange(pool, club.formation, fixed, naturalReplacements);
  // Sem reposição natural entre rodadas, mantém o nome indisponível visível para
  // a troca manual. O kickoff não deixa esse atleta entrar nem escolhe por ele.
  club.lineup = lineup.map((id, i) => id ?? club.lineup[i]);
}
