import { uuid } from './local.js';
import { batchLimit, forkTitle } from './payload.js';

// stream é a identidade permanente do journal local. id é o destino CAS na
// nuvem e pode mudar em caso de conflito sem invalidar os saves já enfileirados.
export const byId = async (d, id) => (await d.all('head')).find(h => h.id === id);
export const stateOf = (d, h) => d.get(h.dirty ? 'state' : 'base', h.stream);
// Nome reservado por id durante uma publicação fracionada. Dispositivos sem
// o journal não podem jogar um checkpoint intermediário, mesmo após um reset.
export const stagingName = id => `Recebendo rodadas (${id})`;
const ordered = (_, value) => value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]])) : value;
const sameArchive = (a, b) => a === b || JSON.stringify(JSON.parse(a), ordered) === JSON.stringify(JSON.parse(b), ordered);
export const metadata = ({ id, name, rev, season, round, clubId, updatedAt, dirty }) =>
  ({ id, name, rev, season, round, clubId, updatedAt, pending: !!dirty || name === stagingName(id) });
export function newHead(id, name) {
  return { id, stream: uuid(), name, rev: 0, generation: 0, dirty: false, due: null, refs: [], parent: null, parentRev: null };
}
export async function remember(d, meta) {
  const old = await d.get('remote', meta.id);
  if (!old || old.rev <= meta.rev) await d.put(metadata(meta), 'remote', meta.id);
}
export async function append(d, h, snap, archives) {
  const before = h.refs.length;
  for (const { season, round, bytes, text } of archives) {
    const key = ['draftRound', h.stream, season, round];
    const stored = await d.get('round', h.id, season, round);
    const prior = await d.get(...key) ?? (stored && stored.rev <= h.rev ? stored.text : undefined);
    if (prior !== undefined && !sameArchive(prior, text)) throw new Error('Já existe outro resultado para esta rodada. O original foi preservado.');
    if (prior === undefined) {
      await d.put(text, ...key);
      h.refs.push({ season, round, bytes });
    }
  }
  // Guardar o checkpoint DA ÚLTIMA RODADA que cabe no lote. Assim outro
  // dispositivo que abrir entre dois commits vê o avanço correspondente aos
  // arquivos já enviados, inclusive quando o lote cruza a virada de temporada.
  if (before && h.refs.length > before) {
    let size = 2, count = 0;
    for (let i = h.refs.length - 1; i >= 0 && !h.refs[i].boundary; i--) {
      size += h.refs[i].bytes + (count++ ? 2 : 0);
      if (count > 38 || size > batchLimit) {
        const last = h.refs[before - 1];
        if (!last.boundary) {
          last.boundary = true;
          await d.put(await stateOf(d, h), 'boundary', h.stream, last.season, last.round);
        }
        break;
      }
    }
  }
  Object.assign(h, { season: snap.season, round: snap.round, clubId: snap.clubId, updatedAt: new Date().toISOString(),
    generation: h.generation + 1, dirty: true, due: Math.min(h.due ?? Infinity, Date.now() + (snap.live && !archives.length && h.generation ? 8000 : 0)) });
  await d.put(snap.text, 'state', h.stream);
  await d.put(h, 'head', h.stream);
  return h;
}

