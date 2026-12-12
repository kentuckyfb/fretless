// Offline support: registers the service worker, offers updates, and shows when the
// connection drops. It runs on its own so the app works even where workers cannot.
const toast = document.getElementById('app-toast');
const toastText = document.getElementById('app-toast-text');
const toastAction = document.getElementById('app-toast-action');
const badge = document.getElementById('offline-badge');
let hideTimer;

function notify(message, action, onAction) {
  clearTimeout(hideTimer);
  toastText.textContent = message;
  toastAction.hidden = !action;
  toastAction.textContent = action ?? '';
  toastAction.onclick = onAction ?? null;
  toast.hidden = false;
  toast.dataset.state = 'shown';
  if (!action) hideTimer = setTimeout(dismiss, 4200);
}

function dismiss() {
  toast.dataset.state = 'leaving';
  hideTimer = setTimeout(() => { toast.hidden = true; }, 220);
}

function showConnection(announce) {
  const offline = !navigator.onLine;
  document.documentElement.toggleAttribute('data-offline', offline);
  badge.hidden = !offline;
  if (!announce) return;
  notify(offline ? 'Offline. Practice, the Tuner and saved songs still work.' : 'Back online.');
}

addEventListener('online', () => showConnection(true));
addEventListener('offline', () => showConnection(true));
document.getElementById('app-toast-close').addEventListener('click', dismiss);
showConnection(false);

// The desktop app serves its files from inside the program, so it needs no offline cache.
// Its window has no frame: the panel is the window, with its own buttons in the header.
const desktop = navigator.userAgent.includes('FretlessDesktop');
document.documentElement.toggleAttribute('data-desktop', desktop);
if (desktop && window.fretlessDesktop) {
  const controls = document.getElementById('window-controls');
  const maximize = controls.querySelector('[data-window="maximize"]');
  controls.hidden = false;
  // Transparent windows have no resize border, so the panel's edges and corners resize it.
  const resize = document.getElementById('window-resize');
  resize.hidden = false;
  resize.addEventListener('pointerdown', event => {
    const edge = event.target.dataset.edge;
    if (!edge || event.button !== 0) return;
    event.preventDefault();
    event.target.setPointerCapture(event.pointerId);
    window.fretlessDesktop.resize(edge);
  });
  const endResize = () => window.fretlessDesktop.resizeEnd();
  resize.addEventListener('pointerup', endResize);
  resize.addEventListener('lostpointercapture', endResize);
  controls.addEventListener('click', event => {
    const action = event.target.closest('[data-window]')?.dataset.window;
    if (action) window.fretlessDesktop.window(action);
  });
  window.fretlessDesktop.onState(({ maximized, fullScreen }) => {
    document.documentElement.toggleAttribute('data-maximized', maximized || fullScreen);
    maximize.setAttribute('aria-label', maximized ? 'Restore' : 'Maximize');
    maximize.title = maximized ? 'Restore' : 'Maximize';
  });
}

if ('serviceWorker' in navigator && isSecureContext && !desktop) {
  addEventListener('load', async () => {
    let registration;
    try {
      registration = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
    } catch {
      return;
    }
    const offerUpdate = worker => notify('A new version of Fretless is ready.', 'Reload', () => {
      toastAction.disabled = true;
      worker.postMessage('activate-update');
    });
    if (registration.waiting && navigator.serviceWorker.controller) offerUpdate(registration.waiting);
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      worker?.addEventListener('statechange', () => {
        if (worker.state !== 'installed') return;
        if (navigator.serviceWorker.controller) offerUpdate(worker);
        else notify('Fretless is ready to use offline.');
      });
    });
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading || !toastAction.disabled) return;
      reloading = true;
      location.reload();
    });
    // Look for a new release when the person comes back to the tab.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') registration.update().catch(() => {});
    });
  });
}
