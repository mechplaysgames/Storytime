/* Storytime's desktop apps: gives the page the same services it has inside Claude, backed by the small
   local server (windows/, in Go): storage, images, web lookups, downloads, live changes between devices. */
(() => {
  // each open page has its own name, so the server doesn't send a page back its own changes
  const PAGE = Math.random().toString(36).slice(2, 12);
  const H = { 'X-Storytime': '1', 'X-Storytime-Page': PAGE };
  const api = (p, o = {}) => fetch(p, { ...o, headers: { ...H, ...(o.headers || {}) } });
  // the background checks give up after a while, so one answer that never comes can't stop them for good
  const quick = (p, ms) => api(p, typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? { signal: AbortSignal.timeout(ms) } : {});
  window.__STORYTIME_STANDALONE = true;

  // ---- storage: every document lives at a path; the server writes them to db.json ----
  // pending: changes not sent yet; sending: on their way; acked: arrived while an answer from the server was on its way
  let store = null, ready = null, pending = [], sending = [], acked = [], flushT = 0, rev = -1;
  const listeners = new Set();
  // On a phone (opened over the Wi-Fi), the library and any unsent changes are also kept on the phone,
  // so it keeps working when the Wi-Fi drops while Storytime is open: changes wait there and go to the
  // computer when it's back. Each change carries its time, so a newer change made on the computer wins.
  const PHONE = !/^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname);
  const idb = (() => {
    let dbp = null;
    const open = () => dbp || (dbp = new Promise((res, rej) => { const r = indexedDB.open('storytime-phone', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
    const tx = (mode, f) => open().then(d => new Promise((res, rej) => { const t = d.transaction('kv', mode), st = t.objectStore('kv'), q = f(st); t.oncomplete = () => res(q && q.result); t.onerror = t.onabort = () => rej(t.error); }));
    return { get: k => tx('readonly', st => st.get(k)).catch(() => undefined), set: (k, v) => tx('readwrite', st => st.put(v, k)).catch(() => { }),
      put: (k, v) => tx('readwrite', st => st.put(v, k)), del: k => tx('readwrite', st => st.delete(k)).catch(() => { }) };
  })();
  // books kept on this phone to read without the computer: each file as a blob, and a list of them
  if (PHONE) {
    const key = (id) => 'file:' + id, list = async () => (await idb.get('files')) || [];
    window.__storytimeKept = {
      list, get: (id) => idb.get(key(id)),
      put: async (rec, blob) => { await idb.put(key(rec.id), blob); await idb.put('files', (await list()).filter(x => x.id !== rec.id).concat(rec)); },
      del: async (id) => { await idb.put('files', (await list()).filter(x => x.id !== id)); await idb.del(key(id)); }
    };
    // from the secure address, the page itself is kept too, so Storytime opens anywhere
    if (window.isSecureContext && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => { });
  }
  // each profile on this device keeps its own copy (see the People settings)
  const WHO = (() => { try { const w = localStorage.getItem('storytime-who'); return w && w !== 'main' ? ':' + w : ''; } catch (e) { return ''; } })();
  // a save says whose it is: after a switch of profile (here, or in another window of this browser), what this page
  // still has to send isn't the new person's. It waits, noted below, for the one who made it
  window.__storytimeWho = (id) => { H['X-Storytime-Who'] = id; };
  try { window.__storytimeWho(localStorage.getItem('storytime-who') || 'main'); } catch (e) { }
  const pick = () => window.dispatchEvent(new Event('storytime-pick'));
  let offline = false, snapT = 0;
  const setOffline = (v) => { if (v !== offline) { offline = v; window.dispatchEvent(new Event(v ? 'storytime-offline' : 'storytime-online')); } };
  let unsaved = false;
  const setUnsaved = (v) => { if (v !== unsaved) { unsaved = v; window.dispatchEvent(new CustomEvent('storytime-unsaved', { detail: v })); } };
  addEventListener('beforeunload', (e) => { if (unsaved) e.preventDefault(); });
  // The window is closing, or going out of sight (a phone may stop the page there): what's saved now goes at once,
  // and is also noted in this browser, in case it doesn't arrive. The next page opened here sends what's noted;
  // sending a change twice does no harm, as each carries its time.
  const NOTE = 'storytime-unsent' + WHO + '.'; let closing = false, noted = false;
  const note = () => { const ops = sending.concat(pending); if (ops.length) try { localStorage.setItem(NOTE + PAGE, JSON.stringify(ops)); noted = true; } catch (e) { } };
  const unnote = () => { if (noted && !pending.length && !sending.length) try { localStorage.removeItem(NOTE + PAGE); noted = false; } catch (e) { } };
  const notedBefore = () => {
    const ops = [];
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith(NOTE)) {
        try { ops.push(...JSON.parse(localStorage.getItem(k)).filter(o => o && o.path && o.t)); } catch (e) { }
        localStorage.removeItem(k);
      }
    } catch (e) { }
    return ops;
  };

  // ---- a change to a book is sent as just what changed in it, so what another device changed meanwhile is kept ----
  // lists are sent entry by entry; this is what tells one entry from another (windows/merge.go has the same list)
  const LISTS = { hl: 'id', bm: 'id', thoughts: 'id', abm: 'id', log: 'd', reads: 'f', sessions: '' };
  const js = (v) => JSON.stringify(v === undefined ? null : v);
  // (the same values in another order are no change)
  const flat = (v) => JSON.stringify(v === undefined ? null : v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort((a, b) => a[0] < b[0] ? -1 : 1)) : x);
  const same = (a, b) => js(a) === js(b) || (!!a && typeof a === 'object' && flat(a) === flat(b));
  const itemKey = (l, x) => LISTS[l] ? (x && typeof x[LISTS[l]] === 'string' ? x[LISTS[l]] : '') : !x ? '' : 'r' in x ? x.d + '|r' : [x.d, js(x.m), js(x.p0), js(x.p1)].join('|');
  const byKey = (l, a) => { const m = new Map(); for (const x of a) { const k = itemKey(l, x); if (!k || m.has(k)) return null; m.set(k, x); } return m; };
  const diff = (a, b) => {
    const data = {}, gone = [], lists = {}; let any = false;
    for (const k of Object.keys(b)) {
      if (k in a && same(a[k], b[k])) continue;
      const x = k in LISTS && Array.isArray(b[k]) && (a[k] == null || Array.isArray(a[k])) ? byKey(k, a[k] || []) : null, y = x && byKey(k, b[k]);
      if (y) {
        const set = [], del = [];
        for (const [i, v] of y) if (!x.has(i) || !same(x.get(i), v)) set.push(v);
        for (const i of x.keys()) if (!y.has(i)) del.push(i);
        if (set.length || del.length || a[k] == null) { lists[k] = { set, del }; any = true; }
      } else { data[k] = b[k]; any = true; }
    }
    for (const k of Object.keys(a)) if (!(k in b)) { gone.push(k); any = true; }
    if ('progress' in data && 'mode' in b) data.mode = b.mode;   // pages, percent or minutes: one means nothing without the other
    return any ? { data, gone, lists, st: a.status } : null;
  };
  const patched = (doc, op) => {
    const n = { ...doc, ...op.data };
    for (const k of op.gone || []) delete n[k];
    for (const [l, p] of Object.entries(op.lists || {})) {
      const m = new Map((Array.isArray(n[l]) ? n[l] : []).map((x, i) => [itemKey(l, x) || '#' + i, x]));
      for (const k of p.del || []) m.delete(k);
      for (const x of p.set || []) m.set(itemKey(l, x), x);
      n[l] = [...m.values()]; const by = l === 'reads' ? 'f' : l === 'log' || l === 'sessions' ? 'd' : '';
      if (by) n[l].sort((x, y) => String(x[by]) < String(y[by]) ? -1 : String(x[by]) > String(y[by]) ? 1 : 0);
    }
    return n;
  };
  const saveSnap = () => { if (!PHONE) return; clearTimeout(snapT); snapT = setTimeout(() => idb.set('snap' + WHO, Object.fromEntries(store)), 1500); };
  const saveQueue = () => { if (PHONE) idb.set('queue' + WHO, sending.concat(pending)); };
  const apply = (op) => { if (op.op === 'delete') store.delete(op.path); else if (op.op === 'set') store.set(op.path, op.data); else if (op.op === 'patch' && store.has(op.path)) store.set(op.path, patched(store.get(op.path), op)); };
  const load = () => ready || (ready = (async () => {
    // changes from before that the computer may not have had go first, so the library that comes back has them in
    // their place: one that did arrive, or is older than what's there now, mustn't show on top
    const waiting = notedBefore(), had = new Set(waiting.map(js));
    for (const o of PHONE ? (await idb.get('queue' + WHO)) || [] : []) if (!had.has(js(o))) waiting.push(o);
    waiting.sort((a, b) => a.t - b.t);
    if (waiting.length) { pending = waiting.concat(pending); note(); await Promise.race([flush(), new Promise(r => setTimeout(r, 8000))]); }
    let j = null;
    let who = false;
    try { const r = await api('/api/db'); if (r.status === 409) who = true; if (!r.ok) throw 0; j = await r.json(); rev = +(r.headers.get('X-Storytime-Rev') ?? -1); } catch (e) { j = null; }
    if (who) { store = new Map(); pick(); return; }   // this device has to choose who's reading again
    if (j) store = new Map(Object.entries(j || {}));
    else if (PHONE) { const snap = await idb.get('snap' + WHO); store = new Map(Object.entries(snap || {})); setOffline(true); }
    else store = new Map();
    // the ones that still couldn't be sent
    sending.concat(pending).forEach(apply);
    saveSnap();
  })());
  // (a browser sends at most 64 KB from a page that's closing, and refuses more outright)
  const FITS = 20000;
  // the page is closing with more than fits: what fits goes by itself, a book's own fields (the page you're on)
  // before its lists. The rest is tried too, and is noted for next time
  const leaving = () => {
    if (js(pending).length < FITS) return flush(true);
    const parts = pending.flatMap(o => o.op === 'patch' && js(o.lists).length > 2000 ? [{ ...o, lists: {} }, { ...o, data: {}, gone: [] }] : [o]), small = [], rest = [];
    let n = 2; for (const o of parts) { const l = js(o).length + 1; if (n + l < FITS && !rest.some(x => x.path === o.path && x.op !== 'patch')) { small.push(o); n += l; } else rest.push(o); }
    for (const some of [small, rest]) { pending = some; flush(true); }
  };
  const flush = (keepalive) => {
    clearTimeout(flushT); if (!pending.length) return;
    const ops = pending; pending = []; sending = sending.concat(ops);
    const back = () => { sending = sending.filter(o => !ops.includes(o)); };
    const again = () => { back(); pending = ops.concat(pending); saveQueue(); if (closing) note(); };
    const body = JSON.stringify(ops);
    return api('/api/db', { method: 'POST', body, headers: { 'Content-Type': 'application/json' }, keepalive: keepalive === true && body.length < FITS })
      .then(r => { if (r.status === 409) { again(); pick(); return; } 
        // reached, but the computer couldn't write it down (its disk is full, the library's drive is gone): say so and keep trying
        if (r.status === 507) { again(); setUnsaved(true); flushT = setTimeout(flush, 5000); return; }
        if (!r.ok) throw 0; back(); if (liveBusy) acked.push(...ops); setOffline(false); setUnsaved(false); saveQueue(); unnote(); })
      .catch(() => { again(); if (PHONE) setOffline(true); flushT = setTimeout(flush, PHONE ? 5000 : 2000); });
  };
  const queue = (op) => {
    op.t = Date.now(); pending.push(op); saveQueue(); saveSnap(); clearTimeout(flushT);
    // (the page is on its way out: a timer wouldn't get its turn)
    if (closing) { note(); leaving(); } else flushT = setTimeout(flush, 150);
  };
  addEventListener('online', () => { if (pending.length) flush(); });
  window.__storytimeFlush = () => Promise.resolve(flush()).catch(() => { });
  // (the reader and the player save the place from the same events, after this: queue sends those)
  const leave = () => { closing = true; note(); leaving(); };
  addEventListener('pagehide', leave);
  addEventListener('pageshow', () => { closing = false; });
  document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); else closing = false; });
  // a change counter per collection, so listeners don't compare the whole library on every save
  // and one per entry, so a listener can be told just which entries changed since it last heard (a big library
  // then isn't copied over again when one book changes)
  let seq = 0; const dver = new Map();
  const ver = new Map(), bump = (p) => { const c = p.slice(0, p.lastIndexOf('/')); ver.set(c, (ver.get(c) || 0) + 1); dver.set(p, ++seq); };
  const notify = () => listeners.forEach(f => { try { f(); } catch (e) { } });
  const clone = (v) => v == null ? v : JSON.parse(JSON.stringify(v));
  const docSnap = (p) => ({ id: p.split('/').pop(), exists: store.has(p), data: () => clone(store.get(p)), metadata: { fromCache: false } });
  const docRef = (p) => ({
    id: p.split('/').pop(), path: p,
    async get() { await load(); return docSnap(p); },
    async set(v) {
      await load(); const cur = store.get(p), n = clone(v), d = cur && p.startsWith('books/') ? diff(cur, n) : null;
      store.set(p, n); bump(p);
      if (d) queue({ op: 'patch', path: p, ...d }); else if (!cur || !p.startsWith('books/')) queue({ op: 'set', path: p, data: clone(v) });
      notify();
    },
    async update(v) { await load(); await docRef(p).set({ ...(store.get(p) || {}), ...clone(v) }); },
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
      let last, seen = -1; const f = () => { const k = ver.get(c) || 0; if (k !== last) { last = k; const since = seen; seen = seq; cb(colSnap(c, since)); } };
      load().then(() => { listeners.add(f); f(); }, err); return () => listeners.delete(f);
    }
  });
  const inCol = (pre, k) => k.startsWith(pre) && !k.slice(pre.length).includes('/');
  const colSnap = (c, since = -1) => {
    const pre = c + '/', docs = [];
    for (const [k, v] of store) if (inCol(pre, k)) { const id = k.slice(pre.length); docs.push({ id, exists: true, data: () => clone(v) }); }
    // what changed since this listener last heard: Firestore's docChanges(), with incremental set when it's
    // only those (the first snapshot has every entry as added)
    const docChanges = () => {
      if (since < 0) return docs.map(doc => ({ type: 'added', doc }));
      const out = [];
      for (const [k, s] of dver) if (s > since && inCol(pre, k)) {
        const id = k.slice(pre.length), v = store.get(k);
        out.push(store.has(k) ? { type: 'modified', doc: { id, exists: true, data: () => clone(v) } } : { type: 'removed', doc: { id, exists: false, data: () => undefined } });
      }
      return out;
    };
    return { docs, size: docs.length, empty: !docs.length, incremental: since >= 0, docChanges, metadata: { fromCache: false } };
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
  // (wait: give up after so many seconds; the server says 504 then)
  const web = (url, bin, wait) => api('/api/fetch?' + (bin ? 'bin=1&' : '') + (wait > 0 ? 'wait=' + Math.ceil(wait) + '&' : '') + 'url=' + encodeURIComponent(url));
  const mcp = {
    async describeTool(server, tool) { return { inputSchema: { type: 'object', properties: { url: { type: 'string' }, objective: { type: 'string' }, wait: { type: 'number' } }, required: ['url'] } }; },
    async callTool(server, tool, input) {
      if (tool !== 'web_fetch') throw { code: 'tool_error', message: 'not available in the Linux app' };
      const url = input.url || (input.urls || [])[0];
      const r = await web(url, false, input.wait); if (!r.ok) throw { code: 'tool_error', message: 'HTTP ' + r.status };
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
        const url = args[args.length - 1], o = args.indexOf('-o'), m = args.indexOf('--max-time');
        const r = await web(url, o >= 0, m >= 0 ? +args[m + 1] : 0);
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
  // ---- live: what other devices and windows change shows up here within a few seconds ----
  // Every 4 seconds, while this page is on screen, ask the server what changed since we last looked; it sends
  // just those entries, as this profile sees them. What this page has changed and the server may not have had yet is
  // put on top of what comes, so neither hides the other. True if there was any: then the same is asked for again,
  // once those changes have arrived. After something bigger than an edit (another computer's copy arriving through a
  // sync folder, a restored backup, profiles changing) the whole library comes.
  const take = (docs) => {
    const mine = new Map(); for (const o of acked.concat(sending, pending)) mine.set(o.path, (mine.get(o.path) || []).concat(o));
    let any = false, over = false;
    for (let [k, v] of Object.entries(docs)) {
      const own = mine.get(k);
      if (own) {
        over = true;
        for (const o of own) v = o.op === 'set' ? o.data : o.op === 'delete' ? null : v == null ? null : patched(v, o);
        if (v == null) pending = pending.filter(o => o.path !== k || o.op !== 'patch');   // taken out elsewhere
      }
      const cur = store.has(k) ? JSON.stringify(store.get(k)) : 'null', nv = v == null ? 'null' : JSON.stringify(v);
      if (cur === nv) continue;
      if (v == null) store.delete(k); else store.set(k, v);
      bump(k); any = true;
    }
    if (any) { saveSnap(); notify(); }
    return over;
  };
  let liveBusy = false;
  const live = async () => {
    if (liveBusy || !store || offline || document.hidden) return;   // (rev -1: opened without the server, so all of it)
    liveBusy = true; acked = [];
    try {
      const r = await quick('/api/changes?since=' + rev + '&page=' + PAGE, 20000);
      if (!r.ok) return;
      const j = await r.json();
      if (j.reset) {
        const r2 = await quick('/api/db', 60000); if (!r2.ok) return;
        const all = await r2.json(), docs = { ...all };
        for (const k of store.keys()) if (!(k in all)) docs[k] = null;
        take(docs); rev = +(r2.headers.get('X-Storytime-Rev') ?? j.rev);
      } else if (!(j.docs && take(j.docs))) rev = j.rev;
    } catch (e) { } finally { liveBusy = false; acked = []; }
  };
  setInterval(live, 4000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) live(); });
  window.__storytimeLive = live;

  const NS = { db, assets, mcp, desktop, user };
  window.claude = { use: async (n) => { if (n === 'db') await load(); return NS[n] || null; } };

  // keep the local server running while this window is open
  // keep the local server awake; if a newer version of Storytime has taken over, reload to get it
  // and if the library changed on another computer (a shared sync folder), bring the changes in where you are
  // (it used to reload the whole window, which with a big library looked like Storytime had frozen)
  let build = null, ext = null;
  const ping = () => quick('/api/ping', 10000).then(r => r.json()).then(j => {
    const b = (j && j.build) || '';
    if (build === null) build = b; else if (b && b !== build) location.reload();
    const x = j && j.ext;
    if (ext === null || x === undefined) ext = x; else if (x !== ext && !pending.length && !sending.length) { ext = x; if (!liveBusy) rev = -1; live(); window.dispatchEvent(new Event('storytime-library-changed')); }
    if (offline) { setOffline(false); if (pending.length) flush(); }
  }).catch(() => { if (PHONE) setOffline(true); });
  ping(); setInterval(ping, 15000);
})();
