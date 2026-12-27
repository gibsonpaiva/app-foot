// Mercado de transferências: caixa, valor dos jogadores, janelas, IA e negociações do técnico.
// Os sorteios usam um fluxo próprio (c.market.seed): negociar não muda os lances das partidas.
// Dinheiro sempre em R$ milhões, com uma casa decimal.
import { arrange, available, clamp, integer, positions, random, slots } from './squad.js';
import { lineupPower } from './match.js';

export const MARKET = {
  days: 5, pageSize: 20,
  minSquad: 18, maxSquad: 32, minKeepers: 2,
  attempts: 3, // ofertas não aceitas por jogador, e idas e vindas de uma proposta recebida
  midRound: 20, // a janela do meio abre quando a rodada passa a ser esta
  discount: [0, .03, .06, .1, .15], // quanto o vendedor baixa o pedido em cada dia
  // Premiação. Sem salários, ela é a única entrada de dinheiro: valores pequenos para o caixa não disparar.
  win: { A: .4, B: .2 }, draw: { A: .15, B: .08 },
  position: { A: [20, 3], B: [8, 2] }, // [campeão, 20º]
  rich: 220, // caixa acima disso: o clube da IA gasta mais e paga ágio, e o dinheiro volta a circular
  // Equilíbrio dos elencos da IA: `target` é o que o clube procura ter; acima de `cap` ele não acumula e vende.
  // O catálogo tem em média 3,8 goleiros, 9,9 defensores, 9,3 meias e 8,1 atacantes por clube: os limites
  // ficam um pouco acima disso, para o excesso ter para onde ir.
  target: { GK: 3, DF: 9, MF: 9, FW: 7 }, cap: { GK: 5, DF: 12, MF: 12, FW: 9 },
};
// Elenco mínimo por posição que a IA preserva ao vender, e o que um clube aceita perder para o técnico.
const aiFloor = { GK: 2, DF: 5, MF: 5, FW: 3 };
const userFloor = { GK: 2, DF: 4, MF: 3, FW: 2 };

const round1 = v => Math.round(v * 10) / 10;
const brl = v => `R$ ${v.toFixed(1).replace('.', ',')} mi`;
const mean = list => list.reduce((s, v) => s + v, 0) / Math.max(1, list.length);
const clubById = (c, id) => c.clubs.find(t => t.id === id);
const userClub = c => clubById(c, c.clubId);
const count = (team, position) => team.players.reduce((n, p) => n + (p.position === position ? 1 : 0), 0);

// ---------- valor ----------
const ageFactor = [.92, .82, .7, .58, .46, .35, .26, .2]; // 29 a 36 anos
const positionFactor = { GK: .85, DF: .92, MF: 1, FW: 1.08 };
const expectedInvolvement = { GK: 0, DF: .07, MF: .22, FW: .45 }; // gols + 0,7 × assistências por 90 min
function performance(position, minutes, goals, assists, average, recent, games) {
  const confidence = Math.min(1, (games ?? 0) / 8);
  const note = average == null ? 6.4 : recent?.length ? .4 * average + .6 * mean(recent) / 10 : average;
  const rating = clamp((note - 6.4) * .25, -.2, .3) * confidence;
  const involvement = (goals + .7 * assists) * 90 / Math.max(900, minutes);
  const attack = position === 'GK' ? 0 : clamp((involvement - expectedInvolvement[position]) * .35, -.05, .2) * confidence;
  return (1 + rating + attack) * (.92 + .14 * Math.min(1, minutes / 1200));
}
// Momento: a temporada atual ganha peso com os minutos; até lá vale a última encerrada.
function momentum(p) {
  const last = p.seasons?.[p.seasons.length - 1]; // [ano, overall, jogos, minutos, gols, média, avaliados]
  const before = last ? performance(p.position, last[3], last[4], 0, last[5], null, last[6]) : 1;
  if (!(p.minutes > 0)) return before;
  const now = performance(p.position, p.minutes, p.goals ?? 0, p.assists ?? 0, p.averageMatchRating, p.recentRatings, p.ratedGames);
  const weight = Math.min(1, p.minutes / 900);
  return before * (1 - weight) + now * weight;
}
export function playerValue(p) {
  const base = 85 * Math.exp(.23 * (p.overall - 80));
  const age = p.position === 'GK' && p.age > 28 ? Math.max(28, p.age - 2) : p.age;
  const years = age <= 21 ? 1.25 : age <= 24 ? 1.15 : age <= 27 ? 1.05 : age <= 28 ? 1 : ageFactor[age - 29] ?? .13;
  const promise = p.age <= 25 ? 1 + Math.min(.7, .07 * Math.max(0, (p.potential ?? p.overall) - p.overall)) : 1;
  let value = base * years * promise * positionFactor[p.position] * momentum(p);
  if (value > 100) value = 100 + (value - 100) * .3;
  return clamp(round1(value), .2, 150);
}

