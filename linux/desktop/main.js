// Storytime as a desktop app (Linux and Mac): its own window instead of a browser tab.
// It runs the same local server as the Windows and Mac apps (built from windows/), so the
// library lives in the same place as the other versions': ~/.local/share/storytime on Linux,
// ~/Library/Application Support/Storytime on a Mac.
'use strict';
const { app, BrowserWindow, Menu, Tray, shell, screen, powerMonitor } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const mac = process.platform === 'darwin';
const dataDir = mac ? path.join(os.homedir(), 'Library', 'Application Support', 'Storytime')
  : path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'storytime');
const serverBin = app.isPackaged ? path.join(process.resourcesPath, 'storytime-server') : path.join(__dirname, 'server', 'storytime-server');
const smoke = !!process.env.STORYTIME_SMOKE; // CI: open, check the page loaded, quit

// Ubuntu 24.04 and others block the sandbox Chromium needs inside an AppImage; there it has to run without it
try {
  if (process.env.APPIMAGE && fs.readFileSync('/proc/sys/kernel/apparmor_restrict_unprivileged_userns', 'utf8').trim() === '1') {
    app.commandLine.appendSwitch('no-sandbox');
  }
} catch (e) { /* no such setting: the normal sandbox works */ }

// On a Wayland desktop (KDE Plasma, GNOME), Chromium's own Wayland support can stop drawing a window, and the
// page with it, after the window has been in the background (alt-tabbed away from): Storytime then looked
// frozen until it was restarted. It runs through XWayland instead, which every Wayland desktop has and where
// this doesn't happen. STORYTIME_WAYLAND=1 runs it on Wayland itself (sharper with fractional scaling).
// Electron (since 38) picks Wayland before this file runs, so setting it from here is too late: Storytime starts itself
// again at once with --ozone-platform=x11 on its command line, where it counts (before taking the
// one-copy-only lock, so the new copy can take it). A second start never happens twice.
const wantX11 = process.platform === 'linux' && !mac && process.env.STORYTIME_WAYLAND !== '1' && (!process.env.STORYTIME_SMOKE || !!process.env.STORYTIME_SMOKE_RESTART) &&
  (process.env.XDG_SESSION_TYPE === 'wayland' || !!process.env.WAYLAND_DISPLAY) && !!process.env.DISPLAY;
const hasX11Arg = process.argv.some(a => a === '--ozone-platform=x11');
let restartingForX11 = false;
if (wantX11 && !hasX11Arg && !process.env.STORYTIME_X11_RESTART && (process.env.APPIMAGE || app.isPackaged)) {
  try {
    const exe = process.env.APPIMAGE || process.execPath;
    const args = [...process.argv.slice(1).filter(a => !a.startsWith('--ozone-platform')), '--ozone-platform=x11'];
    spawn(exe, args, { detached: true, stdio: 'ignore', env: { ...process.env, STORYTIME_X11_RESTART: '1' } }).unref();
    restartingForX11 = true;
    app.exit(0);
  } catch (e) { /* couldn't: carry on, on Wayland */ }
}
if (wantX11) app.commandLine.appendSwitch('ozone-platform', 'x11');
delete process.env.STORYTIME_X11_RESTART; // so a later restart (after an update) checks again
// pictures drawn in the page (cover colours, resized covers) are worked out on the processor, not the graphics
// card: asking the graphics card for them can wait forever while the window isn't on screen
app.commandLine.appendSwitch('disable-accelerated-2d-canvas');
// read aloud: on Linux the voices come from the computer's speech service (Speech Dispatcher), which is only
// looked for when asked
if (process.platform === 'linux') app.commandLine.appendSwitch('enable-speech-dispatcher');

app.setName('Storytime');
let win = null, child = null, server = null, tray = null, watching = false, quitting = false;
// started at login with --background (More → Use away from home): no window, just the library for your devices
const background = process.argv.includes('--background');

if (restartingForX11) {
  // this copy is ending; the one just started takes over
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } else openWindow(); });
  app.whenReady().then(start);
  // a Mac keeps an app in the Dock with its window closed (Use away from home): a click there opens it again
  // (once it has started: a Mac also sends this at launch, and starting at login opens no window)
  app.on('activate', () => { if (server) openWindow(); });
}

