/* Storytime for Linux: gives the page the same services it has inside Claude,
   backed by the small local server (server.py): storage, images, web lookups, downloads. */
(() => {
  const H = { 'X-Storytime': '1' };
  const api = (p, o = {}) => fetch(p, { ...o, headers: { ...H, ...(o.headers || {}) } });
  window.__STORYTIME_STANDALONE = true;

  // ---- storage: every document lives at a path; the server writes them to db.json ----
  let store = null, ready = null, pending = [], flushT = 0;
  const listeners = new Set();
  const load = () => ready || (ready = api('/api/db').then(r => r.json()).then(j => { store = new Map(Object.entries(j || {})); }).catch(() => { store = new Map(); }));
  const flush = (keepalive) => {
    clearTimeout(flushT); if (!pending.length) return;
    const ops = pending; pending = [];
    return api('/api/db', { method: 'POST', body: JSON.stringify(ops), headers: { 'Content-Type': 'application/json' }, keepalive: !!keepalive })
      .catch(() => { pending = ops.concat(pending); flushT = setTimeout(flush, 2000); });
  };
  const queue = (op) => { pending.push(op); clearTimeout(flushT); flushT = setTimeout(flush, 150); };
  addEventListener('pagehide', () => flush(true));
  // a change counter per collection, so listeners don't compare the whole library on every save
  const ver = new Map(), bump = (p) => { const c = p.slice(0, p.lastIndexOf('/')); ver.set(c, (ver.get(c) || 0) + 1); };
  const notify = () => listeners.forEach(f => { try { f(); } catch (e) { } });
  const clone = (v) => v == null ? v : JSON.parse(JSON.stringify(v));
  const docSnap = (p) => ({ id: p.split('/').pop(), exists: store.has(p), data: () => clone(store.get(p)), metadata: { fromCache: false } });
  const docRef = (p) => ({
    id: p.split('/').pop(), path: p,
    async get() { await load(); return docSnap(p); },
    async set(v) { await load(); store.set(p, clone(v)); bump(p); queue({ op: 'set', path: p, data: clone(v) }); notify(); },
    async update(v) { await load(); const n = { ...(store.get(p) || {}), ...clone(v) }; store.set(p, n); bump(p); queue({ op: 'set', path: p, data: n }); notify(); },
    async delete() { await load(); store.delete(p); bump(p); queue({ op: 'delete', path: p }); notify(); },
    onSnapshot(cb, err) {
      let last; const f = () => { const s = JSON.stringify(store.get(p) ?? null); if (s !== last) { last = s; cb(docSnap(p)); } };
      load().then(() => { listeners.add(f); f(); }, err); return () => listeners.delete(f);
    }
  });
  const colRef = (c) => ({
    path: c, doc: (id) => docRef(c + '/' + (id || Math.random().toString(36).slice(2, 16))),
    async get() { await load(); return colSnap(c); },
    onSnapshot(cb, err) {
      let last; const f = () => { const k = ver.get(c) || 0; if (k !== last) { last = k; cb(colSnap(c)); } };
      load().then(() => { listeners.add(f); f(); }, err); return () => listeners.delete(f);
    }
  });
  const colSnap = (c) => {
    const pre = c + '/', docs = [];
    for (const [k, v] of store) if (k.startsWith(pre) && !k.slice(pre.length).includes('/')) { const id = k.slice(pre.length); docs.push({ id, exists: true, data: () => clone(v) }); }
    return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false } };
  };
  const db = { collection: colRef, doc: docRef };

  // ---- images ----
  const assets = {
    async upload(blob, o = {}) {
      const r = await api('/_blob', { method: 'POST', body: blob, headers: { 'Content-Type': o.type || blob.type || 'application/octet-stream' } });
      if (!r.ok) throw { code: 'upload_failed' }; return await r.json();
    }
  };

  // ---- web lookups (the page's "web_fetch") ----
  const web = (url, bin) => api('/api/fetch?' + (bin ? 'bin=1&' : '') + 'url=' + encodeURIComponent(url));
  const mcp = {
    async describeTool(server, tool) { return { inputSchema: { type: 'object', properties: { url: { type: 'string' }, objective: { type: 'string' } }, required: ['url'] } }; },
    async callTool(server, tool, input) {
      if (tool !== 'web_fetch') throw { code: 'tool_error', message: 'not available in the Linux app' };
      const url = input.url || (input.urls || [])[0];
      const r = await web(url); if (!r.ok) throw { code: 'tool_error', message: 'HTTP ' + r.status };
      return { payload: await r.text() };
    }
  };

  // ---- the desktop services the page uses: downloads (its curl), icon, badge ----
  const files = new Map();
  const spawn = (cmd, args) => {
    const ev = {}, out = { on: (e, f) => { if (e === 'data') ev.data = f; } };
    (async () => {
      let code = 0;
      try {
        if (cmd !== 'curl') throw 0;
        const url = args[args.length - 1], o = args.indexOf('-o');
        const r = await web(url, o >= 0);
        if (!r.ok) code = 22;
        else if (o >= 0) files.set(args[o + 1], new Uint8Array(await r.arrayBuffer()));
        else { const t = await r.text(); ev.data && ev.data(t); }
      } catch (e) { code = 1; }
      ev.close && ev.close(code);
    })();
    return { stdout: out, stderr: { on() { } }, on: (e, f) => { ev[e] = f; }, kill: async () => { } };
  };
  const toB64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  const setIcon = async (src) => { let l = document.querySelector('link[rel=icon]'); if (!l) { l = document.createElement('link'); l.rel = 'icon'; document.head.append(l); } l.href = typeof src === 'string' ? src : URL.createObjectURL(src); return {}; };
  const baseTitle = () => document.title.replace(/^\(\d+\)\s*/, '');
  const desktop = {
    window: { setOptions: async () => ({ applied: 'now' }), show: async () => { } },
    app: { dock: { setIcon, setBadge: async (t) => { document.title = (t ? '(' + t + ') ' : '') + baseTitle(); return true; } } },
    os: { platform: async () => 'linux', tmpdir: async () => '/tmp' },
    Menu: { setApplicationMenu: async () => { } },
    permissions: { state: async () => 'granted', request: async () => ({ 'full-access': 'granted' }), manage: async () => { } },
    fs: {
      mkdir: async () => { },
      readFile: async (p, enc) => { if (!files.has(p)) throw new Error('ENOENT'); const u = files.get(p); return enc === 'base64' ? toB64(u) : new TextDecoder().decode(u); },
      rm: async (p) => { files.delete(p); }
    },
    childProcess: { spawn }
  };

  const user = { id: async () => 'local', canEdit: async () => true, name: async () => '' };
  const NS = { db, assets, mcp, desktop, user };
  window.claude = { use: async (n) => { if (n === 'db') await load(); return NS[n] || null; } };

  // keep the local server running while this window is open
  // keep the local server awake; if a newer version of Storytime has taken over, reload to get it
  // and if the library changed on another computer (a shared sync folder), tell the page so it can refresh
  let build = null, ext = null;
  const ping = () => api('/api/ping').then(r => r.json()).then(j => {
    const b = (j && j.build) || '';
    if (build === null) build = b; else if (b && b !== build) location.reload();
    const x = j && j.ext;
    if (ext === null || x === undefined) ext = x; else if (x !== ext && !pending.length) { ext = x; window.dispatchEvent(new Event('storytime-library-changed')); }
  }).catch(() => { });
  ping(); setInterval(ping, 15000);
})();
