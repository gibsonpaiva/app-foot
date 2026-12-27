/**
 * Integração do main (o cliente api já deve estar autenticado):
 *   const repo = await openRepository(api, { onStatus: text => status.textContent = text });
 *   const snapshot = await repo.catalog(), slots = await repo.list();
 *   const s = await repo.open(id); // ou await repo.create(nome, createCareer(snapshot, clubId))
 *   mountApp(..., { career: s.career, save: s.save, ... });
 * Em cada mutação/minuto: s.save(c). A Promise confirma o checkpoint INTEIRO em
 * IndexedDB, não a rede. No fechamento da rodada: s.save(c, [{season,round,data}]);
 * usar temporada/rodada ENCERRADAS, mesmo que c já tenha avançado. Nunca esperar
 * a virada da temporada para entregar esses arquivos. Em pausa/visibilitychange
 * salvar c com live.paused=true. Tratar rejeição local: parar o relógio e avisar.
 * Live acumula até 8 s para publicar; criação, pausa, rodada e menu acordam o
 * envio imediatamente. s.flush() força o envio, aguarda o ACK ou rejeita mantendo
 * o journal. Ao trocar de slot, aguardar o último save e chamar s.close(); não
 * depender de unload nem da rede para salvar. close não cancela trabalho durável.
 * Ler s.id ao consultar repo.round(s.id, temporada, rodada): um conflito muda o
 * destino desta sessão para uma cópia. Após repo.pair(código), recarregar a lista.
 */
import { lineupPower } from '../game/match.js';
import { openDisk, uuid } from './local.js';
import { libraryId, validatedCatalog, checkpoint, archive, title } from './payload.js';
import { byId, stateOf, metadata, stagingName, newHead, remember, append, prepare, finish, cachedRound } from './journal.js';

// Calcular os setores no snapshot, sem alterar os clubes do motor ao vivo.
function captureCareer(c) {
  return checkpoint({ ...c, clubs: c.clubs.map(team => {
    const power = lineupPower(team, c.live?.sides?.find(side => side.id === team.id));
    const teamStrength = Object.values(power).every(Number.isFinite) ? power : team.teamStrength;
    if (!['attack','midfield','defense'].every(k => Number.isFinite(teamStrength?.[k]))) throw new Error('Força de clube inválida no checkpoint.');
    return { ...team, teamStrength };
  }) });
}
const bindingKey = ['@library'];
const changed = () => new Error('A biblioteca deste projeto mudou. Reabra o AppFoot; os dados anteriores foram preservados.');
const pairing = () => new Error('Pareamento ainda não confirmado. Reconecte; se o envio foi interrompido, aguarde a expiração do código (10 minutos).');
const details = e => e?.message || 'sem conexão com o servidor';
const scoped = (t, lib) => ({ get: (...k) => t.get([lib, ...k]), del: (...k) => t.del([lib, ...k]),
  put: (v, ...k) => t.put([lib, ...k], v), all: (...k) => t.all([lib, ...k]),
  keys: async (...k) => (await t.keys([lib, ...k])).map(key => key.slice(1)) });
// Remove do aparelho tudo o que pertence a UM journal (cabeça, checkpoints, rascunhos de rodada),
// o cache de rodadas do save e o registro remoto dele. Roda dentro de uma transação local.
async function purge(d, head) {
  for (const k of ['head', 'base', 'state', 'start', 'flight']) await d.del(k, head.stream);
  for (const { season, round, boundary } of head.refs ?? []) {
    await d.del('draftRound', head.stream, season, round);
    if (boundary) await d.del('boundary', head.stream, season, round);
  }
  for (const key of await d.keys('round', head.id)) await d.del(...key);
  await d.del('remote', head.id);
}