// ---------- caixa e premiação ----------
// R$ 20 mi num elenco de força 64 até cerca de R$ 200 mi num de força 79 (média dos 14 melhores).
function initialCash(team) {
  const best = team.players.map(p => p.overall).sort((a, b) => b - a).slice(0, 14);
  return round1(clamp(20 * 10 ** ((mean(best) - 64) / 15), 15, 220));
}
export function ensureMarket(c) {
  for (const team of c.clubs) if (!Number.isFinite(team.cash)) team.cash = initialCash(team);
  c.transfers ??= [];
  return c;
}
export function cashOf(c, clubId = c.clubId) {
  const team = clubById(c, clubId);
  if (!team) return 0;
  return Number.isFinite(team.cash) ? team.cash : initialCash(team);
}
function credit(team, amount) { team.cash = round1(team.cash + amount); }
export function payRound(c, matches) {
  ensureMarket(c);
  for (const m of matches) {
    const [h, a] = m.score;
    const home = clubById(c, m.home), away = clubById(c, m.away), div = m.division ?? home.division;
    if (h === a) { credit(home, MARKET.draw[div]); credit(away, MARKET.draw[div]); }
    else credit(h > a ? home : away, MARKET.win[div]);
  }
}
export function paySeason(c, tables) {
  ensureMarket(c);
  for (const div of ['A', 'B']) {
    const [top, bottom] = MARKET.position[div], rows = tables[div];
    rows.forEach((row, i) => credit(clubById(c, row.id), round1(top - (top - bottom) * i / Math.max(1, rows.length - 1))));
  }
}

// ---------- consultas ----------
export function marketState(c) {
  const w = c.market?.window;
  return w ? { day: w.day, days: MARKET.days, kind: w.kind } : null;
}
export function nextWindowText(c) {
  const w = c.market?.window;
  if (w) return `Janela aberta · dia ${w.day} de ${MARKET.days}.`;
  if (c.needsClub) return 'A janela abre depois que você escolher o novo clube.';
  if (c.round < MARKET.midRound) return 'A janela abre depois da rodada 19.';
  return 'A próxima janela abre no início da próxima temporada.';
}
export function findPlayer(c, playerId) {
  for (const club of c.clubs) {
    const player = club.players.find(p => p.id === playerId);
    if (player) return { player, club };
  }
  return null;
}
export function searchPlayers(c, filters = {}, page = 1) {
  const { pos, minOverall, maxAge, maxPrice, clubId } = filters;
  const set = v => v !== null && v !== undefined && v !== '';
  const rows = [];
  for (const team of c.clubs) {
    if (team.id === c.clubId || (clubId && team.id !== clubId)) continue;
    for (const p of team.players) {
      if (pos && p.position !== pos) continue;
      if (set(minOverall) && p.overall < Number(minOverall)) continue;
      if (set(maxAge) && p.age > Number(maxAge)) continue;
      const value = playerValue(p);
      if (set(maxPrice) && value > Number(maxPrice)) continue;
      rows.push({ playerId: p.id, clubId: team.id, value, overall: p.overall });
    }
  }
  rows.sort((a, b) => b.overall - a.overall || b.value - a.value || String(a.playerId).localeCompare(String(b.playerId)));
  const total = rows.length, pages = Math.max(1, Math.ceil(total / MARKET.pageSize));
  const current = clamp(Math.trunc(Number(page)) || 1, 1, pages);
  return { total, pages, page: current, rows: rows.slice((current - 1) * MARKET.pageSize, current * MARKET.pageSize)
    .map(({ playerId, clubId, value }) => ({ playerId, clubId, value })) };
}
export function history(c) {
  return (c.transfers ?? []).filter(t => t.season >= c.season - 1).reverse().map(t => ({ ...t }));
}
const publicOffer = ({ id, playerId, buyerId, amount }) => ({ id, playerId, buyerId, amount });
export function offers(c) {
  return (c.market?.window?.offers ?? []).map(publicOffer);
}
const talkWith = (c, playerId, clubId) => {
  const talk = c.market?.window?.talks[playerId];
  return talk?.clubId === clubId ? talk : null;
};
export function negotiation(c, playerId) {
  const found = findPlayer(c, playerId);
  if (!c.market?.window || !found || found.club.id === c.clubId) return { attemptsLeft: 0, counter: null, closed: true };
  const talk = talkWith(c, playerId, found.club.id);
  const used = talk?.used ?? 0, counter = talk?.counter ?? null;
  return { attemptsLeft: MARKET.attempts - used, counter, closed: used >= MARKET.attempts && counter === null };
}

