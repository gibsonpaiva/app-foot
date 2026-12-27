// Simulador do motor de partida: roda milhares de jogos no Node e compara com o Brasileirão real.
//
//   npm run sim                          relatório completo (cerca de 2 a 3 minutos)
//   npm run sim -- --quick               amostras pequenas, só para ver se algo saiu muito do lugar
//   npm run sim -- --only=liga,placares  só algumas seções
//   npm run sim -- --seed=7              outras sementes, para conferir que um ajuste não serve só para um sorteio
//
// Seções: liga, placares, tempo, artilharia, volume, jogadas, disciplina, temporada, titular, favorito, improviso, preparo,
// tatica, caracteristicas, notas, dinheiro, mercado.
// Metas "real" vêm de reference.json (node scripts/sim/reference.mjs). Metas "projeto" são escolhas do jogo,
// sem dado real equivalente. Não altera saves, não acessa a rede e não faz parte do app.
//
// Para isolar o efeito de uma escolha, o time testado é o "do técnico" (c.clubId): o motor não refaz o XI dele nem
// muda a tática dele. O adversário é da IA. As variantes comparadas usam as mesmas sementes.
import { readFileSync } from 'node:fs';
import { createCareer, nextSeason, restedLineup } from '../../src/game/index.js';
import { closeWindow, MARKET, openWindow, payRound, playerValue } from '../../src/game/market.js';
import { archive } from '../../src/game/season.js';
import { context, ENGINE, finishMatch, kickoff, lineupPower, playMinute, substitute } from '../../src/game/match.js';
import { activePlayer, arrange, available, copy, prepareXI, slots, strength } from '../../src/game/squad.js';
import { standings } from '../../src/game/league.js';

const args = process.argv.slice(2);
const quick = args.includes('--quick');
const only = args.find(a => a.startsWith('--only='))?.slice(7).split(',');
const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const snapshot = read('../../public/data/league.json'), real = read('reference.json').metricas;

const N = quick
  ? { seasons: 6, favorite: 600, improv: 400, fitness: 600, tactic: 800, starter: 1500, squadSeasons: 1, trait: 800 }
  : { seasons: 60, favorite: 4000, improv: 2000, fitness: 3000, tactic: 10000, starter: 10000, squadSeasons: 5, trait: 5000 };

const offset = Number(args.find(a => a.startsWith('--seed='))?.slice(7) ?? 0);
const hash = (a, b = 0) => (Math.imul(a + 1, 2654435761) ^ Math.imul(b + 7 + offset * 997, 2246822519)) >>> 0;
const base = createCareer(snapshot, snapshot.clubs.find(t => t.division === 'A').id);
base.seed = 12345;
const serieA = base.clubs.filter(t => t.division === 'A');
const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN;
const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) ** 2))); };
const pearson = (x, y) => {
  const mx = mean(x), my = mean(y);
  return x.reduce((s, v, i) => s + (v - mx) * (y[i] - my), 0) / Math.sqrt(x.reduce((s, v) => s + (v - mx) ** 2, 0) * y.reduce((s, v) => s + (v - my) ** 2, 0));
};

// ---------- relatório ----------
const rows = [];
const fmt = (v, d = 2) => Number.isFinite(v) ? v.toFixed(d).replace('.', ',') : '—';
function add(name, value, target, ok, digits = 2) {
  rows.push({ name, value: typeof value === 'string' ? value : fmt(value, digits), target, status: ok === null ? 'info' : ok ? 'ok' : 'FORA' });
}
function addReal(name, key, value) {
  const r = real[key];
  add(name, value, `real ${fmt(r.valor)} (${fmt(r.min)} a ${fmt(r.max)})`, value >= r.min && value <= r.max);
}
const range = (name, value, min, max, digits = 1) => add(name, value, `projeto ${fmt(min, digits)} a ${fmt(max, digits)}`, value >= min && value <= max, digits);
function flush(title) {
  console.log(`\n== ${title} ==`);
  for (const r of rows.splice(0)) {
    summary.total[r.status]++;
    if (r.status === 'FORA') summary.out.push(`${title}: ${r.name} = ${r.value} (${r.target})`);
    console.log(`${r.name.padEnd(46)} ${r.value.padStart(14)}  ${r.target.padEnd(30)} ${r.status}`);
  }
}
const summary = { total: { ok: 0, FORA: 0, info: 0 }, out: [] };

// ---------- lances ----------
// Finalizações da súmula (gol contra não é finalização). Na defesa, `team` é o clube do goleiro.
const attemptTypes = new Set(['goal', 'save', 'block', 'post', 'shot']);
const attempts = m => m.events.filter(e => attemptTypes.has(e.type) && !e.own);
const shooterOf = e => e.type === 'save' ? e.shooter : e.player;
const attackerOf = (e, m) => e.type === 'save' ? (e.team === m.home ? m.away : m.home) : e.team;
// ---------- partidas ----------
function play(c, home, away, everyMinute, fixture = { home: home.id, away: away.id, score: null }) {
  const teams = [home, away], m = kickoff(c, teams), ctx = context(m, teams);
  while (m.minute < 90) { playMinute(c, m, ctx); everyMinute?.(m, ctx); }
  finishMatch(m, ctx, fixture);
  return m;
}
// O que o técnico é obrigado a fazer no jogo: tirar o titular lesionado enquanto houver troca e reserva.
function forcedChange(userId) {
  return (m, ctx) => ctx.forEach(x => {
    if (x.team.id !== userId) return;
    x.side.lineup.forEach((id, i) => {
      const p = x.players.get(id);
      if (!p.injury || x.side.sentOff.includes(id) || x.side.subs >= 5) return;
      const best = x.team.players.filter(r => available(r) && !x.side.used.includes(r.id))
        .sort((a, b) => strength(b, x.roles[i]) - strength(a, x.roles[i]))[0];
      if (best) substitute(m, x, id, best.id);
    });
  });
}
function readyXI(c, team) {
  if (team.lineup.every(id => available(team.players.find(p => p.id === id)))) return;
  prepareXI(c, team, true, true);
  if (!team.lineup.every(id => available(team.players.find(p => p.id === id)))) prepareXI(c, team, false);
}
const xiOverall = team => mean(team.lineup.map(id => team.players.find(p => p.id === id).overall));

