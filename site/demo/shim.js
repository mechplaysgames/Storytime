/* Storytime's live demo: the same services the page has in the desktop apps,
   but everything is kept in this browser. Nothing is sent anywhere, except book
   lookups, which go straight to Open Library and Google Books. */
(() => {
  const KEY = 'storytime-demo-db', VERSION = 1;
  window.__STORYTIME_DEMO = true;

  // ---- storage: every document lives at a path, saved to localStorage ----
  let store = null, ready = null, saveT = 0, resetting = false;
  const listeners = new Set();
  const write = () => { saveT = 0; if (resetting) return; try { localStorage.setItem(KEY, JSON.stringify({ v: VERSION, docs: Object.fromEntries(store) })); } catch (e) { } };
  const save = () => { clearTimeout(saveT); saveT = setTimeout(write, 150); };
  const load = () => ready || (ready = Promise.resolve().then(() => {
    let j = null; try { j = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { }
    store = new Map(Object.entries(j && j.v === VERSION ? j.docs : window.STORYTIME_DEMO_SEED()));
    if (!j || j.v !== VERSION) save();
  }));
  addEventListener('pagehide', () => { if (saveT) { clearTimeout(saveT); write(); } });
  const ver = new Map(), bump = (p) => { const c = p.slice(0, p.lastIndexOf('/')); ver.set(c, (ver.get(c) || 0) + 1); };
  const notify = () => listeners.forEach(f => { try { f(); } catch (e) { } });
  const clone = (v) => v == null ? v : JSON.parse(JSON.stringify(v));
  const docSnap = (p) => ({ id: p.split('/').pop(), exists: store.has(p), data: () => clone(store.get(p)), metadata: { fromCache: false } });
  const docRef = (p) => ({
    id: p.split('/').pop(), path: p,
    async get() { await load(); return docSnap(p); },
    async set(v) { await load(); store.set(p, clone(v)); bump(p); save(); notify(); },
    async update(v) { await load(); store.set(p, { ...(store.get(p) || {}), ...clone(v) }); bump(p); save(); notify(); },
    async delete() { await load(); store.delete(p); bump(p); save(); notify(); },
    onSnapshot(cb, err) {
      let last; const f = () => { const s = JSON.stringify(store.get(p) ?? null); if (s !== last) { last = s; cb(docSnap(p)); } };
      load().then(() => { listeners.add(f); f(); }, err); return () => listeners.delete(f);
    }
  });
  const colSnap = (c) => {
    const pre = c + '/', docs = [];
    for (const [k, v] of store) if (k.startsWith(pre) && !k.slice(pre.length).includes('/')) { const id = k.slice(pre.length); docs.push({ id, exists: true, data: () => clone(v) }); }
    return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false } };
  };
  const colRef = (c) => ({
    path: c, doc: (id) => docRef(c + '/' + (id || Math.random().toString(36).slice(2, 16))),
    async get() { await load(); return colSnap(c); },
    onSnapshot(cb, err) {
      let last; const f = () => { const k = ver.get(c) || 0; if (k !== last) { last = k; cb(colSnap(c)); } };
      load().then(() => { listeners.add(f); f(); }, err); return () => listeners.delete(f);
    }
  });
  const db = { collection: colRef, doc: docRef };

  // ---- images (covers you add): kept in the browser's cache, served by sw.js ----
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
  const assets = {
    async upload(blob) {
      const id = 'demo' + Math.random().toString(36).slice(2, 14);
      const c = await caches.open('storytime-demo-blobs');
      await c.put(new Request('_blob/' + id), new Response(blob, { headers: { 'Content-Type': blob.type || 'application/octet-stream' } }));
      return { id, url: '_blob/' + id };
    }
  };

  // ---- book lookups: straight to the sites that allow it from a web page ----
  const OK = /^https:\/\/(openlibrary\.org|covers\.openlibrary\.org|www\.googleapis\.com|books\.google\.com|www\.wikidata\.org|query\.wikidata\.org|[a-z]{2,3}\.wikipedia\.org)\//;
  const mcp = {
    async describeTool() { return { inputSchema: { type: 'object', properties: { url: { type: 'string' }, objective: { type: 'string' } }, required: ['url'] } }; },
    async callTool(server, tool, input) {
      const url = input.url || (input.urls || [])[0];
      if (tool !== 'web_fetch' || !OK.test(url || '')) throw { code: 'tool_error', message: 'not available in the demo' };
      const r = await fetch(url); if (!r.ok) throw { code: 'tool_error', message: 'HTTP ' + r.status };
      return { payload: await r.text() };
    }
  };

  const user = { id: async () => 'demo', canEdit: async () => true, name: async () => '' };
  const NS = { db, assets, mcp, user };
  window.claude = { use: async (n) => { if (n === 'db') await load(); return NS[n] || null; } };

  // start over with the sample library
  window.storytimeDemoReset = async () => {
    resetting = true; clearTimeout(saveT);
    try { localStorage.removeItem(KEY); for (const k of Object.keys(localStorage)) if (k.startsWith('storytime')) localStorage.removeItem(k); } catch (e) { }
    try { await caches.delete('storytime-demo-blobs'); } catch (e) { }
    location.reload();
  };
})();