// ---------- regras de elenco ----------
// Limites que valem para qualquer venda. Devolve o motivo ou null.
function saleBlock(team, player) {
  if (team.players.length - 1 < MARKET.minSquad) return `${team.name} ficaria com menos de ${MARKET.minSquad} jogadores.`;
  const keeper = player.position === 'GK';
  if (keeper && count(team, 'GK') - 1 < MARKET.minKeepers) return `${team.name} ficaria com menos de ${MARKET.minKeepers} goleiros.`;
  const rest = team.players.filter(p => p !== player && available(p));
  if (rest.length < 11 || (keeper && !rest.some(p => p.position === 'GK'))) return `${team.name} ficaria sem 11 jogadores aptos.`;
  return null;
}
const keepsFloor = (team, player, floor) => count(team, player.position) - 1 >= floor[player.position];
const fullSquad = `Elenco cheio: o limite é de ${MARKET.maxSquad} jogadores.`;

// Depois de cada transferência nenhuma escalação pode citar quem saiu. A do técnico só ganha
// um substituto na vaga aberta; os demais titulares ficam como estavam.
function refreshClub(c, team) {
  const fit = team.players.filter(available);
  if (team.id !== c.clubId) team.lineup = arrange(fit, team.formation);
  else {
    const owned = new Set(team.players.map(p => p.id));
    if (team.lineup.some(id => !owned.has(id))) {
      team.lineup = arrange(fit, team.formation, team.lineup.map(id => owned.has(id) ? id : null));
    }
  }
  team.teamStrength = lineupPower(team);
}
function transfer(c, player, from, to, value) {
  const w = c.market.window;
  from.players.splice(from.players.indexOf(player), 1);
  to.players.push(player); // o mesmo objeto: estatísticas, suspensão, lesão e preparo vão junto
  credit(from, value);
  credit(to, -value);
  delete player.forSale;
  w.moved.push(player.id);
  delete w.talks[player.id];
  w.offers = w.offers.filter(o => o.playerId !== player.id);
  const record = { season: c.season, kind: w.kind, day: w.day, playerId: player.id, name: player.name, fromId: from.id, toId: to.id, value };
  c.transfers.push(record);
  refreshClub(c, from);
  refreshClub(c, to);
  return record;
}