// Uma Série A inteira. userId (opcional) joga como um técnico que não mexe no time, ou que usa o botão Preparo.
function playSeason(seed, { userId = null, rotate = false, onMatch, onUser } = {}) {
  const c = copy(base);
  c.seed = seed; c.clubId = userId;
  const byId = new Map(c.clubs.map(t => [t.id, t]));
  const everyMinute = userId ? forcedChange(userId) : null;
  for (let r = 1; r <= 38; r++) {
    c.round = r;
    for (const f of c.fixtures.A[r - 1]) {
      const home = byId.get(f.home), away = byId.get(f.away);
      const mine = home.id === userId ? home : away.id === userId ? away : null;
      if (mine) {
        if (rotate) { try { restedLineup(c); } catch { readyXI(c, mine); } } else readyXI(c, mine);
        onUser?.(r, mine);
      }
      const m = play(c, home, away, mine ? everyMinute : null, f); // jogar fora do `?.`: sem onMatch a partida não seria disputada
      onMatch?.(m, home, away, c);
    }
  }
  c.round = 39;
  return { c, table: standings(c, 'A') };
}

// ---------- temporadas completas (compartilhadas por várias seções) ----------
let cache = null;
function league() {
  if (cache) return cache;
  const L = {
    matches: [], goals: [], shots: [], target: [], possession: [], yellows: 0, reds: 0, yellowPos: { GK: 0, DF: 0, MF: 0, FW: 0 },
    subs: [], injuries: 0, top: [], tenth: [], champion: [], last: [], spread: [], corr: [], clash: [], ratings: [], keeper4: [], fitness: [],
    corners: [], plays: [], ownGoals: 0,
  };
  for (let s = 0; s < N.seasons; s++) {
    const strengthOf = new Map(serieA.map(t => [t.id, xiOverall(t)])), results = [];
    const { c, table } = playSeason(hash(s, 1), {
      onMatch(m) {
        L.matches.push([m.score[0], m.score[1]]);
        results.push({ home: m.home, away: m.away, h: m.score[0], a: m.score[1] });
        L.possession.push(m.possession[0]);
        m.sides.forEach((side, i) => {
          const saves = m.sides[1 - i].stats.reduce((n, p) => n + p.saves, 0);
          const own = m.events.filter(e => e.own && e.team === side.id).length; // gol contra não é finalização no alvo
          L.ownGoals += own; L.corners.push(m.corners[i]);
          L.shots.push(m.shots[i]); L.target.push(m.score[i] - own + saves); L.subs.push(side.subs);
          for (const p of side.stats) if (p.minutes > 0 && Number.isFinite(p.matchRating)) {
            L.ratings.push(p.matchRating);
            if (p.role === 'GK' && m.score[1 - i] >= 4 && p.minutes >= 60) L.keeper4.push(p.matchRating);
          }
        });
        for (const e of attempts(m)) L.plays.push(e);
        for (const e of m.events) {
          if (e.type === 'goal') L.goals.push(e.minute);
          else if (e.type === 'red') L.reds++;
          else if (e.type === 'injury') L.injuries++;
          else if (e.type === 'yellow') L.yellows++;
        }
        for (const side of m.sides) for (const p of side.stats) if (p.yellows) L.yellowPos[positionOf.get(p.id) ?? 'MF'] += p.yellows;
      },
    });
    const scorers = c.clubs.filter(t => t.division === 'A').flatMap(t => t.players.map(p => p.goals)).sort((a, b) => b - a);
    L.top.push(scorers[0]); L.tenth.push(scorers[9]);
    L.champion.push(table[0].pts); L.last.push(table[19].pts); L.spread.push(sd(table.map(r => r.pts)));
    L.corr.push(pearson(table.map(r => strengthOf.get(r.id)), table.map(r => r.pts)));
    const high = new Set(table.slice(0, 6).map(r => r.id)), low = new Set(table.slice(-6).map(r => r.id));
    for (const g of results) if (high.has(g.home) && low.has(g.away)) L.clash.push(Math.sign(g.h - g.a));
  }
  return cache = L;
}
const positionOf = new Map(base.clubs.flatMap(t => t.players.map(p => [p.id, p.position])));
const share = (list, test) => 100 * list.filter(test).length / list.length;

