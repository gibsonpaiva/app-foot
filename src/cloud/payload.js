const MiB = 1024 * 1024;
export const batchLimit = 16 * MiB;
const encoder = new TextEncoder();
const inRange = (n, hi) => Number.isInteger(n) && n >= 1 && n <= hi;
const validId = s => typeof s === 'string' && s.length > 0;
export function libraryId(s) {
  if (typeof s !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s)) throw new Error('Identificador de biblioteca inválido.');
  return s.toLowerCase();
}
export function title(s) {
  if (typeof s !== 'string' || !s.trim() || [...s.trim()].length > 120 || /[\x00-\x1f\x7f]/.test(s)) throw new Error('Informe um nome de 1 a 120 caracteres, sem caracteres de controle.');
  return s.trim();
}
export function forkTitle(s, id) {
  const suffix = ` (conflito ${id.slice(0, 8)})`;
  return [...s].slice(0, 120 - suffix.length).join('') + suffix;
}
// O limite SQL mede jsonb::text: UTF-8, um espaço após separadores estruturais
// e números decimais expandidos. Não contar vírgulas/dois-pontos dentro de strings.
function sqlBytes(text) {
  let n = encoder.encode(text).length, quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted && c === '\\') { i++; continue; }
    if (c === '"') { quoted = !quoted; continue; }
    if (quoted) continue;
    if (c === ':' || c === ',') n++;
    if (c === 'e' && /\d/.test(text[i - 1])) {
      let start = i - 1, end = i + 2;
      while (start > 0 && /[\d.]/.test(text[start - 1])) start--;
      while (end < text.length && /\d/.test(text[end])) end++;
      const digits = text.slice(start, i).replace('.', '').length, exp = Number(text.slice(i + 1, end));
      n += (exp < 0 ? 1 - exp + digits : Math.max(exp + 1, digits) + Number(digits > exp + 1)) - (end - start);
      i = end - 1;
    }
  }
  return n;
}
export function checkpoint(c) {
  if (c?.version !== 1) throw new Error('Versão de carreira incompatível. A gravação foi preservada.');
  if (!inRange(c?.season, 999999) || !inRange(c.round, 39) || !validId(c.clubId) || !Array.isArray(c.clubs) || c.clubs.length !== 40 ||
      !Number.isFinite(c.seed) || !Array.isArray(c.history) || !['A','B'].every(d => c.fixtures?.[d]?.length === 38)) throw new Error('Checkpoint de carreira incompleto.');
  const text = JSON.stringify(c);
  if (sqlBytes(text) > 32 * MiB) throw new Error('O checkpoint excede 32 MiB.');
  return { text, season: c.season, round: c.round, clubId: c.clubId, live: !!c.live && !c.live.paused };
}
export function archive({ season, round, data }) {
  if (!inRange(season, 999999) || !inRange(round, 38) || !Array.isArray(data?.matches) || data.matches.length > 20 ||
      !data.matches.every(m => ['A','B'].includes(m?.division)) || !Array.isArray(data.clubs) || data.clubs.length > 40 ||
      !data.clubs.every(c => c && typeof c === 'object' && !Array.isArray(c))) throw new Error('Arquivo de rodada inválido.');
  const text = JSON.stringify(data), size = sqlBytes(text);
  if (size > 4 * MiB) throw new Error('O arquivo da rodada excede 4 MiB.');
  return { season, round, text, bytes: size + sqlBytes(JSON.stringify({ season, round, data: null })) - 4 };
}
export function validatedCatalog(c) {
  const fail = () => { throw new Error('O catálogo 2025 está incompleto ou é incompatível.'); };
  if (c?.season !== 2025 || ![c.homeGoals, c.awayGoals].every(n => Number.isFinite(n) && n >= 0) ||
      !Array.isArray(c.clubs) || c.clubs.length !== 40 || !['A','B'].every(d => c.clubs.filter(t => t?.division === d).length === 20)) fail();
  const clubs = new Set(), players = new Set();
  for (const t of c.clubs) {
    if (!validId(t.id) || clubs.has(t.id) || !Array.isArray(t.players) || t.players.length < 11 || t.players.length > 256) fail();
    clubs.add(t.id);
    for (const p of t.players) {
      if (!validId(p?.id) || players.has(p.id) || !['GK','DF','MF','FW'].includes(p.position) || ![p.overall,p.potential,p.age].every(Number.isFinite)) fail();
      players.add(p.id);
    }
  }
  return c;
}
