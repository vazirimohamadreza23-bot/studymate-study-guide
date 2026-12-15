/* StudyMate PWA service worker — project-page-safe paths for GitHub Pages. */
const CACHE_PREFIX = 'studymate-pwa-';
const SHELL_CACHE = CACHE_PREFIX + 'shell-v1';
const RUNTIME_CACHE = CACHE_PREFIX + 'runtime-v1';
const APP_SCOPE = self.registration.scope;
const SHELL_ASSETS = [
  new URL('./', APP_SCOPE).href,
  new URL('./index.html', APP_SCOPE).href,
  new URL('./manifest.webmanifest', APP_SCOPE).href,
  new URL('./icons/icon-192.png', APP_SCOPE).href,
  new URL('./icons/icon-512.png', APP_SCOPE).href
];
const MAX_RUNTIME_ENTRIES = 120;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await Promise.allSettled(SHELL_ASSETS.map(async url => {
      try {
        const response = await fetch(url, { cache: 'reload' });
        if (response.ok && response.type === 'basic') await cache.put(url, response);
      } catch (_) {
        // A single optional shell resource must not prevent service-worker installation.
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && ![SHELL_CACHE, RUNTIME_CACHE].includes(key)).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function rememberResponse(request, response) {
  if (!response || !response.ok || response.type !== 'basic') return;
  const cache = await caches.open(RUNTIME_CACHE);
  await cache.put(request, response.clone());
  const keys = await cache.keys();
  if (keys.length > MAX_RUNTIME_ENTRIES) {
    const excess = keys.length - MAX_RUNTIME_ENTRIES;
    await Promise.all(keys.slice(0, excess).map(key => cache.delete(key)));
  }
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(APP_SCOPE)) return;
  // PDF viewers may issue byte-range requests; let the browser/server handle those natively.
  if (request.headers.has('range')) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          const shell = await caches.open(SHELL_CACHE);
          const appIndex = new URL('./index.html', APP_SCOPE).href;
          if (url.pathname === new URL('./', APP_SCOPE).pathname || url.pathname.endsWith('/index.html')) {
            await shell.put(appIndex, response.clone());
          }
        }
        return response;
      } catch (_) {
        const cached = await caches.match(request) || await caches.match(new URL('./index.html', APP_SCOPE).href) || await caches.match(new URL('./', APP_SCOPE).href);
        if (cached) return cached;
        return new Response('StudyMate is offline. Open the app once while connected to cache its main page and learning content.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

  // Network-first keeps updated JSON and content fresh; successful same-origin files are cached for later offline use.
  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      await rememberResponse(request, response);
      return response;
    } catch (_) {
      const cached = await caches.match(request);
      if (cached) return cached;
      return Response.error();
    }
  })());
});