// ---------- controlados ----------
const ranked = [...serieA].sort((a, b) => xiOverall(a) - xiOverall(b));
const middle = ranked[10], rival = ranked[9];
function arranged(team, formation = '4-4-2') {
  const t = copy(team);
  t.formation = formation;
  t.lineup = arrange(t.players.filter(available), formation, [], true);
  return t;
}
// Resultados do ponto de vista do time A (o testado), alternando ou fixando o mando.
function series(n, make, { seed = 0, alternate = false, onMatch } = {}) {
  let w = 0, d = 0, l = 0, gf = 0, ga = 0;
  for (let k = 0; k < n; k++) {
    const [a, b] = make(k), home = !alternate || k % 2 === 0;
    const c = { clubId: a.id, seed: hash(k, seed), round: 1, season: base.season, homeGoals: base.homeGoals, awayGoals: base.awayGoals, youthSerial: 0 };
    const m = home ? play(c, a, b) : play(c, b, a);
    const i = home ? 0 : 1, f = m.score[i], x = m.score[1 - i];
    gf += f; ga += x; if (f > x) w++; else if (f === x) d++; else l++;
    onMatch?.(m, i, a);
  }
  return { win: 100 * w / n, draw: 100 * d / n, loss: 100 * l / n, gf: gf / n, ga: ga / n, pts: (3 * w + d) / n };
}

// ---------- temporadas encadeadas com o mercado (sem técnico: os 40 clubes são da IA) ----------
const CHAIN_SEASONS = 5;
const chains = quick ? 1 : 3;
const bestXI = team => xiOverall({ ...team, lineup: arrange(team.players, '4-4-2') });
// Desvio e distância entre os 5 mais fortes e os 5 mais fracos, nos 40 clubes.
function balance(c) {
  const power = c.clubs.map(bestXI).sort((a, b) => b - a);
  return { sd: sd(power), gap: mean(power.slice(0, 5)) - mean(power.slice(-5)) };
}
function chain(seed, market) {
  const c = copy(base);
  c.seed = seed; c.clubId = null;
  const R = { windows: [], cash: [], minCash: Infinity, maxCash: 0, sizes: [Infinity, 0], keepers: Infinity,
    badLineups: 0, checks: 0, before: balance(c), after: null, youth: 0, retired: 0, posMax: [], over: 0, overMax: 0, fwMax: 0 };
  const money = () => c.clubs.map(t => t.cash);
  const watch = () => { R.minCash = Math.min(R.minCash, ...money()); R.maxCash = Math.max(R.maxCash, ...money()); };
  const inspect = () => {
    R.checks++;
    for (const t of c.clubs) {
      R.sizes = [Math.min(R.sizes[0], t.players.length), Math.max(R.sizes[1], t.players.length)];
      R.keepers = Math.min(R.keepers, t.players.filter(p => p.position === 'GK').length);
      const owned = new Set(t.players.map(p => p.id));
      if (t.lineup.length !== 11 || new Set(t.lineup).size !== 11 || t.lineup.some(id => !owned.has(id))) R.badLineups++;
    }
  };
  const window = kind => {
    if (!market) { if (c.market) c.market.window = null; return; }
    if (kind === 'mid') openWindow(c, 'mid');
    const before = c.transfers.length + c.market.window.offers.length;
    const done = closeWindow(c).transfers;
    R.windows.push({ kind, season: c.season, deals: done.length, value: done.reduce((n, t) => n + t.value, 0),
      top: Math.max(0, ...done.map(t => t.value)) });
    inspect(); watch(); positionsNow();
  };
  // Elencos por posição depois de cada janela: maior grupo e quantos passam do limite da IA.
  const positionsNow = () => {
    R.fwMax = Math.max(...c.clubs.map(t => t.players.filter(p => p.position === 'FW').length));
    R.posMax.push(R.fwMax);
    R.over = c.clubs.reduce((n, t) => n + Object.entries(MARKET.cap).filter(([role, cap]) => t.players.filter(p => p.position === role).length > cap).length, 0);
  };
  R.cash.push(money());
  for (let season = 0; season < CHAIN_SEASONS; season++) {
    if (season) window('pre');
    const byId = new Map(c.clubs.map(t => [t.id, t]));
    for (let r = 1; r <= 38; r++) {
      c.round = r;
      const matches = [];
      for (const div of ['A', 'B']) for (const f of c.fixtures[div][r - 1]) {
        const m = play(c, byId.get(f.home), byId.get(f.away), null, f);
        matches.push(m);
      }
      payRound(c, matches);
      if (r === MARKET.midRound - 1) { c.round = MARKET.midRound; window('mid'); }
    }
    c.round = 39;
    archive(c);
    watch();
    R.cash.push(money());
    if (season === CHAIN_SEASONS - 1) break;
    nextSeason(c);
    R.retired = c.history.reduce((n, h) => n + h.retired.length, 0);
    if (!market && c.market) c.market.window = null;
  }
  inspect();
  R.after = balance(c);
  R.youth = c.youthSerial - R.retired;
  R.career = c;
  return R;
}
let chainCache = null;
const chained = () => chainCache ??= Array.from({ length: chains }, (_, i) => ({
  on: chain(hash(i, 71), true), off: chain(hash(i, 71), false) }));
