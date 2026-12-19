// Abre rápido mesmo com internet ruim no hospital:
// - fontes e ícones: cache primeiro (atualiza em segundo plano se faltar).
// - HTML/JS/CSS: rede com limite curto (2 s); se demorar ou falhar, usa o cache e segue atualizando em segundo plano.
const CACHE = 'prontuario-rapido-v2';
const TEMPO_LIMITE_MS = 2000;
const CASCA_INICIAL = ['./', './index.html', './manifest.webmanifest', './css/app.css', './icons/logo.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => Promise.allSettled(CASCA_INICIAL.map((u) => c.add(u))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((chaves) => Promise.all(chaves.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function salvarNoCache(req, resp) {
  if (!resp || !resp.ok) return resp;
  const copia = resp.clone();
  caches.open(CACHE).then((c) => c.put(req, copia));
  return resp;
}

function ehEstaticoImutavel(url) {
  return /\/(fonts|icons)\//.test(url.pathname);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  if (ehEstaticoImutavel(url)) {
    e.respondWith(
      caches.match(req).then((emCache) => {
        const busca = fetch(req).then((resp) => salvarNoCache(req, resp)).catch(() => emCache);
        return emCache || busca;
      }),
    );
    return;
  }

  const daRede = fetch(req)
    .then((resp) => salvarNoCache(req, resp))
    .catch(() => null);
  e.waitUntil(daRede);

  e.respondWith(
    (async () => {
      const emCache = await caches.match(req);
      const fallback = () => emCache || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error());
      if (!emCache) return (await daRede) || fallback();
      let timer;
      const limite = new Promise((r) => {
        timer = setTimeout(() => r(null), TEMPO_LIMITE_MS);
      });
      const resp = await Promise.race([daRede, limite]);
      clearTimeout(timer);
      return resp || emCache;
    })(),
  );
});