// Congelar a requisição ANTES da primeira chamada de rede. Um novo save não
// altera o JSON, os arquivos, a revisão esperada nem o UUID da operação.
export async function prepare(d, stream, force) {
  const h = await d.get('head', stream);
  if (!h?.dirty) return null;
  let f = await d.get('flight', stream);
  if (!f) {
    if (!force && h.due > Date.now()) return null;
    let size = 2, count = 0;
    for (const ref of h.refs) {
      const next = size + (count ? 2 : 0) + ref.bytes;
      if (count === 38 || next > batchLimit) break;
      size = next; count++;
      if (ref.boundary) break;
    }
    const partial = count < h.refs.length, last = h.refs[count - 1];
    // Se UM save recebeu mais arquivos do que cabem no RPC, não existe um
    // checkpoint intermediário desse evento. Manter o confirmado (ou inicial)
    // até todos os arquivos do evento terem sido publicados.
    const text = !partial ? await d.get('state', stream) : last?.boundary ?
      await d.get('boundary', stream, last.season, last.round) : (await d.get('base', stream) ?? await d.get('start', stream));
    if (!text || (partial && !count)) throw new Error('Não foi possível montar um lote de rodadas consistente.');
    f = { id: h.id, name: partial ? stagingName(h.id) : h.name, expected: h.rev, op: uuid(), parent: h.rev ? null : h.parent,
      parentRev: h.rev ? null : h.parentRev, generation: h.generation, refs: h.refs.slice(0, count), partial, text };
    await d.put(f, 'flight', stream);
    h.due = null; // um novo save live pode iniciar outra janela enquanto este lote viaja
    await d.put(h, 'head', stream);
  }
  const archives = [];
  for (const { season, round } of f.refs) archives.push({ season, round, data: JSON.parse(await d.get('draftRound', stream, season, round)) });
  const { id, name, expected, op, parent, parentRev } = f;
  return { id, name, expected, op, parent, parentRev, state: JSON.parse(f.text), archives };
}
export async function finish(d, stream, op, ack) {
  const h = await d.get('head', stream), f = await d.get('flight', stream);
  if (!f || f.op !== op) return h; // outro escritor já aplicou esse ACK
  if (!ack || typeof ack.conflict !== 'boolean' || !Number.isSafeInteger(ack.rev) || ack.rev < 0 ||
      (!ack.conflict && ack.rev !== f.expected + 1)) throw new Error('Confirmação de revisão inválida; a operação foi mantida.');
  if (ack.conflict) {
    const base = await d.get('base', stream);
    if (h.rev > 0 && base) {
      // O cache limpo do original mantém sua revisão REAL; se for editado
      // offline antes do próximo load, seu CAS continuará sendo conservador.
      const src = JSON.parse(base), original = newHead(h.id, h.name);
      Object.assign(original, { rev: h.rev, parent: h.parent, parentRev: h.parentRev,
        season: src.season, round: src.round, clubId: src.clubId, updatedAt: h.updatedAt });
      await d.put(original, 'head', original.stream);
      await d.put(base, 'base', original.stream);
      if (ack.rev > 0) { h.parent = h.id; h.parentRev = h.rev; }
      else { h.parent = null; h.parentRev = null; }
    }
    h.id = uuid(); h.name = forkTitle(h.name, h.id); h.rev = 0; h.due = 0;
    // Não remover nenhum draft: o CAS recusado não publicou nada no pai.
  } else {
    h.rev = ack.rev;
    for (const { season, round } of f.refs) {
      const key = ['draftRound', stream, season, round];
      await d.put({ text: await d.get(...key), rev: h.rev }, 'round', h.id, season, round);
      await d.del(...key);
    }
    for (const { season, round, boundary } of h.refs.splice(0, f.refs.length)) {
      if (boundary) await d.del('boundary', stream, season, round);
    }
    h.dirty = f.partial || f.generation !== h.generation;
    h.due = h.dirty ? (f.partial ? 0 : h.due ?? 0) : null;
    const state = JSON.parse(f.text);
    await remember(d, { ...h, name: f.name, dirty: false, season: state.season, round: state.round, clubId: state.clubId });
    await d.put(f.text, 'base', stream);
    await d.del('start', stream);
    if (!h.dirty) await d.del('state', stream);
  }
  await d.del('flight', stream);
  await d.put(h, 'head', stream);
  return h;
}

// Para uma cópia, nunca mostrar uma rodada do pai registrada APÓS o CAS de origem.
export async function cachedRound(d, id, season, round) {
  const heads = await d.all('head'), visited = new Set();
  let cutoff = Infinity;
  while (id && !visited.has(id)) {
    visited.add(id);
    const h = heads.find(row => row.id === id);
    if (h && cutoff === Infinity) {
      const local = await d.get('draftRound', h.stream, season, round);
      if (local !== undefined) return JSON.parse(local);
    }
    const stored = await d.get('round', id, season, round);
    if (stored && stored.rev <= cutoff) return JSON.parse(stored.text);
    if (!h?.parent || cutoff < 1) break;
    id = h.parent; cutoff = h.parentRev;
  }
  return null;
}
