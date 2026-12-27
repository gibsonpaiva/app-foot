// Um único slot por instalação. Durante a partida só os dois clubes em campo
// mudam: não regravar todos os atletas do campeonato a cada minuto simulado.
const VERSION = 1;
const STORE = 'career';
const basePath = new URL('./', location.href).pathname;
const dbName = `appfoot:${basePath}`;
const unpack = (text) => {
  if (typeof text !== 'string') return null;
  try { return JSON.parse(text); } catch { return null; }
};
function supported(c) {
  return c?.version === VERSION && Array.isArray(c.clubs) && c.clubs.length === 40 &&
    c.clubs.every(t => Array.isArray(t?.players) && t.players.length >= 11 && t.lineup?.length === 11) &&
    c.clubs.some(t => t.id === c.clubId) && Number.isInteger(c.seed) && Number.isInteger(c.season) &&
    Number.isInteger(c.round) && c.round >= 1 && c.round <= 39 && Array.isArray(c.history) &&
    ['A','B'].every(d => c.fixtures?.[d]?.length === 38);
}
function capture(c) {
  if (!c.live) return { kind: 'base', text: JSON.stringify(c) };
  const { home, away } = c.live;
  return { kind: 'live', text: JSON.stringify({ version: VERSION, season: c.season, round: c.round,
    clubId: c.clubId, seed: c.seed, youthSerial: c.youthSerial, live: c.live,
    clubs: c.clubs.filter(t => t.id === home || t.id === away) }) };
}
function merge(c, d) {
  const m = d?.live;
  if (!m || d.version !== VERSION || c.round !== d.round || c.season !== d.season || c.clubId !== d.clubId ||
      !Number.isInteger(d.seed) || !Number.isInteger(m.minute) || m.minute < 0 || m.minute >= 90 ||
      !c.fixtures.A[c.round - 1]?.some(f => f.home === m.home && f.away === m.away && !f.score) ||
      ![m.home,m.away].includes(c.clubId) || !Array.isArray(d.clubs) || d.clubs.length !== 2 ||
      ![m.home,m.away].every(id => d.clubs.some(t => t.id === id && Array.isArray(t.players) && t.lineup?.length === 11)) ||
      !Array.isArray(m.events) || m.sides?.length !== 2 || m.score?.length !== 2) return false;
  c.clubs = c.clubs.map(t => d.clubs.find(a => a.id === t.id) ?? t);
  Object.assign(c, { seed: d.seed, youthSerial: d.youthSerial, live: m });
  return true;
}
function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, 1);
    let blocked = false;
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
    req.onblocked = () => { blocked = true; reject(new Error('Feche as outras abas do AppFoot e reabra o jogo.')); };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      if (blocked) { db.close(); return; }
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}
function records(db) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly'), s = tx.objectStore(STORE);
    const requests = Object.fromEntries(['base','live','previous','revision'].map(k => [k,s.get(k)]));
    tx.oncomplete = () => resolve(Object.fromEntries(Object.entries(requests).map(([k,r]) => [k,r.result])));
    tx.onabort = () => reject(tx.error || new Error('Leitura interrompida.'));
  });
}
export async function openCareer() {
  const db = await open(), r = await records(db);
  let revision = r.revision ?? 0, latest = r.base, previous = r.previous;
  let career = unpack(latest), warning = '', problem = '';
  if (career?.version > VERSION) problem = 'Esta carreira foi salva por uma versão mais recente. Atualize o AppFoot antes de continuar.';
  else if (!supported(career)) {
    career = unpack(previous);
    if (supported(career)) {
      latest = previous;
      warning = 'A gravação mais recente está indisponível. Retomamos o checkpoint anterior.';
    } else {
      career = null;
      if (r.base !== undefined || r.previous !== undefined || r.live !== undefined) problem = 'Não foi possível recuperar esta carreira nem o checkpoint anterior. Os registros foram preservados.';
    }
  } else if (r.live !== undefined && !merge(career, unpack(r.live))) {
    warning = 'Não foi possível retomar o minuto salvo. A carreira voltou ao último checkpoint antes da partida.';
  }
  // CAS de revisão na MESMA transação da gravação: uma segunda aba não deve
  // substituir a carreira ou ressuscitar um save apagado em outra janela.
  // O fechamento do mercado muda elencos fora dos dois clubes em campo: exige uma base nova.
  const tagOf = c => `${c.clubId}/${c.season}/${c.round}/${c.market?.closes ?? 0}`;
  let baseTag = career ? tagOf(career) : null;
  let tail = Promise.resolve();
  function write(record) {
    const job = tail.then(() => new Promise((resolve,reject) => {
      const tx = db.transaction(STORE, 'readwrite'), s = tx.objectStore(STORE);
      const req = s.get('revision');
      let conflict = false;
      req.onsuccess = () => {
        if ((req.result ?? 0) !== revision) { conflict = true; tx.abort(); return; }
        if (!record) {
          s.delete('base'); s.delete('previous'); s.delete('live');
        } else if (record.kind === 'live') {
          // Também restaura a base recuperada se a primária estava danificada.
          if (latest === previous && latest !== undefined) s.put(latest, 'base');
          s.put(record.text, 'live');
        } else {
          if (latest !== undefined) s.put(latest, 'previous');
          s.put(record.text, 'base'); s.delete('live');
        }
        s.put(revision + 1, 'revision');
      };
      tx.oncomplete = () => {
        revision++;
        if (!record) { latest = previous = undefined; baseTag = null; }
        else if (record.kind === 'base') { previous = latest; latest = record.text; baseTag = record.tag; }
        resolve();
      };
      tx.onabort = () => reject(new Error(conflict ? 'Outra aba alterou esta carreira. Reabra o jogo para carregar a gravação mais recente.' : 'O navegador não conseguiu gravar a carreira. Confira o espaço disponível.'));
    }));
    tail = job.catch(() => {});
    return job;
  }
  function save(c) {
    const tag = tagOf(c);
    // Se uma gravação anterior falhou, nunca associe um delta à rodada errada.
    const record = c.live && tag !== baseTag ? { kind: 'base', text: JSON.stringify(c) } : capture(c);
    return write({ ...record, tag });
  }
  return { career, warning, problem, save, reset: () => write(null) };
}
