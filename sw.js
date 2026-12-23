// Funciona sem internet: baixa a versão inteira do app de uma vez e abre sempre pela cópia guardada.
// Versão nova só substitui a antiga depois de baixada por completo (nunca mistura arquivos das duas).
// VERSAO e ARQUIVOS são preenchidos por scripts/versao-sw.mjs; não edite à mão.
const VERSAO = '31664b0cdaf1';
const ARQUIVOS = [
  'css/app.css',
  'fonts/quicksand-latin-ext.woff2',
  'fonts/quicksand-latin.woff2',
  'icons/icone-180.png',
  'icons/icone-192.png',
  'icons/icone-512.png',
  'icons/logo.svg',
  'index.html',
  'js/ai.js',
  'js/claude.js',
  'js/core/backup.js',
  'js/core/config.js',
  'js/core/dias.js',
  'js/core/encaminhamento.js',
  'js/core/evolucao.js',
  'js/core/juntar.js',
  'js/core/materiais-procedimento.js',
  'js/core/modelos.js',
  'js/core/prescricao.js',
  'js/core/resumo.js',
  'js/core/seed.js',
  'js/core/store.js',
  'js/core/util.js',
  'js/main.js',
  'js/nuvem.js',
  'js/ui/app.js',
  'js/ui/cabecalho.js',
  'js/ui/dom.js',
  'js/ui/icones.js',
  'js/ui/importar-plantao.js',
  'js/ui/lista.js',
  'js/ui/paciente.js',
  'js/ui/tab-encaminhamento.js',
  'js/ui/tab-evolucao.js',
  'js/ui/tab-historico.js',
  'js/ui/tab-modelos.js',
  'js/ui/tab-prescricao.js',
  'js/ui/tab-procedimentos.js',
  'js/ui/tab-resumo.js',
  'js/ui/tarja.js',
  'js/ui/voz.js',
  'manifest.webmanifest',
];
const PREFIXO = 'prontuario-rapido-';
const CACHE = PREFIXO + VERSAO;
// No computador de desenvolvimento, o arquivo do disco vale mais que a cópia guardada.
const LOCAL = ['localhost', '127.0.0.1'].includes(self.location.hostname);

self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await Promise.all(
        ARQUIVOS.map(async (arquivo) => {
          // "?v=" evita receber uma cópia antiga do servidor logo após publicar.
          const resp = await fetch(`./${arquivo}?v=${VERSAO}`, { cache: 'no-store' });
          if (!resp.ok) throw new Error(`${arquivo}: ${resp.status}`);
          await cache.put(`./${arquivo}`, resp);
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      // O endereço github.io é dividido com outros projetos: só apaga os caches deste app.
      for (const k of await caches.keys()) if (k.startsWith(PREFIXO) && k !== CACHE) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const guardado = await cache.match(req.mode === 'navigate' ? './index.html' : req, { ignoreSearch: true });
      if (guardado && !LOCAL) return guardado;
      try {
        return await fetch(req);
      } catch {
        return guardado || Response.error();
      }
    })(),
  );
});
