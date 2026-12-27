// Keeps the last loaded copy so the calculator opens offline. Pages: network first. Built files have hashed names: cache first.
const CACHE = 'calc-1';
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE).then(async (c) => {
      const r = await fetch('/', { cache: 'reload' });
      const html = await r.clone().text();
      await c.put('/', r);
      await c.addAll([...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]));
    }),
  );
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const keep = (key) => async (r) => {
    if (r.ok) (await caches.open(CACHE)).put(key, r.clone());
    return r;
  };
  if (e.request.mode === 'navigate')
    e.respondWith(
      fetch(e.request)
        .then(keep('/'))
        .catch(() => caches.match('/')),
    );
  else e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then(keep(e.request))));
});
