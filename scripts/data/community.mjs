import { readFile } from 'node:fs/promises';
import { clubs, patch, patchBase, resultsBase, resultsRev, findClub } from './catalog.mjs';
import { fileURLToPath } from 'node:url';
import { normalizeName, positionOf, rate, ratingModel } from './model.mjs';
import { atomic } from './output.mjs';

export const SOURCE = 'Brasfoot-Next/database · patch 2027.15';
const bundleFile = new URL('./inputs-2025.json', import.meta.url);
export const refs = {
  patch: `https://github.com/Brasfoot-Next/database/tree/${patch}/clubs/bra`,
  edition: 'https://www.rsssf.org/tablesb/braz2025.html',
  results: `https://github.com/openfootball/south-america/tree/${resultsRev}/brazil`,
  dataLicense: 'https://creativecommons.org/licenses/by-sa/4.0/',
  resultsLicense: 'https://creativecommons.org/publicdomain/zero/1.0/',
};
export function snapshotOrigin(mode, importedAt = null) {
  return { mode, ratingModel, patchVersion: '2027.15', patchRevision: patch, resultsRevision: resultsRev,
    apiVersion: mode === 'api-import' ? 'v3' : null,
    importedAtSource: mode === 'api-import' ? 'import-completed-utc' : importedAt ? 'recorded-in-pinned-inputs' : 'unknown-in-pinned-inputs' };
}
export const sourceText = value => typeof value === 'string' && value.trim() ? value.trim() : null;
export function clubFields(name, patchClub, team, venue) {
  const apiCity = sourceText(team?.city), venueCity = sourceText(venue?.city);
  return { normalizedName: normalizeName(name), externalIds: { apiFootball: team?.id ?? null, brasfoot: patchClub?.clubKey ?? null },
    country: sourceText(team?.country) ?? patchClub?.country ?? null, state: patchClub?.state ?? null,
    level: patchClub?.level ?? null, reputation: patchClub?.reputation ?? null,
    city: apiCity ?? patchClub?.city ?? venueCity,
    cityFrom: apiCity ? 'team.city' : patchClub?.city ? 'club.toml' : venueCity ? 'venue.city' : null };
}
async function text(url) {
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw Error(`${url}: HTTP ${res.status}`);
  return res.text();
}
export async function loadCommunity(refresh = false) {
  let input;
  if (refresh) {
    input = { attribution: SOURCE, patch, resultsRev, refs, teams: {}, scores: {} };
    // Só texto de dados de commits fixos; nunca baixa ou interpreta código, nem imagens.
    for (let i = 0; i < clubs.length; i += 4) {
      const rows = await Promise.all(clubs.slice(i, i + 4).map(async ({ id }) => {
        const base = `${patchBase}/clubs/bra/${id}`;
        return [id, await Promise.all(['club.toml', 'squad.csv'].map(f => text(`${base}/${f}`)))];
      }));
      for (const [id, [meta, squad]] of rows) input.teams[id] = { meta, squad };
    }
    for (const [div, file] of [['A','2025_br1.txt'],['B','2025_br2.txt']]) input.scores[div] = await text(`${resultsBase}/${file}`);
    input.importedAt = new Date().toISOString(); // Coleta deliberada, nunca a simples releitura offline.
  } else input = JSON.parse(await readFile(bundleFile, 'utf8'));
  if (input.patch !== patch || input.resultsRev !== resultsRev) throw Error('Revisão inesperada dos insumos');
  const data = new Map(clubs.map(club => [club.id, adapt(club, input.teams[club.id])]));
  const goals = historicalGoals(input.scores);
  if (refresh) await atomic(fileURLToPath(bundleFile), JSON.stringify(input, null, 2) + '\n');
  return { data, goals, importedAt: input.importedAt ?? null };
}
// Leitor do subconjunto CSV utilizado pelo patch (uma linha física por registro).
function csv(line) {
  const fields = []; let s = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { if (quoted && line[i+1] === '"') { s += ch; i++; } else quoted = !quoted; }
    else if (ch === ',' && !quoted) { fields.push(s.trim()); s = ''; }
    else s += ch;
  }
  if (quoted) throw Error('Aspas CSV incompletas');
  return [...fields, s.trim()];
}
function adapt(club, raw) {
  const { meta, squad } = raw;
  // Ler apenas chaves do clube: [coach] e [stadium] também têm nome/país.
  const root = meta.split(/^\s*\[/m, 1)[0];
  const string = key => new RegExp(`^${key} = "([^"]+)"`, 'm').exec(root)?.[1] ?? null;
  const integer = key => {
    const value = new RegExp(`^${key} = (\\d+)\\s*$`, 'm').exec(root)?.[1];
    return value === undefined ? null : Number(value);
  };
  const localName = string('name'), state = string('state'), country = string('country'), city = string('city');
  const level = integer('level'), reputation = integer('reputation'), clubKey = `bra/${club.id}`;
  const lines = squad.trim().split(/\r?\n/);
  const header = csv(lines.shift());
  for (const key of ['name','position','age','starter','star','world_class','trait1','trait2']) if (!header.includes(key)) throw Error(`CSV ${club.id}: falta ${key}`);
  const entries = [], gaps = [];
  for (const [index, line] of lines.entries()) {
    const values = csv(line), row = index + 2;
    if (values.length !== header.length) throw Error(`CSV ${club.id}, linha ${row} inválida`);
    const r = Object.fromEntries(header.map((k,i) => [k, values[i]]));
    const position = positionOf(r.position);
    if (!position || !r.name || /^(?:jogador|player|reserva)\s*\d+$/i.test(r.name)) { gaps.push({ row, reason: 'nome ou posição sem identificação' }); continue; }
    const id = `bf:${club.id}:${row}`;
    const givenAge = Number(r.age), ageKnown = Number.isInteger(givenAge) && givenAge >= 14 && givenAge <= 55;
    const age = ageKnown ? givenAge : 25;
    if (!ageKnown) gaps.push({ row, reason: 'idade ausente/inválida; estimada em 25' });
    const flag = value => value === 'true' ? true : value === 'false' ? false : null;
    const patchPlayer = { row, position: r.position, potential: /^\d+$/.test(r.potential) ? Number(r.potential) : null,
      starter: flag(r.starter), star: flag(r.star), worldClass: flag(r.world_class) };
    const traits = [r.trait1, r.trait2].filter(Boolean);
    const player = { id, name: r.name, normalizedName: normalizeName(r.name), position, age,
      nationality: sourceText(r.country), side: sourceText(r.side), birthCity: null,
      externalIds: { apiFootball: null, brasfoot: sourceText(r.id), brasfootRow: `clubs/${clubKey}/squad.csv#L${row}` },
      sourceDetails: { kind: 'patch', ageFrom: ageKnown ? 'squad.csv' : 'estimativa AppFoot', patch: patchPlayer },
      ...rate({ division: club.division, position, age: ageKnown ? age : null, seed: id, level, reputation, patchPlayer, traits }),
      source: SOURCE + (ageKnown ? '' : ' · idade estimada'), ...(traits.length ? { traits } : {}) };
    entries.push({ player, row, ageKnown });
  }
  if (!localName || !entries.length) throw Error(`Fonte incompleta para ${club.id}`);
  return { clubKey, localName, level, reputation, country, state, city, entries, gaps };
}
function historicalGoals(scores) {
  const byDivision = {}, included = [];
  for (const division of ['A','B']) {
    let matches = 0, home = 0, away = 0;
    const fixtures = new Set();
    for (const raw of scores[division].split('\n')) {
      const line = raw.trim().replace(/^\d\d?:\d\d\s+/, '');
      const pair = line.split(/\s+v\s+/);
      if (pair.length !== 2) continue;
      const score = /\s+(\d+)\s*-\s*(\d+)(?:\s|$)/.exec(pair[1]);
      const h = findClub(pair[0]), a = findClub((score ? pair[1].slice(0, score.index) : pair[1]).trim());
      if (!h || !a || h.division !== division || a.division !== division || h.id === a.id) throw Error(`Participantes de fixture inesperados: ${line}`);
      const key = `${h.id}/${a.id}`;
      if (fixtures.has(key)) throw Error(`Fixture repetido: ${key}`);
      fixtures.add(key);
      if (score) { matches++; home += Number(score[1]); away += Number(score[2]); }
    }
    if (fixtures.size !== 380) throw Error(`Calendário ${division} incompleto: ${fixtures.size}`);
    byDivision[division] = { fixtures: fixtures.size, matches, home, away };
    if (matches === 380) included.push(division);
  }
  if (!included.length) throw Error('Nenhuma divisão com placares completos para as médias');
  const mean = k => +(included.reduce((n,d) => n + byDivision[d][k],0) / (380 * included.length)).toFixed(4);
  return { homeGoals: mean('home'), awayGoals: mean('away'), included, byDivision };
}
