/* Storytime on a phone, opened from its secure address: keeps the page itself (and covers and fonts already
   seen) so it opens when the computer can't be reached. The library and the books kept on the phone are in the
   browser's own storage (see shim.js); nothing here holds them. */
const C = 'storytime-page-1';
// only the app's own page is kept, never the sign-in page or an error that answers at the same address
const isApp = (r) => r.ok && !r.redirected && r.headers.get('X-Storytime-App') === '1';
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(C).then((c) => Promise.all(['/', '/shim.js', '/icon.png', '/fonts/ui.css'].map(async (u) => {
    try { const r = await fetch(u, { cache: 'no-store' }); if (u === '/' ? isApp(r) : r.ok) await c.put(u, r); } catch (x) { }
  }))));
});
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('storytime-page-') && k !== C) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const q = e.request, u = new URL(q.url), p = u.pathname;
  if (q.method !== 'GET' || u.origin !== location.origin) return;
  const page = p === '/' && !u.search;
  // (in /fonts/ there are also parts of the app: its styles, the PDF viewer, the dictionary. After an update an old
  // one kept here wouldn't fit the new page, so only the fonts themselves are taken from what's kept)
  if (page || p === '/shim.js' || p === '/icon.png' || (p.startsWith('/fonts/') && !p.endsWith('.woff2'))) {
    // the newest from the computer; the kept one when it can't be reached (or takes too long to answer)
    e.respondWith((async () => {
      const c = await caches.open(C), key = page ? '/' : p, kept = await c.match(key);
      const net = fetch(q).then(async (r) => { if (page ? isApp(r) : r.ok) await c.put(key, r.clone()); return r; });
      if (!kept) return net;
      net.catch(() => { });
      return Promise.race([net, new Promise((_, no) => setTimeout(no, 6000))]).catch(() => kept);
    })());
  } else if (p.startsWith('/fonts/') || (p.startsWith('/_blob/') && q.destination === 'image')) {
    e.respondWith((async () => {
      const c = await caches.open(C), kept = await c.match(p); if (kept) return kept;
      const r = await fetch(q); if (r.ok && r.status === 200) c.put(p, r.clone()).catch(() => { }); return r;
    })());
  }
});
