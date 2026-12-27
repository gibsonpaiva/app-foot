// Gera scripts/sim/reference.json: os números reais do Brasileirão Série A usados como meta pelo simulador.
// Rodar só quando quiser atualizar as metas: node scripts/sim/reference.mjs   (precisa de internet)
// Com arquivos já baixados: node scripts/sim/reference.mjs --dir=/caminho
// Fonte: Adão Duque, Dataset do Campeonato Brasileiro de Futebol (CC BY 4.0).
// Não faz parte do jogo: o app não acessa a rede por causa disto.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const SEASONS = ['2023', '2024', '2025'];
const SOURCE = 'https://github.com/adaoduque/Brasileirao_Dataset';
const RAW = 'https://raw.githubusercontent.com/adaoduque/Brasileirao_Dataset/master';
const dir = process.argv.find(a => a.startsWith('--dir='))?.slice(6);

function parse(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field.replace(/\r$/, '')); rows.push(row); row = []; field = ''; }
    else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const head = rows.shift();
  return rows.filter(r => r.length === head.length).map(r => Object.fromEntries(head.map((k, i) => [k, r[i]])));
}
async function load(name) {
  const file = `${dir ? '' : 'campeonato-brasileiro-'}${name}.csv`;
  if (dir) return parse(await readFile(join(dir, file), 'utf8'));
  const response = await fetch(`${RAW}/${file}`);
  if (!response.ok) throw new Error(`Falha ao baixar ${file}: HTTP ${response.status}`);
  return parse(await response.text());
}
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) ** 2))); };
const pct = (n, d) => 100 * n / d;

const [full, goals, cards, stats, reports] = await Promise.all(
  ['full', 'gols', 'cartoes', 'estatisticas-full', 'sumulas'].map(load));

function season(year) {
  const matches = full.filter(r => r.data.endsWith(`/${year}`))
    .map(r => ({ id: r.ID, home: r.mandante, away: r.visitante, h: Number(r.mandante_Placar), a: Number(r.visitante_Placar) }));
  if (matches.length !== 380) throw new Error(`${year}: esperados 380 jogos, vieram ${matches.length}`);
  const ids = new Set(matches.map(m => m.id)), n = matches.length;
  const of = rows => rows.filter(r => ids.has(r.partida_id));

  const table = new Map();
  for (const m of matches) {
    for (const [team, gf, ga] of [[m.home, m.h, m.a], [m.away, m.a, m.h]]) {
      const t = table.get(team) ?? table.set(team, { team, pts: 0, w: 0, gd: 0, gf: 0 }).get(team);
      t.pts += gf > ga ? 3 : gf === ga ? 1 : 0; t.w += gf > ga; t.gd += gf - ga; t.gf += gf;
    }
  }
  const ranking = [...table.values()].sort((a, b) => b.pts - a.pts || b.w - a.w || b.gd - a.gd || b.gf - a.gf);
  const top = new Set(ranking.slice(0, 6).map(t => t.team)), bottom = new Set(ranking.slice(-6).map(t => t.team));
  const clash = matches.filter(m => top.has(m.home) && bottom.has(m.away));
  const score = (x, y) => matches.filter(m => (m.h === x && m.a === y) || (m.h === y && m.a === x)).length;

  const g = of(goals);
  const minute = r => Number(String(r.minuto).split('+')[0]);
  const scorers = new Map();
  for (const r of g) if (r.tipo_de_gol !== 'Gol Contra') scorers.set(`${r.atleta}|${r.clube}`, (scorers.get(`${r.atleta}|${r.clube}`) ?? 0) + 1);
  const scoring = [...scorers.values()].sort((a, b) => b - a);

  const card = of(cards).filter(r => r.minuto !== ''); // sem minuto: punição aplicada depois do jogo
  const yellow = card.filter(r => r.cartao === 'Amarelo'), placed = yellow.filter(r => r.posicao);
  // 2025 quase não traz a posição do atleta: só conta a temporada com pelo menos 80% preenchido.
  const byPos = p => placed.length >= .8 * yellow.length ? pct(placed.filter(r => r.posicao === p).length, placed.length) : null;

  const s = of(stats), num = v => Number(String(v).replace('%', ''));
  const shots = s.map(r => num(r.chutes)), target = s.map(r => num(r.chutes_no_alvo));
  const homeIds = new Map(matches.map(m => [m.id, m.home]));
  const possession = s.filter(r => r.posse_de_bola && r.posse_de_bola !== 'None' && r.clube === homeIds.get(r.partida_id)).map(r => num(r.posse_de_bola));

  const subs = of(reports).map(r => Number(r.substituicoes)).filter(Number.isFinite);

  return {
    gols_mandante: mean(matches.map(m => m.h)),
    gols_visitante: mean(matches.map(m => m.a)),
    pct_vitoria_mandante: pct(matches.filter(m => m.h > m.a).length, n),
    pct_empate: pct(matches.filter(m => m.h === m.a).length, n),
    pct_0x0: pct(score(0, 0), n),
    pct_1x0: pct(score(1, 0), n),
    pct_1x1: pct(score(1, 1), n),
    pct_2x0: pct(score(2, 0), n),
    pct_2x1: pct(score(2, 1), n),
    pct_4_gols_ou_mais: pct(matches.filter(m => m.h + m.a >= 4).length, n),
    pct_gols_2tempo: pct(g.filter(r => minute(r) > 45).length, g.length),
    pct_gols_ultimos_15: pct(g.filter(r => minute(r) > 75).length, g.length),
    artilheiro: scoring[0],
    artilheiro_10: scoring[9],
    pontos_campeao: ranking[0].pts,
    pontos_lanterna: ranking[19].pts,
    desvio_pontos: sd(ranking.map(t => t.pts)),
    top6_casa_vitoria: pct(clash.filter(m => m.h > m.a).length, clash.length),
    top6_casa_empate: pct(clash.filter(m => m.h === m.a).length, clash.length),
    top6_casa_derrota: pct(clash.filter(m => m.h < m.a).length, clash.length),
    chutes_por_time: mean(shots),
    chutes_no_alvo_por_time: mean(target),
    pct_conversao: pct(matches.reduce((t, m) => t + m.h + m.a, 0), shots.reduce((a, b) => a + b, 0)),
    posse_mandante: mean(possession),
    desvio_posse: sd(possession),
    amarelos_por_jogo: yellow.length / n,
    vermelhos_por_jogo: card.filter(r => r.cartao === 'Vermelho').length / n,
    pct_amarelos_goleiro: byPos('Goleiro'),
    pct_amarelos_defensor: byPos('Zagueiro'),
    pct_amarelos_meia: byPos('Meio-campo'),
    pct_amarelos_atacante: byPos('Atacante'),
    substituicoes_por_time: mean(subs) / 2,
    escanteios_por_time: mean(s.filter(r => r.escanteios !== '' && r.escanteios !== 'None').map(r => num(r.escanteios))),
    pct_gols_penalti: pct(g.filter(r => r.tipo_de_gol === 'Penalty').length, g.length),
    pct_gols_contra: pct(g.filter(r => r.tipo_de_gol === 'Gol Contra').length, g.length),
  };
}

