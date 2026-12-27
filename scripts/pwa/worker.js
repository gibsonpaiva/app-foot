// VERSION e PRECACHE são inseridos pelo build. Nenhuma descoberta de arquivos em runtime.
const scope = self.registration.scope;
const prefix = `appfoot:precache:${encodeURIComponent(scope)}:`;
const cacheName = prefix + VERSION;
const index = new URL('index.html', scope).href;
const files = new Map(PRECACHE.map(([path, integrity]) => [new URL(path, scope).href, integrity]));

async function download(url) {
  // Fetch só entrega a resposta se os bytes conferirem com o SRI deste build.
  // Assim nem um fallback HTML com status 200 pode entrar no lugar de outro arquivo.
  const response = await fetch(url, {
    mode: 'same-origin', credentials: 'omit', redirect: 'error', cache: 'no-store', integrity: files.get(url),
  });
  if (response.status !== 200) throw new Error(`Não foi possível instalar: ${url}`);
  const mime = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  if ((url === index && mime !== 'text/html') || (url.endsWith('.css') && mime !== 'text/css') ||
      (url.endsWith('.js') && !['text/javascript', 'application/javascript'].includes(mime))) {
    throw new Error(`Tipo de conteúdo incorreto: ${url}`);
  }
  return response;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    const urls = [...files.keys()];
    try {
      // Limite também o pico de memória para snapshots locais com muitas fotos diferentes.
      for (let i = 0; i < urls.length; i += 8) {
        const group = urls.slice(i, i + 8);
        await Promise.all(group.map(async url => cache.put(url, await download(url))));
      }
    } catch (error) {
      await caches.delete(cacheName);
      throw error; // A instalação falha; a versão ativa permanece intacta.
    }
    // Não usar skipWaiting: uma aba aberta ainda pode pedir dados ou chunks da versão anterior.
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
    }
    // Sem clients.claim(): não tomar uma página já carregada por outra versão ou pela rede.
  })());
});

async function serve(url) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(url, { ignoreVary: true });
  if (hit) return hit;
  const response = await download(url); // Recupera recurso removido do armazenamento sem misturar versões.
  await cache.put(url, response.clone());
  return response;
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('Range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    // Só a entrada da aplicação aceita query. Um GET de API ou rota desconhecida segue para a rede.
    url.search = '';
    url.hash = '';
    if (url.href === scope || url.href === index) return event.respondWith(serve(index));
  }
  if (files.has(request.url)) event.respondWith(serve(request.url));
});