// ---------- seções ----------
const sections = {
  liga() {
    const L = league();
    addReal('gols por jogo do mandante', 'gols_mandante', mean(L.matches.map(m => m[0])));
    addReal('gols por jogo do visitante', 'gols_visitante', mean(L.matches.map(m => m[1])));
    addReal('% vitória do mandante', 'pct_vitoria_mandante', share(L.matches, m => m[0] > m[1]));
    addReal('% empates', 'pct_empate', share(L.matches, m => m[0] === m[1]));
    addReal('pontos do campeão', 'pontos_campeao', mean(L.champion));
    addReal('pontos do lanterna', 'pontos_lanterna', mean(L.last));
    addReal('desvio-padrão dos pontos', 'desvio_pontos', mean(L.spread));
    range('correlação força do XI × pontos', mean(L.corr), .55, .85, 2);
    const clash = L.clash;
    addReal('top 6 em casa × 6 últimos: % vitória', 'top6_casa_vitoria', share(clash, r => r > 0));
    addReal('top 6 em casa × 6 últimos: % empate', 'top6_casa_empate', share(clash, r => r === 0));
    addReal('top 6 em casa × 6 últimos: % derrota', 'top6_casa_derrota', share(clash, r => r < 0));
  },
  placares() {
    const L = league(), is = (x, y) => m => (m[0] === x && m[1] === y) || (m[0] === y && m[1] === x);
    for (const [x, y] of [[0, 0], [1, 0], [1, 1], [2, 0], [2, 1]]) addReal(`% placar ${x}×${y} (qualquer mando)`, `pct_${x}x${y}`, share(L.matches, is(x, y)));
    addReal('% jogos com 4 gols ou mais', 'pct_4_gols_ou_mais', share(L.matches, m => m[0] + m[1] >= 4));
  },
  tempo() {
    const L = league();
    addReal('% dos gols no 2º tempo', 'pct_gols_2tempo', share(L.goals, m => m > 45));
    addReal('% dos gols do minuto 76 em diante', 'pct_gols_ultimos_15', share(L.goals, m => m > 75));
  },
  artilharia() {
    const L = league();
    addReal('gols do artilheiro (média)', 'artilheiro', mean(L.top));
    addReal('gols do 10º artilheiro (média)', 'artilheiro_10', mean(L.tenth));
  },
  volume() {
    const L = league();
    addReal('finalizações por time', 'chutes_por_time', mean(L.shots));
    addReal('finalizações no alvo por time', 'chutes_no_alvo_por_time', mean(L.target));
    addReal('% de conversão (gols/finalizações)', 'pct_conversao', 100 * L.goals.length / L.shots.reduce((a, b) => a + b, 0));
    addReal('posse média do mandante', 'posse_mandante', mean(L.possession));
    addReal('desvio-padrão da posse', 'desvio_posse', sd(L.possession));
  },
  jogadas() {
    const L = league(), games = L.matches.length, shots = L.plays, goals = L.goals.length;
    const scored = shots.filter(e => e.type === 'goal');
    const penalties = shots.filter(e => e.penalty), freeKicks = shots.filter(e => e.freeKick);
    addReal('escanteios por time', 'escanteios_por_time', mean(L.corners));
    addReal('% dos gols de pênalti', 'pct_gols_penalti', 100 * scored.filter(e => e.penalty).length / goals);
    addReal('% dos gols contra', 'pct_gols_contra', 100 * L.ownGoals / goals);
    add('pênaltis por jogo', penalties.length / games, 'informativo', null);
    range('conversão de pênalti (%)', share(penalties, e => e.type === 'goal'), 72, 82);
    range('% dos gols de cabeça', 100 * scored.filter(e => e.header).length / goals, 13, 20);
    add('faltas diretas por jogo', freeKicks.length / games, 'informativo', null);
    range('conversão de falta direta (%)', share(freeKicks, e => e.type === 'goal'), 3, 9);
    range('% das finalizações bloqueadas', share(shots, e => e.type === 'block'), 18, 30);
    range('% das finalizações na trave', share(shots, e => e.type === 'post'), 1, 3);
    add('% das finalizações de cabeça', share(shots, e => e.header), 'informativo', null, 1);
  },
  disciplina() {
    const L = league(), games = L.matches.length, placed = Object.values(L.yellowPos).reduce((a, b) => a + b, 0);
    addReal('amarelos por jogo', 'amarelos_por_jogo', L.yellows / games);
    // Valor escolhido pelo usuário (menos expulsões): só informa a distância para o real.
    add('vermelhos por jogo (escolha do jogo)', L.reds / games, `real ${fmt(real.vermelhos_por_jogo.valor)} · projeto 0,15 a 0,26`, L.reds / games >= .15 && L.reds / games <= .26);
    for (const [k, label] of [['GK', 'goleiro'], ['DF', 'defensor'], ['MF', 'meia'], ['FW', 'atacante']]) addReal(`% dos amarelos: ${label}`, `pct_amarelos_${label}`, 100 * L.yellowPos[k] / placed);
    addReal('substituições por time (IA)', 'substituicoes_por_time', mean(L.subs));
    add('lesões por jogo', L.injuries / games, 'sem dado real', null);
  },
  temporada() {
    const clubs = [ranked[4], middle, ranked[16]], at = [1, 2, 3, 5, 10, 20, 38];
    const results = {};
    for (const rotate of [false, true]) {
      const fitness = new Map(at.map(r => [r, []])), pts = [], all = [];
      clubs.forEach((club, j) => {
        for (let s = 0; s < N.squadSeasons * 2; s++) {
          const { table } = playSeason(hash(s, 100 + j), {
            userId: club.id, rotate,
            onUser(r, team) {
              const f = mean(team.lineup.map(id => team.players.find(p => p.id === id).fitness));
              all.push(f); fitness.get(r)?.push(f);
            },
          });
          pts.push(table.find(t => t.id === club.id).pts);
        }
      });
      results[rotate] = { pts: mean(pts), all: mean(all), curve: at.map(r => `r${r} ${fmt(mean(fitness.get(r)), 0)}`).join(' ') };
    }
    add('preparo médio do XI sem mexer no time (%)', results[false].all, 'informativo', null, 1);
    add('  por rodada', results[false].curve, '', null);
    add('preparo médio do XI usando Preparo (%)', results[true].all, 'informativo', null, 1);
    add('  por rodada', results[true].curve, '', null);
    add('pontos na temporada sem mexer no time', results[false].pts, 'informativo', null, 1);
    add('pontos na temporada usando Preparo', results[true].pts, 'informativo', null, 1);
    range('ganho de pontos ao rodar o elenco', results[true].pts - results[false].pts, 0, 14);
  },
  titular() {
    const normal = arranged(middle);
    const run = team => series(N.starter, () => [copy(team), copy(normal)], { seed: 31, alternate: true });
    const neutral = run(normal);
    add('base: time igual contra igual (pontos/jogo)', neutral.pts, 'informativo', null);
    const effects = [];
    for (const [pos, label] of [['GK', 'goleiro'], ['DF', 'um defensor'], ['MF', 'um meia'], ['FW', 'um atacante']]) {
      const weak = copy(normal);
      const slot = slots(weak.formation).indexOf(pos), p = weak.players.find(x => x.id === weak.lineup[slot]);
      p.overall -= 10;
      const r = run(weak);
      effects.push(neutral.win - r.win);
      range(`${label} 10 pontos pior: queda de vitórias (pp)`, neutral.win - r.win, pos === 'GK' ? 2 : 1.5, 8);
    }
    const all = copy(normal);
    for (const id of all.lineup) all.players.find(x => x.id === id).overall -= 10;
    range('os 11 titulares 10 pontos piores: queda (pp)', neutral.win - run(all).win, 15, 32);
  },
  favorito() {
    const teams = serieA.map(t => ({ team: t, power: xiOverall(t) })), pairs = [];
    for (const a of teams) for (const b of teams) if (a !== b) pairs.push([a.team, b.team, a.power - b.power]);
    const even = pairs.filter(p => p[2] >= 0 && p[2] <= 2), clear = pairs.filter(p => p[2] >= 6);
    for (const a of ranked.slice(-8)) {
      const boosted = copy(a);
      for (const p of boosted.players) p.overall = Math.min(99, p.overall + 6);
      clear.push([boosted, ranked[2], xiOverall(boosted) - xiOverall(ranked[2])]);
    }
    const run = (list, seed) => series(N.favorite, k => [copy(list[k % list.length][0]), copy(list[k % list.length][1])], { seed });
    const e = run(even, 11), f = run(clear, 12);
    range('parelhos, em casa: % vitória', e.win, 42, 50);
    range('favorito claro (6+) em casa: % vitória', f.win, 55, 66);
    range('favorito claro (6+) em casa: % empate', f.draw, 19, 27);
    range('favorito claro (6+) em casa: % derrota', f.loss, 11, 20);
  },
  improviso() {
    const normal = arranged(middle), other = arranged(rival), roles = slots(normal.formation);
    const bench = pos => normal.players.filter(p => p.position === pos && !normal.lineup.includes(p.id)).sort((a, b) => b.overall - a.overall)[0].id;
    const gk = roles.indexOf('GK'), mf = roles.indexOf('MF'), fw = roles.indexOf('FW');
    const outfield = copy(normal);
    const mfId = outfield.lineup[mf];
    outfield.lineup[gk] = mfId; outfield.lineup[mf] = bench('MF');
    const keeperUp = copy(normal);
    const gkId = keeperUp.lineup[gk];
    keeperUp.lineup[fw] = gkId; keeperUp.lineup[gk] = bench('GK');
    let goals = 0, mvp = 0;
    const ratings = [];
    const run = (team, onMatch) => series(N.improv, () => [copy(team), copy(other)], { seed: 21, onMatch });
    const n = run(normal);
    const a = run(outfield, (m, i) => { if (m.mvpId === mfId) mvp++; ratings.push(m.sides[i].stats.find(s => s.id === mfId)?.matchRating); });
    run(keeperUp, (m, i) => { goals += m.sides[i].stats.find(s => s.id === gkId)?.goals ?? 0; });
    range('meia no gol: gols sofridos ÷ normal', a.ga / n.ga, 1.8, 3.5, 2);
    range('meia no gol: % derrotas', a.loss, 60, 90);
    range('goleiro no ataque: gols a cada 30 jogos', 30 * goals / N.improv, 0, 1, 2);
    range('meia no gol: nota média', mean(ratings.filter(Number.isFinite)), 0, 5.2, 2);
    range('meia no gol eleito o melhor (%)', 100 * mvp / N.improv, 0, 5);
  },
  preparo() {
    const normal = arranged(middle), tired = copy(normal);
    for (const p of tired.players) p.fitness = 40;
    const a = lineupPower(normal), b = lineupPower(tired);
    range('força do ataque com preparo 40 ÷ 100', b.attack / a.attack, .65, .76, 2);
    const fresh = series(N.fitness, () => [copy(normal), arranged(rival)], { seed: 41 });
    const low = series(N.fitness, () => [copy(tired), arranged(rival)], { seed: 41 });
    range('vitórias com preparo 40 ÷ com 100', low.win / fresh.win, .3, .65, 2);
  },
  tatica() {
    const make = (tactics, mine = '4-4-2', theirs = '4-4-2') => {
      const a = arranged(middle, mine), b = arranged(middle, theirs);
      Object.assign(a.tactics, tactics);
      return () => [copy(a), copy(b)];
    };
    const run = m => series(N.tactic, m, { seed: 51, alternate: true });
    const neutral = run(make({}));
    for (const [key, label] of [['stance', 'postura'], ['marking', 'marcação'], ['tempo', 'ritmo']]) {
      const results = [-1, 1].map(v => run(make({ [key]: v })));
      results.forEach((r, i) => range(`${label} ${i ? '+1' : '-1'}: efeito nas vitórias (pp, módulo)`, Math.abs(r.win - neutral.win), 2.5, 8));
      add(`${label}: -1 e +1 ambos melhores que o neutro?`, results.every(r => r.win > neutral.win) ? 'sim' : 'não', 'projeto: não', !results.every(r => r.win > neutral.win));
    }
    const forms = ['4-4-2', '4-3-3', '3-5-2'];
    const grid = forms.map(f => forms.map(g => run(make({}, f, g))));
    grid.forEach((line, i) => add(`${forms[i]} contra ${forms.join(' / ')} (% vitória)`, line.map(r => fmt(r.win, 0)).join(' / '), 'informativo', null));
    forms.forEach((f, i) => {
      const best = forms.filter((_, col) => grid.every((line, row) => row === i || grid[i][col].pts >= line[col].pts)).length;
      add(`formação ${f}: colunas em que é a melhor`, `${best} de 3`, 'projeto: não 3 de 3', best < 3);
    });
  },
  // Ganho de quem tem a característica, na mesma situação. Mesmas sementes com e sem: cada lance consome os mesmos
  // sorteios, então a diferença vem só da característica. Faltas e pênaltis ficam mais frequentes aqui só para a
  // amostra crescer (a conversão não depende da frequência).
  caracteristicas() {
    const saved = { penaltyShare: ENGINE.penaltyShare, freeKickShare: ENGINE.freeKickShare };
    const plain = team => { const t = arranged(team); for (const p of t.players) p.traits = []; return t; };
    const mine = plain(middle), theirs = plain(rival), roles = slots(mine.formation);
    const at = role => mine.lineup[roles.indexOf(role)], outfield = mine.lineup.slice(1);
    const gk = at('GK'), mf = at('MF'), fw = at('FW');
    // Roda o time A com as mudanças e junta as finalizações dos dois lados.
    const run = (changes = {}) => {
      const a = copy(mine);
      for (const [id, change] of Object.entries(changes)) Object.assign(a.players.find(p => String(p.id) === id), change);
      const R = { own: [], rival: [], games: N.trait };
      series(N.trait, () => [copy(a), copy(theirs)], { seed: 61, alternate: true, onMatch(m) {
        for (const e of attempts(m)) (attackerOf(e, m) === a.id ? R.own : R.rival).push(e);
      } });
      return R;
    };
    const give = (ids, traits, more) => Object.fromEntries(ids.map(id => [id, { traits, ...more }]));
    const conversion = (list, test) => share(list.filter(test), e => e.type === 'goal');
    const foot = e => !e.header && !e.penalty && !e.freeKick;
    const assistShare = (R, id, test) => share(R.own.filter(e => e.type === 'goal' && test(e)), e => e.assist === id);
    const open = e => !e.corner && !e.penalty && !e.freeKick, passed = e => !e.penalty && !e.freeKick;
    const saveRate = list => share(list.filter(e => !e.penalty && (e.type === 'goal' || e.type === 'save')), e => e.type === 'save');
    const penaltySaves = R => share(R.rival.filter(e => e.penalty), e => e.type === 'save');
    const gain = (name, value) => range(`${name} (pp)`, value, 2, 6);
    const base = run(), finishing = run(give(outfield, ['finishing']));
    gain('finalização: conversão com o pé', conversion(finishing.own, foot) - conversion(base.own, foot));
    const heading = run(give(outfield, ['heading']));
    gain('cabeceio: conversão de cabeça', conversion(heading.own, e => e.header) - conversion(base.own, e => e.header));
    const header = run(give([fw], ['heading']));
    const headShare = R => share(R.own.filter(e => e.header), e => shooterOf(e) === fw);
    gain('cabeceio: fatia das cabeçadas do time', headShare(header) - headShare(base));
    const headRate = R => share(R.own.filter(passed), e => e.header);
    gain('cruzamento: jogadas que viram cabeçada', headRate(run(give(outfield, ['crossing']))) - headRate(base));
    gain('cruzamento: fatia das assistências', assistShare(run(give([mf], ['crossing'])), mf, passed) - assistShare(base, mf, passed));
    for (const [trait, label] of [['passing', 'passe'], ['playmaking', 'armação']]) {
      gain(`${label}: assistências na bola rolando`, assistShare(run(give([mf], [trait])), mf, open) - assistShare(base, mf, open));
    }
    gain('reflexos: defesas no alvo', saveRate(run(give([gk], ['reflexes'])).rival) - saveRate(base.rival));
    Object.assign(ENGINE, { penaltyShare: .2, freeKickShare: .2 });
    const set = run(), finishers = run(give(outfield, ['finishing']));
    gain('finalização: conversão de falta direta', conversion(finishers.own, e => e.freeKick) - conversion(set.own, e => e.freeKick));
    gain('defesa de pênaltis: pênaltis defendidos', penaltySaves(run(give([gk], ['penalty-saving']))) - penaltySaves(set));
    const keeper70 = run(give([gk], ['penalty-saving'], { overall: 70 })), keeper80 = run(give([gk], [], { overall: 80 }));
    add('pênaltis defendidos: 70 com a característica / 80 sem', `${fmt(penaltySaves(keeper70), 1)} / ${fmt(penaltySaves(keeper80), 1)}`,
      'projeto: 70 < 80', penaltySaves(keeper70) < penaltySaves(keeper80));
    Object.assign(ENGINE, saved);
    // O overall continua mais importante: produção de um 70 com a característica ÷ a de um 80 sem.
    const per = (R, test) => R.own.filter(test).length / R.games;
    const versus = (name, id, trait, test) => {
      const a = per(run(give([id], [trait], { overall: 70 })), test), b = per(run(give([id], [], { overall: 80 })), test);
      range(`70 com ${name} ÷ 80 sem`, a / b, .5, .99, 2);
    };
    versus('finalização: gols', fw, 'finishing', e => e.type === 'goal' && shooterOf(e) === fw);
    versus('cabeceio: gols de cabeça', fw, 'heading', e => e.type === 'goal' && e.header && shooterOf(e) === fw);
    versus('cruzamento: assistências', mf, 'crossing', e => e.type === 'goal' && e.assist === mf);
    versus('passe: assistências', mf, 'passing', e => e.type === 'goal' && e.assist === mf);
    const conceded = R => R.rival.filter(e => e.type === 'goal').length / R.games;
    range('70 com reflexos ÷ 80 sem: gols sofridos', conceded(run(give([gk], ['reflexes'], { overall: 70 }))) / conceded(run(give([gk], [], { overall: 80 }))), 1.01, 1.5, 2);
    // ---------- desarme, marcação, velocidade, drible, posicionamento, saída do gol ----------
    const df = at('DF'), openOrCorner = e => !e.penalty && !e.freeKick;
    const tacklers = run(give(outfield, ['tackling']));
    range('desarme (10): finalizações do adversário a menos (%)', 100 * (1 - tacklers.rival.length / base.rival.length), 2, 6);
    const markers = run(give(outfield, ['marking']));
    gain('marcação (10): conversão do adversário a menos', conversion(base.rival, openOrCorner) - conversion(markers.rival, openOrCorner));
    const openFoot = e => open(e) && !e.header;
    for (const [id, label] of [[df, 'defensor'], [mf, 'meia'], [fw, 'atacante']]) {
      const taken = R => share(R.own.filter(openFoot), e => shooterOf(e) === id);
      gain(`velocidade: fatia dos chutes rolando (${label})`, taken(run(give([id], ['pace']))) - taken(base));
    }
    const setPieces = R => share(R.own, e => e.penalty || e.freeKick);
    gain('drible (10): lances que viram falta ou pênalti', setPieces(run(give(outfield, ['dribbling']))) - setPieces(base));
    const taken = R => share(R.own.filter(passed), e => shooterOf(e) === fw);
    gain('posicionamento (atacante): fatia das finalizações', taken(run(give([fw], ['positioning']))) - taken(base));
    const headConversion = R => conversion(R.rival, e => e.header);
    gain('posicionamento (goleiro): cabeçadas que viram gol a menos', headConversion(base) - headConversion(run(give([gk], ['positioning']))));
    const footSaves = R => saveRate(R.rival.filter(e => !e.header && !e.freeKick));
    gain('saída do gol: defesas no alvo (pé)', footSaves(run(give([gk], ['rushing-out']))) - footSaves(base));
    // Resistência: preparo que sobra ao fim dos 90 minutos (antes da recuperação), de quem jogou tudo.
    const wear = traits => {
      const a = copy(mine);
      for (const p of a.players) p.traits = traits;
      const left = [];
      for (let k = 0; k < N.trait / 5; k++) {
        const teams = [copy(a), copy(theirs)], c = { clubId: a.id, seed: hash(k, 61), round: 1, season: base.season, homeGoals: base.homeGoals, awayGoals: base.awayGoals, youthSerial: 0 };
        const m = kickoff(c, teams), ctx = context(m, teams);
        while (m.minute < 90) playMinute(c, m, ctx);
        for (const s of m.sides[0].stats) if (s.minutes === 90 && s.role !== 'GK') left.push(teams[0].players.find(p => p.id === s.id).fitness);
      }
      return mean(left);
    };
    const tired = 100 - wear([]), fresh = 100 - wear(['stamina']);
    gain('resistência: preparo a menos gasto em 90 min', tired - fresh);
    range('resistência: gasto de preparo a menos (%)', 100 * (1 - fresh / tired), 12, 15);
    // Muitos com a mesma característica não deixam o time imbatível, e o overall continua mais importante: o XI com os
    // 10 de linha com as duas, mas os 11 titulares 10 pontos piores, ainda rende menos que o XI normal sem elas.
    const both = run(give(outfield, ['tackling', 'marking']));
    range('desarme + marcação (10): gols sofridos a menos (%)', 100 * (1 - conceded(both) / conceded(base)), 3, 30);
    const worse = Object.fromEntries(mine.lineup.map((id, i) => [id, { traits: i ? ['tackling', 'marking'] : [], overall: mine.players.find(p => p.id === id).overall - 10 }]));
    const balance = R => (R.own.filter(e => e.type === 'goal').length - R.rival.filter(e => e.type === 'goal').length) / R.games;
    range('11 piores (-10) com as duas − sem: saldo de gols', balance(run(worse)) - balance(base), -3, -.01, 2);
    const keeperTraits = conceded(run(give([gk], ['positioning', 'rushing-out'], { overall: 70 })));
    range('70 posic. + saída ÷ 80 sem: gols sofridos', keeperTraits / conceded(run(give([gk], [], { overall: 80 }))), 1.01, 1.5, 2);
    versus('velocidade: gols', fw, 'pace', e => e.type === 'goal' && shooterOf(e) === fw);
  },
  notas() {
    const L = league();
    range('nota média de quem jogou', mean(L.ratings), 6.2, 6.8, 2);
    add('% de notas 9,0 ou mais', share(L.ratings, r => r >= 9), 'informativo', null);
    range('goleiro que sofreu 4+ gols: nota média', mean(L.keeper4), 0, 5.2, 2);
  },
};

