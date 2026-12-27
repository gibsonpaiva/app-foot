// Modelo heurístico, sem I/O. Ratings não são dados oficiais.
export function normalizeName(str) {
  if (typeof str !== 'string') return '';
  return str.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const positions = new Map();
for (const [role, aliases] of Object.entries({
  GK: 'GK|GOL|GR|goalkeeper|goal keeper|keeper|goalie|goleiro|goleira|guarda-redes',
  DF: 'DF|DEF|ZAG|LAT|LD|LE|CB|FB|LB|RB|LWB|RWB|defender|defence|defense|defensor|defensora|defesa|zagueiro|zagueira|lateral|lateral direito|lateral esquerdo|lateral direita|lateral esquerda|centre back|center back|centre half|central defender|full back|fullback|wing back|wingback|left back|right back|left wing back|right wing back',
  MF: 'MF|MID|MEI|MC|MD|ME|VOL|MDC|MO|DM|CM|AM|CDM|CAM|LM|RM|midfielder|midfield|central midfielder|attacking midfielder|defensive midfielder|left midfielder|right midfielder|meio-campo|meio-campista|meia|médio|médio defensivo|médio ofensivo|volante|meia atacante|meia ofensivo|meia central|armador',
  FW: 'FW|FWD|ATA|AT|CA|PD|PE|CF|ST|LW|RW|attacker|striker|forward|centre forward|center forward|second striker|winger|left winger|right winger|atacante|centroavante|avançado|avançada|ponta|ponta direita|ponta esquerda|ponta de lança|segundo atacante',
})) {
  for (const alias of aliases.split('|')) positions.set(normalizeName(alias), role);
}

export function positionOf(str) {
  return positions.get(normalizeName(str)) ?? null;
}

// Aceita os números e as strings numéricas da API, mas nunca converte null/'' em 0.
function number(value) {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const gameGrade = n => clamp(Math.round(n), 1, 99); // Contrato do motor e dos saves.
export const ratingModel = 'AppFoot v2';

// Variação reproduzível por chave; não depende da ordem dos clubes nem de chamadas.
function unit(key) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

function divisionBase(division) {
  const label = normalizeName(String(division ?? ''));
  const tier = /(?:^|\bserie |\bdivisao |\bdivision )([a-d1-4])$/.exec(label)?.[1];
  return ({ a: 70, 1: 70, b: 63, 2: 63, c: 57, 3: 57, d: 51, 4: 51 })[tier] ?? 60;
}

// Por posição: grupo e campo da API, referência por 90 min, desvio que satura,
// peso. Escala negativa = menos é melhor. Contagens nunca usam partidas como minutos.
const metrics = {
  GK: [['goals', 'saves', 2.8, 2.8, 3], ['goals', 'conceded', 1.2, -1.2, 3]],
  DF: [['tackles', 'interceptions', 1.2, 1.5, 2], ['tackles', 'total', 1.8, 2, 2], ['tackles', 'blocks', 0.5, 1, 1], ['passes', 'key', 0.4, 1, 1]],
  MF: [['passes', 'key', 1, 1.5, 2], ['tackles', 'total', 1.6, 2, 2], ['goals', 'assists', 0.13, 0.3, 2]],
  FW: [['goals', 'total', 0.35, 0.5, 3], ['shots', 'on', 1, 1.5, 1], ['goals', 'assists', 0.14, 0.3, 2]],
};

// O relatório e a nota usam os mesmos campos da mesma linha de estatísticas.
export function apiInputs(stats, role) {
  const fields = [['games','minutes'], ['games','appearences'], ['games','lineups'], ['games','rating'], ...(metrics[role] ?? [])];
  return Object.fromEntries(fields.map(([group, field]) => [`${group}.${field}`,
    stats[group]?.[field] ?? (field === 'appearences' ? stats.games?.appearances : null) ?? null]));
}
const roleTraits = {
  GK: ['positioning','reflexes','penalty-saving','rushing-out'], DF: ['tackling','marking','heading','crossing'],
  MF: ['passing','playmaking','stamina','tackling'], FW: ['finishing','dribbling','heading','pace'],
};
function apiAdjustment(role, inputs, teamGames) {
  if (!inputs) return { delta: 0, evidence: 0 };
  const minutes = number(inputs['games.minutes']), apps = number(inputs['games.appearences']), starts = number(inputs['games.lineups']);
  const games = apps ?? starts;
  const sample = minutes !== null ? minutes / (minutes + 720) : games !== null ? Math.min(.55, games / (games + 14)) : .15;
  let sum = 0, weight = 0;
  const rating = number(inputs['games.rating']);
  if (rating > 0 && rating <= 10) {
    sum += 4 * clamp((rating - 6.7) / 1.2, -1, 1);
    weight += 4;
  }
  if (minutes > 0) for (const [group, field, ref, scale, w] of metrics[role] ?? []) {
    const count = number(inputs[`${group}.${field}`]);
    if (count === null) continue;
    sum += w * clamp((90 * count / minutes - ref) / scale, -1, 1);
    weight += w;
  }
  // Participação é contexto, não desempenho. Só usamos proporções com denominador conhecido.
  const shares = [];
  function share(value, total) {
    if (value !== null && total > 0 && value <= total) shares.push(value / total);
  }
  share(minutes, apps === null ? null : apps * 90);
  share(starts, apps ?? teamGames);
  share(apps, teamGames);
  const usage = shares.length ? shares.reduce((a,b) => a+b, 0) / shares.length - .5 : 0;
  const coverage = sample * Math.sqrt(weight / 10);
  return { delta: (weight ? 16 * coverage * sum / weight : 0) + 5 * sample * usage,
    evidence: Math.min(1, .88 * coverage + .12 * sample * shares.length / 3) };
}
/** rating: 1–100; overall/potential: 1–99. Confiança heurística 0–1, não probabilidade. */
export function rate({ division, position, age, seed, level, reputation, patchPlayer, traits = [], inputs, teamGames, simulated = false } = {}) {
  const role = positionOf(position), base = divisionBase(division);
  const clubLevel = number(level), rep = number(reputation);
  const clubShift = (clubLevel === null ? 0 : .5 * clamp(51 + 1.2 * clubLevel - base, -12, 12))
    + (rep === null ? 0 : clamp(rep - 2.5, -2, 2));
  const peak = ({ GK: 31, DF: 29, MF: 28, FW: 27 })[role] ?? 28;
  const years = number(age);
  const ageFit = years === null ? 0 : clamp(1.5 - .32 * Math.abs(peak - years), -2.5, 1.5);
  const markers = Math.min(7, 2.5 * (patchPlayer?.starter === true) + 3 * (patchPlayer?.star === true) + 3 * (patchPlayer?.worldClass === true));
  const traitFit = .6 * Math.min(2, [...new Set(traits)].filter(t => roleTraits[role]?.includes(t)).length);
  const raw = number(patchPlayer?.potential);
  const weakPotential = raw !== null && raw >= 1 && raw <= 10 ? (raw - 5.5) / 4.5 : 0;
  const spread = seed == null ? 0 : (2 * unit(String(seed)) - 1) * (patchPlayer ? 1.5 : 3);
  const baseline = base + clubShift + ageFit + markers + traitFit + .5 * weakPotential + spread - (simulated ? 4 : 0);
  const { delta, evidence } = apiAdjustment(role, inputs, teamGames);
  const rating = clamp(Math.round(baseline + delta), 1, 100), overall = gameGrade(rating);
  const growth = years === null ? 0 : clamp((peak - years) * .9 + weakPotential, 0, 12);
  const priorConfidence = patchPlayer ? .4 : clubLevel !== null || rep !== null ? .28 : .22;
  const confidence = simulated ? .1 : Math.round(100 * (priorConfidence + (.95 - priorConfidence) * evidence)) / 100;
  return { rating, overall, potential: gameGrade(overall + growth), confidence };
}

const floorByRole = { GK: 2, DF: 5, MF: 5, FW: 3 };
const depthOrder = ['DF', 'MF', 'FW'];

/** Completa o próprio club.players; devolve club para permitir encadeamento. */
export function completeRoster(club) {
  if (!club || !['string', 'number'].includes(typeof club.id) || !String(club.id).trim()) {
    throw new TypeError('completeRoster requer club.id estável');
  }
  const players = club.players ??= [];
  if (!Array.isArray(players)) throw new TypeError('club.players deve ser uma lista');
  const counts = { GK: 0, DF: 0, MF: 0, FW: 0 };
  const ids = new Set();
  for (const p of players) {
    const role = positionOf(p.position);
    if (role) counts[role]++;
    ids.add(String(p.id));
  }
  const prefix = `sim:${encodeURIComponent(String(club.id))}:`;
  const next = { GK: 1, DF: 1, MF: 1, FW: 1 };
  function add(position) {
    let id, slot;
    do {
      slot = next[position]++;
      id = `${prefix}${position}:${slot}`;
    } while (ids.has(id));
    const age = 18 + Math.floor(12 * unit(`${id}/age`));
    const name = `Reserva ${position} ${slot}`;
    players.push({
      id, name, normalizedName: normalizeName(name), externalIds: { apiFootball: null, brasfoot: null, brasfootRow: null },
      nationality: null, side: null, birthCity: null, sourceDetails: { kind: 'simulated', ageFrom: 'seed' }, position, age, source: 'Simulado · AppFoot',
      ...rate({ division: club.division, level: club.level, reputation: club.reputation, position, age, seed: id, simulated: true }),
    });
    counts[position]++;
    ids.add(id);
  }
  for (const [position, min] of Object.entries(floorByRole)) {
    while (counts[position] < min) add(position);
  }
  while (players.length < 18) {
    // Entre os setores de linha, prioriza o de menor cobertura relativa ao mínimo.
    const position = depthOrder.reduce((a, b) =>
      counts[b] / floorByRole[b] < counts[a] / floorByRole[a] ? b : a);
    add(position);
  }
  return club;
}