const read = f => { try { return fs.readFileSync(path.join(dataDir, f), 'utf8').trim(); } catch (e) { return ''; } };

// a short log of crashes and hangs, so a problem can be traced afterwards: desktop.log in the data folder
const logFile = path.join(dataDir, 'desktop.log');
function log(...a) {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    try { if (fs.statSync(logFile).size > 256 * 1024) fs.renameSync(logFile, logFile + '.old'); } catch (e) { }
    fs.appendFileSync(logFile, new Date().toISOString() + ' ' + a.join(' ') + '\n');
  } catch (e) { }
}
app.on('child-process-gone', (e, d) => log('helper process stopped:', d.type, d.reason, d.exitCode, d.name || ''));
const sleep = ms => new Promise(r => setTimeout(r, ms));

function ping(port, token) {
  return new Promise(resolve => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/ping', timeout: 8000,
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
  let b;
  try { b = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'window.json'), 'utf8')) || {}; } catch (e) { return {}; }
  // left on a screen that isn't there any more (a monitor unplugged): the same size, where it can be seen
  const seen = Number.isFinite(b.x) && Number.isFinite(b.y) && screen.getAllDisplays().some(({ workArea: a }) =>
    b.x + b.width > a.x + 80 && b.x < a.x + a.width - 80 && b.y > a.y - 40 && b.y < a.y + a.height - 40);
  if (!seen) { delete b.x; delete b.y; }
  return b;
}