// ---------- preços e IA ----------
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}
const rankOf = (team, player) => team.players.reduce((n, p) => n + (p.overall > player.overall ? 1 : 0), 0);
// Pedido do vendedor: os principais jogadores custam mais caro; o desconto cresce com os dias.
function asking(c, team, player) {
  const w = c.market.window, rank = rankOf(team, player);
  const importance = team.players.length > MARKET.maxSquad && rank >= 24 ? .85
    : rank < 3 ? 1.4 : rank < 11 ? 1.2 : rank < 18 ? 1.08 : 1;
  const mood = .95 + .1 * hash(`${w.salt}|${player.id}`);
  return Math.max(.2, round1(playerValue(player) * importance * mood * (1 - MARKET.discount[w.day - 1])));
}
const pick = (c, list) => list[integer(c.market, 0, list.length - 1)];
function shuffled(c, list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = integer(c.market, 0, i);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
// Titulares "no papel" (melhores por posição no esquema do clube), sem olhar lesão.
function paperXI(team) {
  const roles = slots(team.formation);
  return Object.fromEntries(positions.map(position => [position, team.players.filter(p => p.position === position)
    .map(p => p.overall).sort((a, b) => b - a).slice(0, roles.filter(r => r === position).length)]));
}
const xiLevel = team => mean(Object.values(paperXI(team)).flat());
// Quem menos faz falta num elenco (promessas valem mais que o overall atual). Sai primeiro de onde sobra gente.
function surplusOf(c, team, fits = () => true) {
  const worth = p => p.overall + Math.max(0, p.potential - p.overall) * (p.age <= 23 ? .6 : .2)
    - (count(team, p.position) > MARKET.target[p.position] ? 8 : 0);
  const list = team.players.filter(p => !c.market.window.moved.includes(p.id) && fits(p)).sort((a, b) => worth(a) - worth(b));
  return list.find(p => !saleBlock(team, p) && keepsFloor(team, p, aiFloor)) ?? list.find(p => !saleBlock(team, p));
}
// Há vaga para mais um desta posição sem passar do limite.
const hasRoom = (team, position) => count(team, position) < MARKET.cap[position];
// Sobra sai barata e nunca leva mais que um quinto do caixa de quem recebe.
const surplusPrice = (player, buyer) => round1(Math.max(0, Math.min(playerValue(player) * .5, buyer.cash * .2)));
// Excesso acima do limite: sai para um clube com vaga, por preço baixo (ou de graça).
function sellSurplus(c, seller, clubs, fits) {
  const player = surplusOf(c, seller, fits);
  if (!player) return;
  const buyers = clubs.filter(t => t !== seller && t.players.length < MARKET.maxSquad && hasRoom(t, player.position));
  if (!buyers.length) return;
  // Vai de preferência para quem está precisando da posição e tem um time do nível do jogador.
  const fitness = new Map(buyers.map(t => [t, Math.abs(xiLevel(t) - player.overall) + t.players.length * .2
    + 2 * (count(t, player.position) - MARKET.target[player.position])]));
  buyers.sort((a, b) => fitness.get(a) - fitness.get(b));
  const buyer = pick(c, buyers.slice(0, 3));
  transfer(c, player, seller, buyer, surplusPrice(player, buyer));
}
// Reforço: ataca a posição titular mais fraca, sem levar os três melhores de ninguém. Com o elenco
// cheio, a sobra vai para o vendedor no mesmo negócio: os dois terminam dentro do limite.
function reinforce(c, buyer, clubs) {
  const w = c.market.window;
  if (buyer.players.length > MARKET.maxSquad) return;
  const rich = buyer.cash > MARKET.rich;
  const budget = buyer.cash * .7, xi = paperXI(buyer), level = mean(Object.values(xi).flat());
  let position = 'MF', weakest = 0, worst = -Infinity;
  for (const role of positions) {
    const low = xi[role].length ? Math.min(...xi[role]) : 0;
    // Pesa o que falta: cada jogador abaixo do desejado vale 3 pontos, e cada um acima desconta 3.
    const gap = level - low + 3 * (MARKET.target[role] - count(buyer, role)) + random(c.market) * 4;
    if (gap > worst) { worst = gap; position = role; weakest = low; }
  }
  // No limite da posição, o craque só entra se o pior dela for junto para o vendedor (troca). Com o elenco
  // cheio, vai uma sobra qualquer. Assim ninguém acumula jogadores numa posição.
  let surplus = null;
  if (!hasRoom(buyer, position)) {
    surplus = surplusOf(c, buyer, p => p.position === position);
    if (!surplus) return;
  } else if (buyer.players.length === MARKET.maxSquad) {
    surplus = surplusOf(c, buyer);
    if (!surplus) return;
  }
  // Quem trocou de clube nesta temporada ou na passada não é comprado de novo pela IA.
  const recent = new Set([...w.moved, ...c.transfers.map(t => t.playerId)]);
  const options = [];
  for (const seller of clubs) {
    if (seller === buyer || (w.sells[seller.id] ?? 0) >= 3 || (rich && seller.cash >= buyer.cash * .7)) continue;
    for (const p of seller.players) {
      if (p.position !== position || p.overall < weakest + (rich ? 1 : 2) || p.overall > level + (rich ? 8 : 4) || p.age > 33 ||
          recent.has(p.id) || (!rich && rankOf(seller, p) < 3) || saleBlock(seller, p) || !keepsFloor(seller, p, aiFloor) ||
          (surplus && surplus.position !== position && !hasRoom(seller, surplus.position))) continue;
      const price = round1(asking(c, seller, p) * (rich ? 1.15 : 1));
      if (price > budget) continue;
      const promise = p.age <= 23 ? (p.potential - p.overall) * .4 : 0;
      const thrift = rich ? 0 : 4 * price / budget;
      options.push({ player: p, seller, price, score: p.overall + promise - thrift + random(c.market) * 3 });
    }
  }
  if (!options.length) return;
  const best = options.reduce((a, b) => b.score > a.score ? b : a);
  transfer(c, best.player, best.seller, buyer, best.price);
  if (surplus) transfer(c, surplus, buyer, best.seller, surplusPrice(surplus, best.seller));
  w.buys[buyer.id] = (w.buys[buyer.id] ?? 0) + 1;
  w.sells[best.seller.id] = (w.sells[best.seller.id] ?? 0) + 1;
}
function aiDay(c) {
  const w = c.market.window;
  const clubs = shuffled(c, c.clubs.filter(t => t.id !== c.clubId));
  const daysLeft = MARKET.days - w.day + 1;
  for (const seller of clubs) {
    for (let k = Math.ceil((seller.players.length - MARKET.maxSquad) / daysLeft); k > 0; k--) sellSurplus(c, seller, clubs);
  }
  // Posição acima do limite: vende um por dia até voltar ao normal.
  for (const seller of clubs) {
    for (const role of positions) {
      // Divide o excesso pelos dias que faltam, para resolver dentro da própria janela.
      for (let k = Math.ceil((count(seller, role) - MARKET.cap[role]) / daysLeft); k > 0; k--) sellSurplus(c, seller, clubs, p => p.position === role);
    }
  }
  for (const buyer of clubs) {
    const rich = buyer.cash > MARKET.rich;
    if ((w.buys[buyer.id] ?? 0) < 3 && random(c.market) < (rich ? .55 : .11)) reinforce(c, buyer, clubs);
  }
}
// No máximo uma proposta por dia pelos jogadores do técnico, com preferência pelos que estão à venda.
function incoming(c) {
  const mine = userClub(c), w = c.market.window;
  if (!mine) return [];
  const eligible = mine.players.filter(p => !w.moved.includes(p.id) && !saleBlock(mine, p));
  const listed = eligible.filter(p => p.forSale != null && p.forSale <= playerValue(p) * 1.4);
  const chance = random(c.market);
  let player;
  if (listed.length && chance < .85) player = pick(c, listed);
  else if (random(c.market) < .35) {
    const pool = eligible.filter(p => !listed.includes(p)).sort((a, b) => b.overall - a.overall).slice(0, 18);
    if (pool.length) player = pick(c, pool);
  }
  if (!player) return [];
  const value = playerValue(player), price = player.forSale;
  let amount, limit;
  if (price != null) {
    amount = price <= value * 1.05 ? price : Math.min(price, value * (.9 + random(c.market) * .2));
    limit = price <= value * 1.4 ? Math.max(price, value * (1.05 + random(c.market) * .2)) : value * (1.1 + random(c.market) * .25);
  } else {
    amount = value * (.9 + random(c.market) * .25);
    limit = value * (1.2 + random(c.market) * .3);
  }
  amount = round1(Math.max(.1, amount));
  const room = c.clubs.filter(t => t !== mine && t.players.length < MARKET.maxSquad && t.cash >= amount && hasRoom(t, player.position));
  const keen = room.filter(t => Math.abs(player.overall - xiLevel(t)) <= 5); // clubes do nível do jogador
  if (!room.length) return [];
  const buyer = pick(c, keen.length ? keen : room);
  return [{ id: `o${++c.market.serial}`, playerId: player.id, buyerId: buyer.id, amount,
    max: round1(Math.max(amount, Math.min(limit, buyer.cash))), rounds: 0 }];
}

// ---------- janela ----------
export function openWindow(c, kind) {
  if (c.needsClub || c.live || c.round > 38 || c.market?.window) return c;
  ensureMarket(c);
  // Semente derivada uma única vez, sem consumir o gerador das partidas.
  c.market ??= { seed: Math.imul((c.seed >>> 0) ^ 0x5bd1e995, 2654435761) >>> 0, serial: 0, window: null };
  c.transfers = c.transfers.filter(t => t.season >= c.season - 1);
  for (const team of c.clubs) if (team.id !== c.clubId) for (const p of team.players) delete p.forSale;
  c.market.window = { season: c.season, kind, day: 1, salt: integer(c.market, 0, 1e9),
    offers: [], talks: {}, moved: [], buys: {}, sells: {} };
  c.market.window.offers = incoming(c);
  return c;
}
function requireOpen(c) {
  if (c.needsClub) throw new Error('Escolha seu novo clube da Série A.');
  if (c.round === 39) throw new Error('A temporada terminou.');
  if (c.live) throw new Error('Há uma partida em andamento.');
  if (!c.market?.window) throw new Error(`A janela de transferências está fechada. ${nextWindowText(c)}`);
  ensureMarket(c);
  return c.market.window;
}
// Resolve o dia atual entre os clubes da IA. No último, a janela fecha.
function endDay(c) {
  const w = c.market.window, before = c.transfers.length;
  w.offers = []; // propostas não respondidas expiram
  aiDay(c);
  const transfers = c.transfers.slice(before).map(t => ({ ...t }));
  if (w.day >= MARKET.days) c.market.window = null;
  else w.day++;
  return transfers;
}
export function advanceDay(c) {
  requireOpen(c);
  const transfers = endDay(c), w = c.market.window;
  if (!w) return { day: null, closed: true, transfers, offers: [] };
  w.offers = incoming(c);
  return { day: w.day, closed: false, transfers, offers: w.offers.map(publicOffer) };
}
export function closeWindow(c) {
  const transfers = [];
  if (c.market?.window) {
    ensureMarket(c);
    while (c.market.window) transfers.push(...endDay(c));
    c.market.closes = (c.market.closes ?? 0) + 1; // o save local regrava todos os clubes
  }
  return { day: null, closed: true, transfers, offers: [] };
}

// ---------- ações do técnico ----------
function amountOf(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Informe um valor em R$ milhões, maior que zero.');
  return Math.max(.1, round1(amount));
}
export function makeOffer(c, playerId, amount) {
  const w = requireOpen(c);
  const found = findPlayer(c, playerId);
  if (!found) throw new Error('Jogador não encontrado.');
  const { player, club: seller } = found, mine = userClub(c);
  if (seller === mine) throw new Error('Esse jogador já é seu.');
  const value = amountOf(amount);
  let talk = talkWith(c, playerId, seller.id);
  const reply = (status, message) => ({ status, counter: status === 'accepted' || status === 'closed' ? null : talk?.counter ?? null,
    attemptsLeft: MARKET.attempts - (talk?.used ?? 0), message });
  const shut = () => reply('closed', `${seller.name} não negocia mais ${player.name} nesta janela.`);
  if (talk && talk.used >= MARKET.attempts && talk.counter === null) return shut();
  if (mine.players.length >= MARKET.maxSquad) throw new Error(`${fullSquad} Venda alguém antes de contratar.`);
  if (value > mine.cash) throw new Error(`Caixa insuficiente: você tem ${brl(mine.cash)}.`);
  const block = saleBlock(seller, player);
  if (block) throw new Error(block);
  talk ??= w.talks[playerId] = { clubId: seller.id, used: 0, counter: null };
  if (!keepsFloor(seller, player, userFloor)) {
    Object.assign(talk, { used: MARKET.attempts, counter: null });
    return reply('closed', `${seller.name} não vende ${player.name}: ficaria sem opções na posição.`);
  }
  const price = asking(c, seller, player);
  if (value >= (talk.counter === null ? price : Math.min(talk.counter, price))) {
    const used = talk.used;
    transfer(c, player, seller, mine, value);
    return { status: 'accepted', counter: null, attemptsLeft: MARKET.attempts - used,
      message: `Negócio fechado: ${player.name} chega do ${seller.name} por ${brl(value)}.` };
  }
  if (talk.used >= MARKET.attempts) return reply('rejected', `${seller.name} mantém o pedido de ${brl(talk.counter)}.`);
  talk.used++;
  if (value >= price * .68) { // oferecer o valor de mercado sempre rende ao menos uma contraproposta
    talk.counter = talk.counter === null ? price : Math.min(talk.counter, price);
    return reply('countered', `${seller.name} pede ${brl(talk.counter)}.${talk.used >= MARKET.attempts ? ' É a última palavra.' : ''}`);
  }
  const over = talk.used >= MARKET.attempts && talk.counter === null;
  return reply('rejected', `${seller.name} recusou a oferta.${over ? ' Não negocia mais este jogador nesta janela.' : ''}`);
}
export function setForSale(c, playerId, price) {
  requireOpen(c);
  const player = userClub(c).players.find(p => p.id === playerId);
  if (!player) throw new Error('Jogador não encontrado no seu elenco.');
  if (price === null || price === undefined || price === '') {
    delete player.forSale;
    return null;
  }
  return player.forSale = amountOf(price);
}
export function respondOffer(c, offerId, action, amount) {
  const w = requireOpen(c);
  const offer = w.offers.find(o => String(o.id) === String(offerId));
  if (!offer) throw new Error('Esta proposta não está mais disponível.');
  if (!['accept', 'reject', 'counter'].includes(action)) throw new Error('Resposta desconhecida.');
  const mine = userClub(c), buyer = clubById(c, offer.buyerId);
  const player = mine.players.find(p => p.id === offer.playerId);
  if (!player) throw new Error('Jogador não encontrado no seu elenco.');
  const drop = () => { w.offers = w.offers.filter(o => o !== offer); };
  const sell = value => {
    const block = saleBlock(mine, player);
    if (block) throw new Error(block);
    if (buyer.players.length >= MARKET.maxSquad) throw new Error(`${buyer.name} não tem mais vaga no elenco.`);
    if (value > buyer.cash) throw new Error(`${buyer.name} não tem caixa para isso.`);
    const deal = publicOffer({ ...offer, amount: value });
    transfer(c, player, mine, buyer, value);
    return { status: 'accepted', offer: deal, message: `${player.name} foi vendido ao ${buyer.name} por ${brl(value)}.` };
  };
  if (action === 'accept') return sell(offer.amount);
  if (action === 'reject') {
    drop();
    return { status: 'rejected', offer: null, message: `Proposta do ${buyer.name} recusada.` };
  }
  const wanted = amountOf(amount);
  if (wanted <= offer.max) return sell(wanted);
  offer.rounds++;
  if (offer.rounds < MARKET.attempts && wanted <= offer.max * 1.25) {
    const next = round1(Math.min(offer.max, Math.max(offer.amount, (offer.amount + wanted) / 2)));
    const raised = next > offer.amount;
    offer.amount = next;
    return { status: 'countered', offer: publicOffer(offer),
      message: raised ? `${buyer.name} subiu a proposta para ${brl(next)}.` : `${buyer.name} não passa de ${brl(next)}.` };
  }
  drop();
  return { status: 'rejected', offer: null, message: `${buyer.name} desistiu do negócio.` };
}
