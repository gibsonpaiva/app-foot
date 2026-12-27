import { available, slots } from './squad.js';

// A ordem dos titulares desempata. Não há consulta ao banco para preencher vagas.
function starters(team) {
  const xi = team.lineup.map(id => team.players.find(p => p.id === id));
  if (xi.length !== 11 || new Set(team.lineup).size !== 11 || xi.some(p => !p)) {
    throw new Error('Confira os onze titulares em Elenco ou use Escalação automática.');
  }
  return xi;
}
export function requireReadyXI(team) {
  const missing = starters(team).filter(p => !available(p));
  if (missing.length) throw new Error(`Titular indisponível: ${missing.map(p => p.name).join(', ')}. Faça a troca em Elenco antes de jogar.`);
}

// Para cada conjunto de titulares já usados, a próxima vaga é a mesma. Guardar o
// melhor restante limita a busca a 2^11 estados, inclusive com improvisos cruzados.
// Prioridades: menos improvisos novos, mais posições naturais, menos mudanças de setor.
function assign(xi, previous, roles, allowed, fixed = new Map()) {
  const base = xi.length + 1, memo = new Map(), next = new Map();
  function cost(slot, used) {
    if (slot === roles.length) return 0;
    if (memo.has(used)) return memo.get(used);
    const role = roles[slot];
    let best = Infinity;
    for (let j = 0; j < xi.length; j++) {
      if ((used & (1 << j)) || (fixed.has(slot) && fixed.get(slot) !== xi[j].id)) continue;
      const moved = previous[j] !== role, improvised = xi[j].position !== role;
      if (moved && improvised && !allowed(slot, j)) continue;
      const score = (moved && improvised ? base * base : 0) + (improvised ? base : 0) + Number(moved) + cost(slot + 1, used | (1 << j));
      if (score < best) { best = score; next.set(used, j); }
    }
    memo.set(used, best);
    return best;
  }
  if (!Number.isFinite(cost(0, 0))) return null;
  let used = 0;
  return roles.map(() => { const j = next.get(used); used |= 1 << j; return xi[j].id; });
}

// A prévia só expõe vagas pendentes e candidatos nominais, nunca um improviso escolhido.
export function formationPlan(team, formation, choices = []) {
  const xi = starters(team), roles = slots(formation), previous = slots(team.formation);
  const unavailable = xi.filter(p => !available(p)).map(p => p.name);
  if (unavailable.length) return { formation, unavailable, gaps: [], lineup: null };
  const trial = assign(xi, previous, roles, () => true);
  const gaps = [];
  for (const [slot, id] of trial.entries()) {
    const j = team.lineup.indexOf(id), role = roles[slot];
    if (xi[j].position !== role && previous[j] !== role) gaps.push({ slot, role });
  }
  const fixed = new Map(), ids = new Set();
  for (const { slot, role, id } of choices) {
    const j = team.lineup.indexOf(id);
    if (!gaps.some(g => g.slot === slot && g.role === role) || j < 0 || fixed.has(slot) || ids.has(id) || xi[j].position === role || previous[j] === role) {
      throw new Error('Escolha um titular diferente para cada vaga indicada.');
    }
    fixed.set(slot, id); ids.add(id);
  }
  const pending = gaps.filter(g => !fixed.has(g.slot));
  const allowed = slot => gaps.some(g => g.slot === slot);
  const lineup = choices.length ? assign(xi, previous, roles, allowed, fixed) : trial;
  if (!lineup) throw new Error('Essas escolhas deixam outro setor descoberto. Escolha outra combinação de titulares.');
  // Só listar atletas que podem sair do seu setor sem abrir outra vaga não indicada.
  for (const g of pending) g.candidates = xi.filter((p, j) => !ids.has(p.id) && p.position !== g.role && previous[j] !== g.role &&
    assign(xi, previous, roles, allowed, new Map(fixed).set(g.slot, p.id)) !== null).map(p => p.id);
  return { formation, unavailable, gaps: pending, lineup: pending.length ? null : lineup };
}

// O apito final já devolveu os nomes iniciais. Se houve substituições e mudança
// de esquema, não herdar um improviso que só o substituto exerceu em campo.
export function restoreOpeningRoles(team, side) {
  if (team.formation === side.startingFormation) return;
  const xi = side.startingXI.map(id => team.players.find(p => p.id === id));
  const previous = slots(side.startingFormation), roles = slots(team.formation);
  const closing = xi.map(p => roles[side.lineup.indexOf(p.id)]);
  const permitted = (slot, j) => closing[j] === roles[slot];
  if (team.lineup.every((id, slot) => {
    const j = side.startingXI.indexOf(id);
    return xi[j].position === roles[slot] || previous[j] === roles[slot] || permitted(slot, j);
  })) return;
  const lineup = assign(xi, previous, roles, permitted);
  if (lineup) team.lineup = lineup;
  else Object.assign(team, { formation: side.startingFormation, lineup: [...side.startingXI] });
}