// Folga somada à faixa observada nas três temporadas (mesma unidade da métrica).
const slack = {
  gols_mandante: .08, gols_visitante: .08, pct_vitoria_mandante: 2, pct_empate: 2, pct_0x0: 1.5, pct_1x0: 2, pct_1x1: 2,
  pct_2x0: 1.5, pct_2x1: 1.5, pct_4_gols_ou_mais: 2, pct_gols_2tempo: 2, pct_gols_ultimos_15: 2, artilheiro: 2, artilheiro_10: 1,
  pontos_campeao: 3, pontos_lanterna: 4, desvio_pontos: 1.5, top6_casa_vitoria: 6, top6_casa_empate: 6, top6_casa_derrota: 6,
  chutes_por_time: .7, chutes_no_alvo_por_time: .4, pct_conversao: .7, posse_mandante: 1.5, desvio_posse: 1.5,
  amarelos_por_jogo: .25, vermelhos_por_jogo: .04, pct_amarelos_goleiro: 1.5, pct_amarelos_defensor: 3,
  pct_amarelos_meia: 3, pct_amarelos_atacante: 3, substituicoes_por_time: .15,
  escanteios_por_time: .5, pct_gols_penalti: 1.5, pct_gols_contra: 1,
};

const bySeason = Object.fromEntries(SEASONS.map(y => [y, season(y)]));
const round = v => Math.round(v * 1000) / 1000;
const metrics = Object.fromEntries(Object.keys(slack).map(key => {
  const values = SEASONS.map(y => bySeason[y][key]).filter(v => v !== null);
  return [key, {
    valor: round(mean(values)), min: round(Math.min(...values) - slack[key]), max: round(Math.max(...values) + slack[key]),
    temporadas: Object.fromEntries(SEASONS.map(y => [y, bySeason[y][key] === null ? null : round(bySeason[y][key])])),
  }];
}));

await writeFile(new URL('reference.json', import.meta.url), JSON.stringify({
  fonte: 'Adão Duque, Dataset do Campeonato Brasileiro de Futebol', url: SOURCE, licenca: 'CC BY 4.0',
  competicao: 'Campeonato Brasileiro, Série A', temporadas: SEASONS, coletadoEm: new Date().toISOString().slice(0, 10), metricas: metrics,
}, null, 1) + '\n');

console.log(['métrica'.padEnd(26), ...SEASONS.map(y => y.padStart(8)), 'média'.padStart(8), '   faixa aceita'].join(''));
for (const [key, m] of Object.entries(metrics)) {
  console.log([key.padEnd(26), ...SEASONS.map(y => (m.temporadas[y]?.toFixed(2) ?? '-').padStart(8)), m.valor.toFixed(2).padStart(8), `   ${m.min.toFixed(2)} a ${m.max.toFixed(2)}`].join(''));
}
