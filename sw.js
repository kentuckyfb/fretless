// Fretless service worker. The server fills in the version and file list.
const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__;
const APP = `fretless-app-${VERSION}`;
const RUNTIME = 'fretless-runtime-v1';
const API = 'fretless-api-v1';
const API_LIMIT = 80;
const NETWORK_WAIT = 3500;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(APP).then(cache => cache.addAll(PRECACHE.map(path => new Request(path, { cache: 'reload' })))));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keep = new Set([APP, RUNTIME, API]);
    for (const key of await caches.keys()) if (key.startsWith('fretless-') && !keep.has(key)) await caches.delete(key);
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
    await self.clients.claim();
  })());
});

// The page asks the waiting worker to take over when the person chooses Reload.
self.addEventListener('message', event => {
  if (event.data === 'activate-update') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(page(event));
  } else if (url.pathname.startsWith('/api/')) {
    event.respondWith(api(request));
  } else if (url.pathname.startsWith('/vendor/')) {
    event.respondWith(cacheFirst(request, RUNTIME));
  } else if (PRECACHE.includes(url.pathname)) {
    event.respondWith(cacheFirst(request, APP));
  }
});

// Pages come from the network so a release shows up at once, and from the cache
// when the network is slow or gone.
async function page(event) {
  const cache = await caches.open(APP);
  try {
    const response = await Promise.race([
      event.preloadResponse.then(preloaded => preloaded ?? fetch(event.request)),
      new Promise((_, reject) => setTimeout(() => reject(new Error('slow')), NETWORK_WAIT)),
    ]);
    if (response.ok) return response;
    throw new Error('status');
  } catch {
    return (await cache.match('/')) ?? Response.error();
  }
}

async function cacheFirst(request, name) {
  const cache = await caches.open(name);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

// Catalog lookups try the network, keep good answers, and fall back to them offline.
async function api(request) {
  const cache = await caches.open(API);
  try {
    const response = await fetch(request);
    if (response.ok) {
      await cache.put(request, response.clone());
      trim(cache);
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    return new Response(JSON.stringify({ error: 'You’re offline. Built-in songs, Practice, the Tuner and your saved takes still work.' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
}

async function trim(cache) {
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - API_LIMIT))) await cache.delete(key);
}
