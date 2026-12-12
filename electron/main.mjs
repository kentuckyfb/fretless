// Fretless desktop: runs the app's own server inside Electron and shows it in a
// window, so song search and key lookups work without starting anything first.
import { app, BrowserWindow, Menu, ipcMain, session, shell, screen } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const icon = path.join(here, '..', 'icons', 'icon-512.png');
// Saved takes, settings and imported tabs live in the page's storage, which belongs to
// its address. A fixed port keeps that address the same from one launch to the next.
const PREFERRED_PORT = 47174;

app.setAppUserModelId('com.kentuckyfb.fretless');
if (!app.requestSingleInstanceLock()) app.quit();

let window;
let origin;
let server;
const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');

function savedBounds() {
  try {
    const state = JSON.parse(readFileSync(stateFile(), 'utf8'));
    const visible = screen.getAllDisplays().some(({ workArea: area }) =>
      state.x < area.x + area.width - 80 && state.x + state.width > area.x + 80 &&
      state.y >= area.y - 10 && state.y < area.y + area.height - 80);
    return visible ? state : { width: state.width, height: state.height, maximized: state.maximized };
  } catch {
    return { width: 1440, height: 960 };
  }
}

function saveBounds() {
  if (!window || window.isDestroyed()) return;
  try {
    writeFileSync(stateFile(), JSON.stringify({ ...window.getNormalBounds(), maximized: window.isMaximized() }));
  } catch {}
}

const isApp = url => {
  try { return new URL(url).origin === origin; } catch { return false; }
};
const openOutside = url => {
  if (/^https?:\/\//.test(url)) shell.openExternal(url);
};

function guardSession() {
  const allowed = new Set(['media', 'fileSystem', 'clipboard-sanitized-write', 'fullscreen']);
  // The microphone and folders are for Fretless itself; embedded videos may only go full screen.
  const permitted = (permission, url) => permission === 'fullscreen' || (allowed.has(permission) && isApp(url));
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) =>
    callback(permitted(permission, details.requestingUrl ?? '')));
  session.defaultSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) =>
    permitted(permission, requestingOrigin));
  session.defaultSession.setUserAgent(`${session.defaultSession.getUserAgent()} FretlessDesktop`);
}

function sendState() {
  if (!window || window.isDestroyed()) return;
  window.webContents.send('fretless:window-state', { maximized: window.isMaximized(), fullScreen: window.isFullScreen() });
}

// The page's header holds minimize, maximize and close; only our own page may use them.
ipcMain.on('fretless:window', (event, action) => {
  if (!window || event.sender !== window.webContents || !isApp(event.senderFrame?.url ?? '')) return;
  if (action === 'minimize') window.minimize();
  else if (action === 'maximize') window.isMaximized() ? window.unmaximize() : window.maximize();
  else if (action === 'close') window.close();
});

// Follows the cursor from the edge the person grabbed until they let go.
let resizing;
const MIN = { width: 380, height: 560 };
function stopResize() {
  clearInterval(resizing?.timer);
  resizing = undefined;
}
ipcMain.on('fretless:resize', (event, edge) => {
  if (!window || event.sender !== window.webContents || !/^(n|s|e|w|ne|nw|se|sw)$/.test(edge) || window.isMaximized()) return;
  stopResize();
  const start = window.getBounds();
  const from = screen.getCursorScreenPoint();
  const started = Date.now();
  resizing = {
    timer: setInterval(() => {
      if (!window || window.isDestroyed() || Date.now() - started > 120000) return stopResize();
      const point = screen.getCursorScreenPoint();
      const dx = point.x - from.x;
      const dy = point.y - from.y;
      let { x, y, width, height } = start;
      if (edge.includes('e')) width = Math.max(MIN.width, start.width + dx);
      if (edge.includes('s')) height = Math.max(MIN.height, start.height + dy);
      if (edge.includes('w')) { width = Math.max(MIN.width, start.width - dx); x = start.x + start.width - width; }
      if (edge.includes('n')) { height = Math.max(MIN.height, start.height - dy); y = start.y + start.height - height; }
      window.setBounds({ x, y, width, height });
    }, 12),
  };
});
ipcMain.on('fretless:resize-end', stopResize);

function createWindow() {
  const bounds = savedBounds();
  window = new BrowserWindow({
    ...bounds,
    minWidth: 380,
    minHeight: 560,
    show: false,
    title: 'Fretless',
    icon,
    // No frame and a clear background: the app's metal panel is the window.
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: true,
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  if (bounds.maximized) window.maximize();

  const contents = window.webContents;
  contents.setWindowOpenHandler(({ url }) => {
    openOutside(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    if (isApp(url)) return;
    event.preventDefault();
    openOutside(url);
  });
  contents.on('did-finish-load', sendState);
  for (const name of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) window.on(name, sendState);
  window.once('ready-to-show', () => window.show());
  for (const name of ['resize', 'move', 'close']) window.on(name, saveBounds);
  window.loadURL(`${origin}/`);
}

function buildMenu() {
  // Hidden behind the custom title bar; it supplies the keyboard shortcuts.
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Fretless', submenu: [{ role: 'reload', accelerator: 'F5' }, { role: 'forceReload' }, { type: 'separator' }, { role: 'quit' }] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn', accelerator: 'CommandOrControl+=' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen', accelerator: 'F11' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }])] },
  ]));
}

app.on('second-instance', () => {
  if (!window) return;
  if (window.isMinimized()) window.restore();
  window.focus();
});

app.whenReady().then(async () => {
  // The catalog cache must live somewhere writable: the installed app folder is read-only.
  process.env.FRETLESS_DATA = path.join(app.getPath('userData'), 'catalog');
  const { startServer } = await import('../server.mjs');
  ({ server } = await startServer(PREFERRED_PORT, 20).then(result => {
    origin = `http://127.0.0.1:${result.port}`;
    return result;
  }));
  guardSession();
  buildMenu();
  createWindow();
});

app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => server?.close());
