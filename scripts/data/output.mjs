import { createHash, randomUUID } from 'node:crypto';
import { mkdir, rename, writeFile, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lineupPower } from '../../src/game/match.js';
import { completeRoster } from './model.mjs';

export const DATA = fileURLToPath(new URL('../../public/data/', import.meta.url));
export const HERE = fileURLToPath(new URL('.', import.meta.url));
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export async function atomic(path, bytes) {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.${randomUUID()}.tmp`;
  try { await writeFile(tmp, bytes, { flag: 'wx' }); await rename(tmp, path); }
  finally { await unlink(tmp).catch(e => { if (e.code !== 'ENOENT') throw e; }); }
}
// O nome depende do conteúdo: um import que falhe depois não troca imagens de saves antigos.
export async function asset(out, bytes, ext) {
  const name = `images/${digest(bytes)}.${ext}`;
  await atomic(join(out, name), bytes);
  return `data/${name}`;
}
const playerIcon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#283545"/><circle cx="32" cy="23" r="11" fill="#b7c4d1"/><path d="M10 58a22 22 0 0 1 44 0" fill="#b7c4d1"/></svg>';
function badge({ short, color }) {
  if (!/^[A-Z0-9]{2,4}$/.test(short) || !/^#[a-f\d]{6}$/i.test(color)) throw Error('Sigla ou cor inválida');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="2" y="2" width="60" height="60" rx="12" fill="#202832"/><path d="M5 8h54v12H5z" fill="${color}"/><text x="32" y="46" fill="white" text-anchor="middle" font-family="sans-serif" font-weight="bold" font-size="20">${short}</text></svg>`;
}
function requireValue(value, details) { if (!value) throw Error(`Snapshot não publicado: ${details}`); }
const isText = s => typeof s === 'string' && s.trim().length > 0;
const isAsset = s => /^data\/images\/[a-f0-9]{64}\.(svg|png)$/.test(s);
const grade = n => Number.isInteger(n) && n >= 1 && n <= 99;
function guard(league) {
  const clubIds = new Set(), playerIds = new Set();
  requireValue(Number.isInteger(league.season) && isText(league.label) && isText(league.source), 'edição');
  for (const avg of [league.homeGoals, league.awayGoals]) requireValue(Number.isFinite(avg) && avg >= 0, 'média de gols');
  requireValue(league.clubs.length === 40, 'total de clubes');
  for (const div of ['A', 'B']) requireValue(league.clubs.filter(c => c.division === div).length === 20, `Série ${div} incompleta`);
  for (const c of league.clubs) {
    requireValue(isText(c.id) && !clubIds.has(c.id) && isText(c.name) && isText(c.short) && /^#[a-f\d]{6}$/i.test(c.color) && isAsset(c.crest), c.id);
    clubIds.add(c.id);
    requireValue(c.players.length >= 18, `elenco ${c.id}`);
    for (const [pos,min] of Object.entries({ GK:2,DF:5,MF:5,FW:3 })) requireValue(c.players.filter(p => p.position === pos).length >= min, `${c.id}/${pos}`);
    for (const p of c.players) {
      requireValue(isText(p.id) && !playerIds.has(p.id) && isText(p.name) && isText(p.source) && ['GK','DF','MF','FW'].includes(p.position) && Number.isInteger(p.age) && p.age >= 14 && p.age <= 55 && Number.isInteger(p.rating) && p.rating >= 1 && p.rating <= 100 && p.overall === Math.min(99, p.rating) && grade(p.overall) && grade(p.potential) && p.potential >= p.overall && Number.isFinite(p.confidence) && p.confidence >= 0 && p.confidence <= 1 && isAsset(p.photo), `jogador ${c.id}/${p.id}`);
      playerIds.add(p.id);
    }
  }
}
export async function publish(out, league, report) {
  const portrait = await asset(out, playerIcon, 'svg');
  let total = 0, simulated = 0;
  for (const club of league.clubs) {
    const detail = report.clubs[club.id];
    club.crest ??= await asset(out, badge(club), 'svg');
    const before = club.players.length;
    completeRoster(club);
    const { defense, midfield, attack } = lineupPower(club);
    club.initialStrength = { defense: Math.round(defense), midfield: Math.round(midfield), attack: Math.round(attack) };
    detail.simulated = club.players.slice(before).map(p => p.id);
    for (const player of club.players) player.photo ??= portrait;
    total += club.players.length;
    simulated += detail.simulated.length;
  }
  guard(league); // Invariante do escritor, antes do único ponto de troca do snapshot.
  const data = JSON.stringify(league, null, 2) + '\n';
  const sha = digest(data);
  report.coverage = { clubs: league.clubs.length, total, fromSources: total - simulated, simulated };
  report.origin = league.origin;
  report.importedAt = league.importedAt;
  report.snapshotSha256 = sha;
  await atomic(join(out, 'provenance', `${sha}.json`), JSON.stringify(report, null, 2) + '\n');
  await atomic(join(out, 'league.json'), data);
  console.log(`${out}league.json: ${league.clubs.length} clubes; ${total - simulated} registros de fonte, ${simulated} reservas simulados. Médias: ${league.homeGoals}/${league.awayGoals}. Proveniência: ${sha}.json`);
}