// the window's own words (menu, loading and error screens) in the page's language: its More → Language
// choice once the page has loaded, the computer's language before that
const TEXT = {
  en: { open: 'Open Storytime', edit: 'Edit', view: 'View', reload: 'Reload', full: 'Toggle Full Screen', quit: 'Quit', undo: 'Undo', redo: 'Redo', cut: 'Cut', copy: 'Copy', paste: 'Paste', all: 'Select All', zin: 'Zoom In', zout: 'Zoom Out', zreset: 'Actual Size', dev: 'Toggle Developer Tools', opening: 'Opening your library…', failed: 'Storytime couldn’t start its library. Close this window and try again.' },
  es: { open: 'Abrir Storytime', edit: 'Edición', view: 'Ver', reload: 'Recargar', full: 'Pantalla completa', quit: 'Salir', undo: 'Deshacer', redo: 'Rehacer', cut: 'Cortar', copy: 'Copiar', paste: 'Pegar', all: 'Seleccionar todo', zin: 'Acercar', zout: 'Alejar', zreset: 'Tamaño real', dev: 'Herramientas de desarrollo', opening: 'Abriendo tu biblioteca…', failed: 'Storytime no pudo iniciar su biblioteca. Cierra esta ventana e inténtalo de nuevo.' },
  ru: { open: 'Открыть Storytime', edit: 'Правка', view: 'Вид', reload: 'Перезагрузить', full: 'Во весь экран', quit: 'Выйти', undo: 'Отменить', redo: 'Повторить', cut: 'Вырезать', copy: 'Копировать', paste: 'Вставить', all: 'Выделить всё', zin: 'Увеличить', zout: 'Уменьшить', zreset: 'Обычный размер', dev: 'Инструменты разработчика', opening: 'Открываем библиотеку…', failed: 'Storytime не смог открыть библиотеку. Закройте окно и попробуйте снова.' },
  fr: { open: 'Ouvrir Storytime', edit: 'Édition', view: 'Affichage', reload: 'Recharger', full: 'Plein écran', quit: 'Quitter', undo: 'Annuler', redo: 'Rétablir', cut: 'Couper', copy: 'Copier', paste: 'Coller', all: 'Tout sélectionner', zin: 'Zoom avant', zout: 'Zoom arrière', zreset: 'Taille réelle', dev: 'Outils de développement', opening: 'Ouverture de votre bibliothèque…', failed: 'Storytime n’a pas pu ouvrir sa bibliothèque. Fermez cette fenêtre et réessayez.' },
  de: { open: 'Storytime öffnen', edit: 'Bearbeiten', view: 'Ansicht', reload: 'Neu laden', full: 'Vollbild', quit: 'Beenden', undo: 'Rückgängig', redo: 'Wiederholen', cut: 'Ausschneiden', copy: 'Kopieren', paste: 'Einfügen', all: 'Alles auswählen', zin: 'Vergrößern', zout: 'Verkleinern', zreset: 'Originalgröße', dev: 'Entwicklerwerkzeuge', opening: 'Deine Bibliothek wird geöffnet …', failed: 'Storytime konnte seine Bibliothek nicht starten. Schließe dieses Fenster und versuch es erneut.' },
  pt: { open: 'Abrir o Storytime', edit: 'Editar', view: 'Exibir', reload: 'Recarregar', full: 'Tela cheia', quit: 'Sair', undo: 'Desfazer', redo: 'Refazer', cut: 'Recortar', copy: 'Copiar', paste: 'Colar', all: 'Selecionar tudo', zin: 'Aumentar zoom', zout: 'Diminuir zoom', zreset: 'Tamanho real', dev: 'Ferramentas de desenvolvedor', opening: 'Abrindo sua biblioteca…', failed: 'O Storytime não conseguiu abrir a biblioteca. Feche esta janela e tente de novo.' },
  it: { open: 'Apri Storytime', edit: 'Modifica', view: 'Visualizza', reload: 'Ricarica', full: 'Schermo intero', quit: 'Esci', undo: 'Annulla', redo: 'Ripeti', cut: 'Taglia', copy: 'Copia', paste: 'Incolla', all: 'Seleziona tutto', zin: 'Ingrandisci', zout: 'Riduci', zreset: 'Dimensioni reali', dev: 'Strumenti per sviluppatori', opening: 'Apertura della tua libreria…', failed: 'Storytime non è riuscito ad aprire la tua libreria. Chiudi questa finestra e riprova.' },
  ja: { open: 'Storytime を開く', edit: '編集', view: '表示', reload: '再読み込み', full: '全画面', quit: '終了', undo: '元に戻す', redo: 'やり直す', cut: '切り取り', copy: 'コピー', paste: '貼り付け', all: 'すべて選択', zin: '拡大', zout: '縮小', zreset: '実際のサイズ', dev: '開発者ツール', opening: 'ライブラリを開いています…', failed: 'Storytime はライブラリを開けませんでした。このウィンドウを閉じて、もう一度お試しください。' },
  zh: { open: '打开 Storytime', edit: '编辑', view: '视图', reload: '重新加载', full: '全屏', quit: '退出', undo: '撤销', redo: '重做', cut: '剪切', copy: '复制', paste: '粘贴', all: '全选', zin: '放大', zout: '缩小', zreset: '实际大小', dev: '开发者工具', opening: '正在打开你的书库…', failed: 'Storytime 无法打开你的书库。请关闭此窗口后重试。' },
  ko: { open: 'Storytime 열기', edit: '편집', view: '보기', reload: '새로 고침', full: '전체 화면', quit: '종료', undo: '실행 취소', redo: '다시 실행', cut: '잘라내기', copy: '복사', paste: '붙여넣기', all: '모두 선택', zin: '확대', zout: '축소', zreset: '실제 크기', dev: '개발자 도구', opening: '서재를 여는 중…', failed: 'Storytime이 서재를 열지 못했어요. 이 창을 닫고 다시 해 보세요.' },
  pl: { open: 'Otwórz Storytime', edit: 'Edycja', view: 'Widok', reload: 'Wczytaj ponownie', full: 'Pełny ekran', quit: 'Zakończ', undo: 'Cofnij', redo: 'Ponów', cut: 'Wytnij', copy: 'Kopiuj', paste: 'Wklej', all: 'Zaznacz wszystko', zin: 'Powiększ', zout: 'Pomniejsz', zreset: 'Rzeczywisty rozmiar', dev: 'Narzędzia deweloperskie', opening: 'Otwieram bibliotekę…', failed: 'Storytime nie mógł otworzyć biblioteki. Zamknij to okno i spróbuj ponownie.' },
  nl: { open: 'Storytime openen', edit: 'Bewerken', view: 'Beeld', reload: 'Opnieuw laden', full: 'Volledig scherm', quit: 'Afsluiten', undo: 'Ongedaan maken', redo: 'Opnieuw', cut: 'Knippen', copy: 'Kopiëren', paste: 'Plakken', all: 'Alles selecteren', zin: 'Inzoomen', zout: 'Uitzoomen', zreset: 'Werkelijke grootte', dev: 'Ontwikkelaarstools', opening: 'Je bibliotheek openen…', failed: 'Storytime kon je bibliotheek niet openen. Sluit dit venster en probeer het opnieuw.' },
};
let lang = 'en';
const tx = k => (TEXT[lang] || TEXT.en)[k];
function setMenu(code) {
  lang = code || String(app.getLocale() || 'en').slice(0, 2).toLowerCase();
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    // on a Mac the first menu is the app's own, with Hide and Quit where Mac users expect them
    mac ? { role: 'appMenu' } : { label: 'Storytime', submenu: [{ role: 'reload', label: tx('reload') }, { role: 'togglefullscreen', label: tx('full') }, { type: 'separator' }, { role: 'quit', label: tx('quit') }] },
    { label: tx('edit'), submenu: [{ role: 'undo', label: tx('undo') }, { role: 'redo', label: tx('redo') }, { type: 'separator' }, { role: 'cut', label: tx('cut') }, { role: 'copy', label: tx('copy') }, { role: 'paste', label: tx('paste') }, { role: 'selectAll', label: tx('all') }] },
    { label: tx('view'), submenu: [...(mac ? [{ role: 'reload', label: tx('reload') }, { role: 'togglefullscreen', label: tx('full') }, { type: 'separator' }] : []), { role: 'zoomIn', label: tx('zin') }, { role: 'zoomOut', label: tx('zout') }, { role: 'resetZoom', label: tx('zreset') }, { type: 'separator' }, { role: 'toggleDevTools', label: tx('dev') }] },
  ]));
}

