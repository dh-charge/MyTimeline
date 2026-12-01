// MyTimeline's offline helper. It keeps the app's files on this device so the site opens with no connection and
// doesn't download the big map files again. It never touches requests to other sites (Google Maps goes straight
// to the network, as before), and none of your own data passes through it: that stays in the browser's storage.
const VERSION = 'v1.59-38491068';
const ASSETS = ["assets/leaflet.a783710282.css","assets/app.401b72c940.css","assets/leaflet.db49d009c8.js","assets/geo.f604e5a2df.js","assets/basemap.9259716bab.js","assets/core.232782a3ed.js","assets/extras.f3b0079454.js","assets/manual.b85cf747a0.js","assets/saved.d10d3eb5fc.js","assets/datequery.0d5b36481c.js","assets/ask.8b525e5edf.js","assets/app.b3eb11b6ec.js","assets/boot-guard.a81dcfd0b7.js","assets/sw-register.766e81544f.js","assets/demo.cf7fece43c.mtl"];   // assets/name.<hash>.ext: a name never changes contents, so these are kept until unused
const SHELL = ["./","config.js","manifest.webmanifest","apple-touch-icon.png","icon-192.png","icon-512.png","icon-maskable-512.png"];     // index.html and small files: always fetched fresh when online
const ASSET_CACHE = 'mytimeline-assets', SHELL_CACHE = 'mytimeline-shell-' + VERSION;
const abs = (u) => new URL(u, self.registration.scope).href;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const ac = await caches.open(ASSET_CACHE);
    // only the assets that changed since the last version are downloaded
    for (const a of ASSETS) if (!(await ac.match(abs(a)))) await ac.add(abs(a));
    await (await caches.open(SHELL_CACHE)).addAll(SHELL.map(abs));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('mytimeline-shell-') && k !== SHELL_CACHE) await caches.delete(k);
    const ac = await caches.open(ASSET_CACHE), keep = new Set(ASSETS.map(abs));
    for (const r of await ac.keys()) if (!keep.has(r.url)) await ac.delete(r);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin !== self.location.origin) return; // other sites (Google): not handled here at all
  if (u.pathname.includes('/assets/')) {
    e.respondWith(caches.open(ASSET_CACHE).then((c) => c.match(r).then((hit) => hit || fetch(r).then((res) => { if (res.ok) c.put(r, res.clone()); return res; }))));
    return;
  }
  // the page and small files: the newest from the network, or the kept copy when offline
  e.respondWith(fetch(r).then((res) => {
    if (res.ok && u.search === '') { const copy = res.clone(); caches.open(SHELL_CACHE).then((c) => c.put(r, copy)); }
    return res;
  }).catch(() => caches.open(SHELL_CACHE).then((c) => c.match(r, { ignoreSearch: true }).then((hit) => hit || (r.mode === 'navigate' ? c.match(abs('./')) : Response.error())))));
});