export async function openRepository(api, { onStatus } = {}) {
  if (typeof api?.namespace !== 'string' || !api.namespace.trim()) throw new Error('Informe o namespace do projeto.');
  const disk = await openDisk(api.namespace);
  let lastStatus;
  function status(text) {
    if (text === lastStatus) return;
    lastStatus = text;
    try { onStatus?.(text); } catch { /* a interface não participa da transação */ }
  }
  const bound = () => disk.tx('readonly', t => t.get(bindingKey));
  async function associate(id, fence, settled = false) {
    id = libraryId(id);
    await disk.tx('readwrite', async t => {
      await fence(t);
      const before = await t.get(bindingKey);
      // O lease HTTP pode expirar enquanto o pedido de pair ainda viaja. Ver a
      // origem em library() NÃO prova que esse pedido já terminou. Só liberar
      // após resposta conclusiva, troca observada ou expiração SQL do código.
      if (!settled && before?.pairing > Date.now() && before.id === id) throw pairing();
      await t.put(bindingKey, { id });
    });
    return id;
  }
  let current = await disk.gate(async fence => {
    const cached = await bound();
    let id;
    try { id = await api.library(); }
    catch (error) {
      if (cached?.pairing) throw pairing();
      if (!cached?.id) throw new Error('Primeiro acesso: conecte-se para confirmar a biblioteca. ' + details(error));
      status('Modo offline – usando a biblioteca deste aparelho.');
      return libraryId(cached.id);
    }
    return associate(id, fence);
  });
  function local(lib, mode, fn, fence) {
    return disk.tx(mode, async t => {
      if (fence) await fence(t);
      const b = await t.get(bindingKey);
      if (b?.id !== lib) throw changed();
      if (b.pairing) throw pairing();
      return fn(scoped(t, lib));
    });
  }
  // O vínculo do servidor pode ter mudado desde o boot offline. Confirmá-lo
  // antes de qualquer RPC de dados, sob o mesmo lock de projeto do pareamento.
  function remote(lib, fn) {
    return disk.gate(async fence => {
      const b = await bound();
      if (b?.id !== lib) throw changed();
      const id = libraryId(await api.library());
      if (id !== lib || b.pairing) await associate(id, fence);
      if (id !== lib) throw changed();
      await local(lib, 'readonly', () => {}, fence);
      return fn(fence);
    });
  }
  const sessions = new Set(), failures = new Map();
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(`appfoot:fork:${api.namespace}`) : null;
  function moved(lib, h) {
    for (const s of sessions) if (s.lib === lib && s.stream === h.stream) s.id = h.id;
  }
  if (channel) channel.onmessage = ({ data }) => {
    // A mensagem é só uma notificação: a fonte da verdade é o IndexedDB.
    if (data?.lib === current && typeof data.stream === 'string') local(current, 'readonly', d => d.get('head', data.stream))
      .then(h => { if (h) moved(data.lib, h); }).catch(() => {});
  };
  async function publishedStatus(lib, conflict) {
    const pending = await local(lib, 'readonly', async d => (await d.all('head')).some(h => h.dirty));
    status(conflict ? 'Conflito – versão local preservada em uma cópia.' : pending ? 'Salvo neste aparelho – envio pendente.' : 'Sincronizado');
  }
  // Cada passagem publica no máximo UM lote. O ACK, os arquivos confirmados e a
  // remoção da operação são uma só transação; não há janela de perda no reset.
  async function publish(lib, stream, force) {
    return remote(lib, async fence => {
      const body = await local(lib, 'readwrite', d => prepare(d, stream, force), fence);
      if (!body) return false;
      const ack = await api.commit(body);
      const h = await local(lib, 'readwrite', d => finish(d, stream, body.op, ack), fence);
      moved(lib, h);
      if (ack.conflict) channel?.postMessage({ lib, stream });
      await publishedStatus(lib, ack.conflict);
      return true;
    });
  }
  let timer, deadline = Infinity, working = false, requested = false;
  function wake(delay = 0) {
    const at = Date.now() + Math.max(0, delay);
    if (deadline <= at) return;
    clearTimeout(timer); deadline = at;
    timer = setTimeout(() => { deadline = Infinity; void background(); }, Math.max(0, at - Date.now()));
  }
  async function background() {
    if (working) { requested = true; return; }
    working = true;
    const lib = current;
    try {
      const heads = await local(lib, 'readonly', d => d.all('head'));
      for (const h of heads) {
        moved(lib, h);
        if (!h.dirty) continue;
        const due = Math.max(h.due ?? 0, failures.get(h.stream)?.at ?? 0);
        if (due > Date.now()) { wake(due - Date.now()); continue; }
        try {
          if (await publish(lib, h.stream, false)) wake();
          failures.delete(h.stream);
        } catch (e) {
          const delay = Math.min(60000, 2000 * (failures.get(h.stream)?.factor ?? 1));
          failures.set(h.stream, { at: Date.now() + delay, factor: delay / 1000 });
          status('Salvo neste aparelho – ' + details(e)); wake(delay);
        }
      }
    } catch (e) { status(details(e)); }
    finally {
      working = false;
      if (requested) { requested = false; wake(); }
      else if (sessions.size) wake(15000);
    }
  }
  globalThis.addEventListener?.('online', () => { failures.clear(); wake(); });
  globalThis.addEventListener?.('pageshow', () => wake());
  const dirtyAtBoot = await local(current, 'readonly', async d => (await d.all('head')).some(h => h.dirty));
  if (dirtyAtBoot) status('Salvo neste aparelho – retomando envio pendente.');
  else if (!lastStatus) status('Sincronizado');
  wake(); // inclusive slots que o usuário ainda não abriu nesta execução

  function session(lib, head, career) {
    const s = { lib, stream: head.stream, id: head.id };
    let generation = head.generation, tail = Promise.resolve(), failure, closed = false;
    sessions.add(s); wake();
    function save(c, archives = []) {
      if (closed) return Promise.reject(new Error('Esta sessão já foi fechada.'));
      // Capturar no evento, antes de qualquer await: o motor altera c in-place.
      let snap, files, captureError;
      try { snap = captureCareer(c); files = archives.map(archive); } catch (e) { captureError = e; }
      const job = tail.then(async () => {
        if (failure || captureError) throw failure || captureError;
        const h = await local(lib, 'readwrite', async d => {
          const row = await d.get('head', s.stream);
          if (!row || row.generation !== generation) throw new Error('Outra aba alterou esta carreira. Reabra o save antes de continuar.');
          return append(d, row, snap, files);
        });
        generation = h.generation; s.id = h.id; career = c;
        status('Salvo neste aparelho – envio pendente.'); wake((h.due ?? 0) - Date.now());
      });
      // Falha local é bloqueante: não aceitar o estado da rodada seguinte se o
      // arquivo da rodada anterior não coube. O main deve parar e mostrar o erro.
      tail = job.catch(e => { failure = e; status('Falha ao salvar neste aparelho – ' + details(e)); });
      return job;
    }
    async function flush() {
      await tail;
      if (failure) throw failure;
      try {
        for (;;) {
          const h = await local(lib, 'readonly', d => d.get('head', s.stream));
          s.id = h.id;
          if (!h.dirty) return;
          await publish(lib, s.stream, true);
        }
      } catch (e) { status('Salvo neste aparelho – ' + details(e)); wake(2000); throw e; }
    }
    return { get id() { return s.id; }, get career() { return career; }, save, flush,
      close() { closed = true; sessions.delete(s); } };
  }

  async function catalog() {
    const lib = current;
    try {
      return await remote(lib, async fence => {
        const c = validatedCatalog(await api.catalog());
        await local(lib, 'readwrite', d => d.put(c, 'catalog'), fence);
        return c;
      });
    } catch (e) {
      const cached = await local(lib, 'readonly', d => d.get('catalog'));
      if (!cached) throw e;
      status('Catálogo deste aparelho – ' + details(e));
      return validatedCatalog(cached);
    }
  }
  async function list() {
    const lib = current;
    try {
      await remote(lib, async fence => {
        const rows = await api.list();
        if (!Array.isArray(rows)) throw new Error('Lista de carreiras inválida.');
        await local(lib, 'readwrite', async d => {
          for (const row of rows) await remember(d, row);
          await d.put(true, 'listed');
          // Save apagado em outro aparelho: o cache limpo daqui deixa de aparecer. Nunca mexe em
          // journal pendente, em envio em andamento nem em save aberto nesta sessão.
          const live = new Set(rows.map(row => row.id)), open = new Set([...sessions].filter(s => s.lib === lib).map(s => s.stream));
          for (const h of await d.all('head')) {
            if (live.has(h.id) || h.dirty || h.rev < 1 || open.has(h.stream) || await d.get('flight', h.stream)) continue;
            if ((await d.all('head')).some(c => !c.rev && c.parent === h.id)) continue; // uma cópia ainda não publicada precisa do original
            await purge(d, h);
          }
          for (const m of await d.all('remote')) if (!live.has(m.id)) await d.del('remote', m.id);
        }, fence);
      });
    } catch (e) {
      const available = await local(lib, 'readonly', async d => (await d.get('listed')) || (await d.all('head')).length);
      if (!available) throw e;
      status('Lista deste aparelho – ' + details(e));
    }
    return local(lib, 'readonly', async d => {
      const rows = new Map((await d.all('remote')).map(m => [m.id, m]));
      for (const h of await d.all('head')) {
        const m = rows.get(h.id);
        if (h.dirty || !m || h.rev > m.rev) rows.set(h.id, metadata(h));
      }
      return [...rows.values()].sort((a,b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
    });
  }
  async function open(id) {
    const lib = current;
    const initial = await local(lib, 'readonly', d => byId(d, id));
    if (!initial?.dirty) {
      let missing = false;
      try {
        await remote(lib, async fence => {
          const row = await api.load(id);
          if (row === null) { missing = true; return; }
          if (row?.id !== id || !Number.isInteger(row.rev) || row.rev < 1) throw new Error('Revisão remota inválida.');
          if (row.name === stagingName(id)) {
            await local(lib, 'readwrite', d => remember(d, row), fence);
            return;
          }
          const snap = checkpoint(row.state);
          await local(lib, 'readwrite', async d => {
            const h = await byId(d, id) ?? newHead(id, row.name);
            await remember(d, row);
            if (h.dirty || h.rev >= row.rev) return;
            Object.assign(h, metadata(row), { generation: h.generation + 1 });
            await d.put(snap.text, 'base', h.stream); await d.put(h, 'head', h.stream);
          }, fence);
        });
      } catch (e) { if (!initial) throw e; status('Carreira deste aparelho – ' + details(e)); }
      if (missing) throw new Error('Carreira não encontrada na biblioteca.');
    }
    const [head, text] = await local(lib, 'readonly', async d => {
      const h = await byId(d, id);
      // O journal inicialmente escolhido pode ter acabado de virar uma cópia.
      const selected = initial?.dirty ? await d.get('head', initial.stream) : h;
      if (!selected?.dirty && (await d.get('remote', id))?.name === stagingName(id)) {
        throw new Error('Envio de rodadas em andamento no aparelho de origem. Aguarde a publicação antes de abrir esta carreira.');
      }
      if (!selected) throw new Error('Carreira indisponível neste aparelho.');
      return [selected, await stateOf(d, selected)];
    });
    return session(lib, head, JSON.parse(text));
  }
  async function create(name, career, archives = []) {
    const lib = current, h = newHead(uuid(), title(name)), snap = captureCareer(career), files = archives.map(archive);
    await local(lib, 'readwrite', async d => {
      await d.put(snap.text, 'start', h.stream); await append(d, h, snap, files);
    });
    status('Salvo neste aparelho – envio pendente.');
    return session(lib, h, career);
  }
  async function round(id, season, number) {
    const lib = current;
    const cached = await local(lib, 'readonly', d => cachedRound(d, id, season, number));
    if (cached !== null) return cached;
    const target = await local(lib, 'readonly', d => byId(d, id));
    if (target?.parent && !target.rev) await publish(lib, target.stream, true); // materializar histórico herdado na nuvem
    return remote(lib, async fence => {
      const data = await api.round(id, season, number);
      if (data === null) return null;
      const a = archive({ season, round: number, data });
      // round não traz a revisão de criação. A lista leve APÓS a leitura dá um
      // limite superior seguro para o cache herdado, sem baixar todos os atletas.
      let rev = Infinity;
      try {
        const upper = (await api.list()).find(row => row.id === id)?.rev;
        if (Number.isSafeInteger(upper) && upper > 0) rev = upper;
      } catch { /* o arquivo já chegou; sem o limite, cachear apenas para este id */ }
      await local(lib, 'readwrite', async d => {
        const key = ['round', id, season, number], prior = await d.get(...key);
        if (!prior || prior.rev > rev) await d.put({ text: a.text, rev }, ...key);
      }, fence);
      return data;
    });
  }
  async function pastDuels(id, opponent, seasons) {
    const lib = current;
    const unconfirmed = () => new Error('O histórico remoto desta versão da carreira ainda não está confirmado.');
    try {
      if (typeof api.pastDuels !== 'function') throw new Error('A consulta remota de confrontos está indisponível.');
      if (!Array.isArray(seasons) || typeof opponent !== 'string' || !opponent.trim()) {
        throw new Error('Informe o adversário e as temporadas da consulta.');
      }
      const years = [...new Set(seasons)];
      if (years.some(y => !Number.isInteger(y) || y < 1 || y > 999999)) throw new Error('Temporada inválida.');
      // Fixar o stream antes de esperar a rede: durante a espera seu id pode virar o de uma cópia.
      const stream = [...sessions].find(s => s.lib === lib && s.id === id)?.stream ??
        (await local(lib, 'readonly', d => byId(d, id)))?.stream;
      if (!stream) throw unconfirmed();
      return await remote(lib, async fence => {
        async function revision() {
          const h = await local(lib, 'readonly', d => d.get('head', stream), fence);
          if (h?.id !== id || !Number.isSafeInteger(h.rev) || h.rev < 1 || h.refs.some(r => years.includes(r.season))) {
            throw unconfirmed(); // nunca publicar a cópia nem consultar o pai para responder ao popup
          }
          return h.rev;
        }
        const expected = await revision();
        const rows = await api.pastDuels(id, opponent, years, expected);
        if (await revision() !== expected) throw unconfirmed();
        return rows;
      });
    } catch (cause) {
      throw new Error(`${details(cause)} Use apenas os confrontos disponíveis neste aparelho.`, { cause });
    }
  }
  // Apaga na nuvem primeiro (precisa de internet) e só então no aparelho. Se a nuvem falhar,
  // nada local é removido. Outros aparelhos limpam o cache na próxima atualização da lista.
  async function remove(id) {
    if (typeof id !== 'string' || !id) throw new Error('Informe o save a apagar.');
    const lib = current;
    if ([...sessions].some(s => s.lib === lib && s.id === id)) throw new Error('Feche este save antes de apagá-lo.');
    if ((await local(lib, 'readonly', d => d.all('head'))).some(h => !h.rev && h.parent === id)) {
      throw new Error('Publique a cópia deste save antes de apagar o original. Aguarde o envio pendente.');
    }
    await remote(lib, async fence => {
      if (typeof api.remove !== 'function') throw new Error('A exclusão remota está indisponível.');
      await api.remove(id);
      await local(lib, 'readwrite', async d => {
        for (const h of (await d.all('head')).filter(row => row.id === id)) await purge(d, h);
        await d.del('remote', id);
      }, fence);
    });
    await publishedStatus(lib, false);
  }
  async function pair(code) {
    if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(code)) throw new Error('Código de pareamento inválido.');
    const lib = current;
    return remote(lib, async fence => {
      await disk.tx('readwrite', async t => {
        await fence(t);
        if ((await t.get(bindingKey))?.id !== lib) throw changed();
        if ((await scoped(t, lib).all('head')).some(h => h.dirty)) throw new Error('Publique os saves pendentes antes de parear. Nenhuma carreira foi movida.');
        await t.put(bindingKey, { id: lib, pairing: Date.now() + 600000 }); // também bloqueia create/save de outras abas
      });
      try { current = await associate(await api.pair(code), fence, true); }
      catch (e) {
        // Se o ACK do pair se perdeu, NUNCA restabelecer o vínculo por suposição.
        try { current = await associate(await api.library(), fence, e?.code === '22023'); } catch { /* requer confirmação ao reconectar */ }
        throw e;
      }
      failures.clear(); wake(); return current;
    });
  }
  return { catalog, list, open, create, round, pastDuels, remove, pairCode: () => remote(current, () => api.pairCode()), pair };
}