// while your library is reachable away from home, closing the window leaves Storytime running in the tray
const awayOn = () => { try { return !!JSON.parse(read('away.json')).on; } catch (e) { return false; } };
function showTray() {
  if (tray || mac) return;
  try {
    tray = new Tray(path.join(__dirname, 'icon.png'));
    tray.setToolTip('Storytime');
    tray.setContextMenu(Menu.buildFromTemplate([{ label: tx('open'), click: () => openWindow() }, { type: 'separator' }, { label: tx('quit'), click: () => { quitting = true; app.quit(); } }]));
    tray.on('click', () => openWindow());
  } catch (e) { log('no tray icon:', e.message); }
}

async function start() {
  setMenu();
  if (background && !smoke) {
    startServer();
    server = await waitForServer();
    if (!awayOn()) { if (!win) app.quit(); return; }  // turned off since: nothing to keep running for (unless it was opened meanwhile)
    showTray();
    watchServer();
    log('started in the background', app.getVersion());
    return;
  }
  openWindow();
}

async function openWindow() {
  if (win && !win.isDestroyed()) { win.show(); win.focus(); return; }
  const b = bounds();
  const w = win = new BrowserWindow({
    width: b.width || 1280, height: b.height || 860, x: b.x, y: b.y, minWidth: 420, minHeight: 500,
    title: 'Storytime', icon: path.join(__dirname, 'icon.png'), backgroundColor: '#f7f4ee', autoHideMenuBar: true, show: false,
    // (backgroundThrottling off: in the background the page keeps its timers, so saving, syncing and the
    // server checks carry on at their normal pace)
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: true, backgroundThrottling: false },
  });
  if (b.maximized) win.maximize();
  win.once('ready-to-show', () => { if (!smoke) w.show(); });
  win.on('closed', () => { if (win === w) win = null; });
  win.on('close', () => {
    try { fs.writeFileSync(path.join(app.getPath('userData'), 'window.json'), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() })); } catch (e) { }
  });
  win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><title>Storytime</title><body style="font:16px system-ui;background:#f7f4ee;color:#5a5348;display:grid;place-items:center;height:100vh;margin:0">' + tx('opening') + '</body>'));

  if (!server) { startServer(); server = await waitForServer(); }
  if (w.isDestroyed()) return; // closed while the library was still starting
  if (!server) {
    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><title>Storytime</title><body style="font:16px system-ui;margin:3em">' + tx('failed') + '</body>'));
    if (smoke) { console.log('SMOKE FAIL: server did not start'); app.exit(1); }
    return;
  }
  const origin = () => `http://127.0.0.1:${server.port}`;
  // (the whole address compared: http://127.0.0.1:47321@example.com only starts like ours)
  const ours = url => { try { return new URL(url).origin === origin(); } catch (e) { return false; } };
  // links to websites open in your normal browser, not in this window
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('did-finish-load', () => {
    if (!ours(win.webContents.getURL())) return;
    win.webContents.executeJavaScript("typeof I18N==='object'?I18N.lang:''").then(l => { if (l && l !== lang) setMenu(l); }).catch(() => {});
  });
  win.webContents.on('will-navigate', (e, url) => { if (!ours(url)) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  if (smoke) {
    win.webContents.on('did-finish-load', async () => {
      if (!ours(win.webContents.getURL())) return;
      await sleep(3000);
      const ok = await win.webContents.executeJavaScript("document.title==='Storytime'&&!!document.getElementById('navLib')&&!!window.__STORYTIME_STANDALONE").catch(() => false);
      console.log(ok ? 'SMOKE OK' : 'SMOKE FAIL: page did not load');
      app.exit(ok ? 0 : 1);
    });
    setTimeout(() => { console.log('SMOKE FAIL: timed out'); app.exit(1); }, 60000);
  }
  log('started', app.getVersion(), 'electron', process.versions.electron, 'session', process.env.XDG_SESSION_TYPE || '?', 'desktop', process.env.XDG_CURRENT_DESKTOP || '?', 'drawing', app.commandLine.getSwitchValue('ozone-platform') || 'default', hasX11Arg ? '(asked for x11)' : '');
  // if the page crashes, say so in the log and load it again instead of leaving a dead window
  win.webContents.on('render-process-gone', (e, d) => {
    log('page stopped:', d.reason, d.exitCode);
    if (d.reason !== 'clean-exit') setTimeout(() => { if (win && !win.isDestroyed()) win.loadURL(`${origin()}/?t=${server.token}`); }, 500);
  });
  // the reader hides its bars when the window is full screen
  const tellFull = v => { if (win) win.webContents.executeJavaScript(`window.__winFull&&window.__winFull(${v})`).catch(() => {}); };
  win.on('enter-full-screen', () => tellFull(true));
  win.on('leave-full-screen', () => tellFull(false));
  win.webContents.on('did-finish-load', () => { if (win && win.isFullScreen()) tellFull(true); });
  win.on('unresponsive', () => log('window not responding'));
  win.on('responsive', () => log('window responding again'));
  win.webContents.on('console-message', (...a) => {
    const ev = a[0], level = ev && ev.level !== undefined ? ev.level : a[1], msg = ev && ev.message !== undefined ? ev.message : a[2];
    if (level === 'error' || level === 3) log('page error:', String(msg).slice(0, 500));
  });
  saveDownloads(win.webContents.session);
  win.loadURL(`${origin()}/?t=${server.token}`);

  watchServer();
  watchPage();
}

// downloads (backups, exports, Share my year) go straight to Downloads instead of a Save window,
// which on some desktops opens behind Storytime and leaves it ignoring clicks. Every window shares one
// session, so this is set up once, however often the window is closed and opened again.
const saving = new Set();
let savingOn = false;
function saveDownloads(session) {
  if (savingOn) return;
  savingOn = true;
  session.on('will-download', (e, item) => {
    const dir = app.getPath('downloads'), name = item.getFilename() || 'storytime-download';
    const ext = path.extname(name), base = name.slice(0, name.length - ext.length);
    let p = path.join(dir, name);
    for (let i = 2; fs.existsSync(p) || saving.has(p); i++) p = path.join(dir, `${base} (${i})${ext}`);
    saving.add(p); item.setSavePath(p);
    item.once('done', (ev, state) => log('download', state, p));
  });
}

// what the window was doing when Storytime seemed stuck, written to desktop.log: the page or the server slow
// to answer (and for how long), and the computer going idle, locking or sleeping, so the next time it
// happens there's something to go on
let watchingPage = false;
function watchPage() {
  watchWindow();
  if (watchingPage) return; // opened again from the tray: the checks below are already running
  watchingPage = true;
  let busySince = 0, asking = false;
  setInterval(async () => {
    if (asking || !win || win.isDestroyed() || !win.webContents.getURL().startsWith('http')) return;
    asking = true;
    const t = Date.now();
    const answered = await Promise.race([win.webContents.executeJavaScript('1').then(() => true, () => true), sleep(5000).then(() => false)]);
    if (!answered && win && !win.isDestroyed()) { if (!busySince) { busySince = t; log('page busy (no answer for 5 s)'); } const w = win; await Promise.race([w.webContents.executeJavaScript('1').catch(() => { }), new Promise(done => w.once('closed', done))]); }
    const took = Date.now() - t;
    if (busySince) { log('page answering again after', Math.round((Date.now() - busySince) / 1000), 's'); busySince = 0; }
    else if (took > 1500) log('page slow to answer:', took, 'ms');
    asking = false;
  }, 15000);
  const t0 = Date.now();
  setInterval(async () => {
    if (!server) return;
    const t = Date.now(), ok = await ping(server.port, server.token), took = Date.now() - t;
    if (!ok || took > 1500) log(ok ? 'server slow to answer: ' + took + ' ms' : 'server not answering', Math.round((t - t0) / 1000) + ' s after opening');
  }, 30000);
  for (const ev of ['suspend', 'resume', 'lock-screen', 'unlock-screen'])
    try { powerMonitor.on(ev, () => log('computer:', ev)); } catch (e) { }
}

// and for each window as it's opened
function watchWindow() {
  win && win.on('hide', () => log('window hidden'));
  win && win.on('minimize', () => log('window minimised'));
  // coming back to the window (alt-tab, a click): the page should answer straight away. If it doesn't
  // within a few seconds, it's stuck: say so in the log and start the page again (everything is saved
  // as it goes, so nothing is lost), instead of leaving a window that ignores every click.
  let away = 0, checking = false;
  win && win.on('blur', () => { away = Date.now(); });
  win && win.on('focus', async () => {
    if (checking || !win || win.isDestroyed() || !win.webContents.getURL().startsWith('http')) return;
    const gone = away ? Math.round((Date.now() - away) / 1000) : 0; away = 0;
    checking = true;
    const ok = await Promise.race([win.webContents.executeJavaScript('1').then(() => true, () => true), sleep(4000).then(() => false)]);
    checking = false;
    if (ok) return;
    log('page stuck after the window came back (away', gone, 's): starting it again');
    try { win.webContents.forcefullyCrashRenderer(); } catch (e) { win.webContents.reload(); }
  });
}

// if the server stops (another copy of Storytime took over, or it crashed), bring one back
function watchServer() {
  if (watching) return;
  watching = true;
  let misses = 0;
  const reload = () => { if (win && !win.isDestroyed()) win.loadURL(`http://127.0.0.1:${server.port}/?t=${server.token}`); };
  let checking = false;
  setInterval(async () => {
    if (checking) return;
    checking = true;
    try { await check(); } finally { checking = false; }
  }, 10000);
  async function check() {
    const port = +read('port'), token = read('token');
    if (port && token && await ping(port, token)) { misses = 0; if (!server || port !== server.port) { server = { port, token }; reload(); } return; }
    // a slow answer (a drive waking up, a big save) isn't a stopped server: give it a while, and only start
    // the page over when a different copy of the server is answering (reloading it all looked like a freeze)
    if (++misses < 3) return;
    misses = 0; startServer();
    const s = await waitForServer();
    if (s && (!server || s.port !== server.port || s.token !== server.token)) { log('server changed; reloading the page'); server = s; reload(); }
    else if (s) log('server was slow to answer');
  }
}

// an update was put in place and the page asked for a restart (the server leaves a note with the time): this
// copy ends even with Use away from home on, or the new one would find it still running and give way to it
function restarting() {
  const t = +read('restarting');
  if (t) try { fs.unlinkSync(path.join(dataDir, 'restarting')); } catch (e) { }
  return t > 0 && Math.abs(Date.now() / 1000 - t) < 60;
}
app.on('window-all-closed', () => { if (!quitting && !smoke && !restarting() && awayOn()) { showTray(); return; } app.quit(); });
app.on('before-quit', () => { quitting = true; });
app.on('quit', () => { if (child) child.kill(); });