sections.dinheiro = () => {
  const runs = chained().map(r => r.on), flat = i => runs.flatMap(r => r.cash[i]);
  const describe = list => `${fmt(Math.min(...list), 0)} / ${fmt(mean(list), 0)} / ${fmt(Math.max(...list), 0)}`;
  add('caixa inicial mín/média/máx (R$ mi)', describe(flat(0)), 'informativo', null);
  for (let i = 1; i <= CHAIN_SEASONS; i++) add(`  fim da temporada ${i}`, describe(flat(i)), '', null);
  range('menor caixa em 5 temporadas (R$ mi)', Math.min(...runs.map(r => r.minCash)), 0.5, 100);
  range('maior caixa em 5 temporadas (R$ mi)', Math.max(...runs.map(r => r.maxCash)), 150, 600);
  range('caixa médio final ÷ inicial', mean(flat(CHAIN_SEASONS)) / mean(flat(0)), 1, 3, 2);
  const values = base.clubs.flatMap(t => t.players.map(playerValue)).sort((a, b) => b - a);
  add('valor do catálogo: maior / 10º / mediana', `${fmt(values[0], 0)} / ${fmt(values[9], 0)} / ${fmt(values[values.length >> 1], 1)}`, 'informativo', null);
  range('maior valor do catálogo (R$ mi)', values[0], 80, 170, 0);
};
sections.mercado = () => {
  const runs = chained(), on = runs.map(r => r.on), windows = on.flatMap(r => r.windows);
  range('negócios por janela (média)', mean(windows.map(w => w.deals)), 15, 90);
  add('  menor / maior janela', `${Math.min(...windows.map(w => w.deals))} / ${Math.max(...windows.map(w => w.deals))}`, '', null);
  add('  1ª janela (elencos acima de 32)', mean(on.map(r => r.windows[0].deals)), '', null, 0);
  add('volume por janela / maior negócio (R$ mi)', `${fmt(mean(windows.map(w => w.value)), 0)} / ${fmt(Math.max(...windows.map(w => w.top)), 0)}`, 'informativo', null);
  range('menor elenco após as janelas', Math.min(...on.map(r => r.sizes[0])), MARKET.minSquad, MARKET.maxSquad, 0);
  range('maior elenco após as janelas', Math.max(...on.map(r => r.sizes[1])), MARKET.minSquad, MARKET.maxSquad, 0);
  range('menor número de goleiros', Math.min(...on.map(r => r.keepers)), 2, 8, 0);
  add('maior grupo de atacantes: 1ª janela → última', `${fmt(mean(on.map(r => r.posMax[0])), 0)} → ${fmt(mean(on.map(r => r.posMax[r.posMax.length - 1])), 0)}`, 'informativo', null);
  range('atacantes no maior elenco após 5 temporadas', Math.max(...on.map(r => r.fwMax)), 0, MARKET.cap.FW, 0);
  range('posições acima do limite após 5 temporadas', Math.max(...on.map(r => r.over)), 0, 2, 0);
  range('escalações com id fora do elenco', on.reduce((n, r) => n + r.badLineups, 0), 0, 0, 0);
  range('jovens da base além das aposentadorias', Math.max(...on.map(r => r.youth - runs[on.indexOf(r)].off.youth)), -10, 3, 0);
  const both = (key, list) => mean(list.map(r => r.after[key]));
  add('desvio da força do XI: início', mean(on.map(r => r.before.sd)), 'informativo', null);
  add('  após 5 temporadas sem / com mercado', `${fmt(both('sd', runs.map(r => r.off)))} / ${fmt(both('sd', on))}`, '', null);
  range('desvio da força: com ÷ sem mercado', both('sd', on) / both('sd', runs.map(r => r.off)), .6, 1.15, 2);
  add('5 mais fortes − 5 mais fracos: início', mean(on.map(r => r.before.gap)), 'informativo', null);
  add('  após 5 temporadas sem / com mercado', `${fmt(both('gap', runs.map(r => r.off)))} / ${fmt(both('gap', on))}`, '', null);
};
const started = Date.now();
console.log(`Simulador AppFoot · ${quick ? 'modo rápido' : 'modo completo'} · ${N.seasons} temporadas por liga`);
for (const [name, run] of Object.entries(sections)) {
  if (only && !only.includes(name)) continue;
  run();
  flush(name.toUpperCase());
}
console.log(`\nResumo: ${summary.total.ok} ok, ${summary.total.FORA} FORA, ${summary.total.info} informativas · ${fmt((Date.now() - started) / 1000, 1)} s`);
for (const line of summary.out) console.log(`  FORA  ${line}`);
