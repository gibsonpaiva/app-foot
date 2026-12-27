// Uma base IndexedDB por projeto. As chaves de dados começam pelo UUID da biblioteca.
export function uuid() {
  const b = crypto.getRandomValues(new Uint8Array(16)); // disponível também em HTTP na LAN
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = Array.from(b, n => n.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const result = req => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
export async function openDisk(namespace) {
  const name = `appfoot:cloud:v1:${namespace}`;
  const req = indexedDB.open(name, 1);
  req.onupgradeneeded = () => req.result.createObjectStore('records');
  const db = await result(req);
  db.onversionchange = () => db.close();

  // O callback só pode aguardar requisições desta transação, nunca rede/timers.
  async function tx(mode, fn) {
    const tr = db.transaction('records', mode, mode === 'readwrite' ? { durability: 'strict' } : undefined);
    const s = tr.objectStore('records');
    const done = new Promise((resolve, reject) => {
      tr.oncomplete = resolve;
      tr.onabort = () => reject(tr.error || new Error('Gravação local interrompida.'));
    });
    done.catch(() => {});
    try {
      const value = await fn({
        get: k => result(s.get(k)), put: (k, v) => result(s.put(v, k)), del: k => result(s.delete(k)),
        // Os sufixos usados neste módulo são strings ou números, sempre abaixo de [].
        all: k => result(s.getAll(IDBKeyRange.bound(k, [...k, []], false, true))),
        keys: k => result(s.getAllKeys(IDBKeyRange.bound(k, [...k, []], false, true))),
      });
      await done;
      return value;
    } catch (error) {
      try { tr.abort(); } catch { /* já encerrada */ }
      await done.catch(() => {});
      throw error;
    }
  }

  // Serializa RPCs e pareamento do projeto entre abas. No HTTP sem Web Locks,
  // um lease recuperável tem fence dentro da mesma transação das escritas locais.
  // Mesmo se a aba for congelada durante a rede, o replay usa o MESMO op do journal.
  const lockKey = ['@lease'];
  async function gate(fn) {
    if (globalThis.navigator?.locks?.request) return navigator.locks.request(name, () => fn(async () => {}));
    const owner = uuid(), ttl = 15000;
    async function own(t) {
      if ((await t.get(lockKey))?.owner !== owner) throw new Error('Outra aba retomou a sincronização.');
    }
    while (!(await tx('readwrite', async t => {
      const l = await t.get(lockKey);
      if (l && l.until > Date.now()) return false;
      await t.put(lockKey, { owner, until: Date.now() + ttl });
      return true;
    }))) await wait(250);
    const beat = setInterval(() => tx('readwrite', async t => {
      await own(t); await t.put(lockKey, { owner, until: Date.now() + ttl });
    }).catch(() => {}), ttl / 3);
    try { return await fn(own); }
    finally {
      clearInterval(beat);
      await tx('readwrite', async t => { if ((await t.get(lockKey))?.owner === owner) await t.del(lockKey); });
    }
  }
  return { tx, gate };
}
