// Storytime as a Linux desktop app: its own window instead of a browser tab.
// It runs the same local server as the Windows and Mac apps (built from windows/), so the
// library lives in the same place as the small AppImage's: ~/.local/share/storytime.
'use strict';
const { app, BrowserWindow, Menu, shell } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const dataDir = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'storytime');
const serverBin = app.isPackaged ? path.join(process.resourcesPath, 'storytime-server') : path.join(__dirname, 'server', 'storytime-server');
const smoke = !!process.env.STORYTIME_SMOKE; // CI: open, check the page loaded, quit

// Ubuntu 24.04 and others block the sandbox Chromium needs inside an AppImage; there it has to run without it
try {
  if (process.env.APPIMAGE && fs.readFileSync('/proc/sys/kernel/apparmor_restrict_unprivileged_userns', 'utf8').trim() === '1') {
    app.commandLine.appendSwitch('no-sandbox');
  }
} catch (e) { /* no such setting: the normal sandbox works */ }

app.setName('Storytime');
let win = null, child = null, server = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(start);
}

const read = f => { try { return fs.readFileSync(path.join(dataDir, f), 'utf8').trim(); } catch (e) { return ''; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function ping(port, token) {
  return new Promise(resolve => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/ping', timeout: 2000,
      headers: { 'X-Storytime': '1', Cookie: `st_${port}=${token}` } }, res => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

function startServer() {
  if (child) return;
  child = spawn(serverBin, ['--no-window'], { stdio: 'ignore' });
  child.on('exit', () => { child = null; });
  child.on('error', () => { child = null; });
}

// the server writes its port and this user's key into the data folder; wait until it answers
async function waitForServer() {
  for (let i = 0; i < 120; i++) {
    const port = +read('port'), token = read('token');
    if (port && token && await ping(port, token)) return { port, token };
    await sleep(150);
  }
  return null;
}

function bounds() {
  try { return JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'window.json'), 'utf8')); } catch (e) { return {}; }
}

async function start() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Storytime', submenu: [{ role: 'reload' }, { role: 'togglefullscreen' }, { type: 'separator' }, { role: 'quit' }] },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' }, { role: 'toggleDevTools' }] },
  ]));
  const b = bounds();
  win = new BrowserWindow({
    width: b.width || 1280, height: b.height || 860, x: b.x, y: b.y, minWidth: 420, minHeight: 500,
    title: 'Storytime', icon: path.join(__dirname, 'icon.png'), backgroundColor: '#f7f4ee', autoHideMenuBar: true, show: false,
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: true },
  });
  if (b.maximized) win.maximize();
  win.once('ready-to-show', () => { if (!smoke) win.show(); });
  win.on('close', () => {
    try { fs.writeFileSync(path.join(app.getPath('userData'), 'window.json'), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() })); } catch (e) { }
  });
  win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><title>Storytime</title><body style="font:16px system-ui;background:#f7f4ee;color:#5a5348;display:grid;place-items:center;height:100vh;margin:0">Opening your library…</body>'));

  startServer();
  server = await waitForServer();
  if (!server) {
    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><title>Storytime</title><body style="font:16px system-ui;margin:3em">Storytime couldn’t start its library. Close this window and try again.</body>'));
    if (smoke) { console.log('SMOKE FAIL: server did not start'); app.exit(1); }
    return;
  }
  const origin = () => `http://127.0.0.1:${server.port}`;
  // links to websites open in your normal browser, not in this window
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(origin())) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  if (smoke) {
    win.webContents.on('did-finish-load', async () => {
      if (!win.webContents.getURL().startsWith(origin())) return;
      await sleep(3000);
      const ok = await win.webContents.executeJavaScript("document.title==='Storytime'&&!!document.getElementById('navLib')&&!!window.__STORYTIME_STANDALONE").catch(() => false);
      console.log(ok ? 'SMOKE OK' : 'SMOKE FAIL: page did not load');
      app.exit(ok ? 0 : 1);
    });
    setTimeout(() => { console.log('SMOKE FAIL: timed out'); app.exit(1); }, 60000);
  }
  win.loadURL(`${origin()}/?t=${server.token}`);

  // if the server stops (another copy of Storytime took over, or it crashed), bring one back
  let misses = 0;
  setInterval(async () => {
    const port = +read('port'), token = read('token');
    if (port && token && await ping(port, token)) { misses = 0; if (port !== server.port) { server = { port, token }; win.loadURL(`http://127.0.0.1:${port}/?t=${token}`); } return; }
    if (++misses < 2) return;
    misses = 0; startServer();
    const s = await waitForServer();
    if (s) { server = s; win.loadURL(`http://127.0.0.1:${s.port}/?t=${s.token}`); }
  }, 10000);
}

app.on('window-all-closed', () => app.quit());
app.on('quit', () => { if (child) child.kill(); });
