// Serves the covers you add in the demo from the browser's cache (they never leave it).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (!new URL(e.request.url).pathname.includes('/_blob/')) return;
  e.respondWith(caches.open('storytime-demo-blobs').then(async (c) => {
    const id = new URL(e.request.url).pathname.split('/_blob/').pop();
    return (await c.match(new Request('_blob/' + id))) || fetch(e.request);
  }));
});
