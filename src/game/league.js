import { integer } from './squad.js';

export function schedule(c) {
  const fixtures = {};
  for (const div of ['A', 'B']) {
    const ring = c.clubs.filter(t => t.division === div).map(t => t.id);
    if (ring.length !== 20) throw new Error(`A Série ${div} precisa de 20 clubes.`);
    for (let i = ring.length - 1; i > 0; i--) {
      const j = integer(c, 0, i);
      [ring[i], ring[j]] = [ring[j], ring[i]];
    }
    const first = [];
    for (let r = 0; r < 19; r++) {
      const round = [];
      for (let i = 0; i < 10; i++) {
        const a = ring[i], b = ring[19 - i];
        const swap = i === 0 ? r % 2 : i % 2;
        round.push({ home: swap ? b : a, away: swap ? a : b, score: null });
      }
      first.push(round);
      ring.splice(1, 0, ring.pop());
    }
    fixtures[div] = first.concat(first.map(r => r.map(f => ({ home: f.away, away: f.home, score: null }))));
  }
  return fixtures;
}

function record(row, gf, ga) {
  row.played++;
  row.gf += gf;
  row.ga += ga;
  row.gd += gf - ga;
  if (gf > ga) { row.pts += 3; row.w++; }
  else if (gf === ga) { row.pts++; row.d++; }
  else row.l++;
}
function primary(a, b) {
  return b.pts - a.pts || b.w - a.w || b.gd - a.gd || b.gf - a.gf;
}
function discipline(a, b) {
  return a.reds - b.reds || a.yellows - b.yellows || String(a.id).localeCompare(String(b.id), 'pt-BR');
}
export function standings(c, division = 'A') {
  if (division !== 'A' && division !== 'B') throw new Error('Divisão desconhecida.');
  const rows = c.clubs.filter(t => t.division === division).map(t => ({ id: t.id, pts: 0,
    w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, played: 0, reds: t.reds, yellows: t.yellows }));
  const byId = new Map(rows.map(row => [row.id, row]));
  const played = [];
  for (const round of c.fixtures[division]) for (const f of round) {
    if (!f.score) continue;
    played.push(f);
    record(byId.get(f.home), f.score[0], f.score[1]);
    record(byId.get(f.away), f.score[1], f.score[0]);
  }
  rows.sort(primary);
  for (let i = 0; i < rows.length;) {
    let end = i + 1;
    while (end < rows.length && primary(rows[i], rows[end]) === 0) end++;
    const group = rows.slice(i, end);
    if (group.length === 2) {
      const [a, b] = group;
      const direct = played.filter(f => (f.home === a.id && f.away === b.id) || (f.home === b.id && f.away === a.id));
      const margin = direct.reduce((n, f) => n + (f.home === a.id ? 1 : -1) * (f.score[0] - f.score[1]), 0);
      if (margin !== 0) {
        if (margin < 0) group.reverse();
      } else group.sort(discipline);
    } else group.sort(discipline);
    rows.splice(i, end - i, ...group);
    i = end;
  }
  return rows.map((row, i) => ({ ...row, rank: i + 1 }));
}
export function nextFixture(c) {
  if (c.needsClub || c.round > 38) return null;
  const club = c.clubs.find(t => t.id === c.clubId);
  return c.fixtures[club.division][c.round - 1].find(f => f.home === club.id || f.away === club.id) ?? null;
}
