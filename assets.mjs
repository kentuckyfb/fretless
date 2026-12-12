import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

export const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/fretless.svg', ['fretless.svg', 'image/svg+xml']],
  ['/manifest.webmanifest', ['manifest.webmanifest', 'application/manifest+json']],
  ['/sw.js', ['sw.js', 'text/javascript']],
  ['/robots.txt', ['robots.txt', 'text/plain']],
  ['/icons/icon-192.png', ['icons/icon-192.png', 'image/png']],
  ['/icons/icon-512.png', ['icons/icon-512.png', 'image/png']],
  ['/icons/icon-maskable-512.png', ['icons/icon-maskable-512.png', 'image/png']],
  ['/icons/apple-touch-icon.png', ['icons/apple-touch-icon.png', 'image/png']],
  ['/og-image.png', ['og-image.png', 'image/png']],
  ['/styles.css', ['styles.css', 'text/css']],
  ['/retro.css', ['retro.css', 'text/css']],
  ['/themes.css', ['themes.css', 'text/css']],
  ['/pwa.js', ['pwa.js', 'text/javascript']],
  ['/preferences.js', ['preferences.js', 'text/javascript']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/fretboard.js', ['fretboard.js', 'text/javascript']],
  ['/exercises.js', ['exercises.js', 'text/javascript']],
  ['/music.js', ['music.js', 'text/javascript']],
  ['/songs.js', ['songs.js', 'text/javascript']],
  ['/search.js', ['search.js', 'text/javascript']],
  ['/youtube.js', ['youtube.js', 'text/javascript']],
  ['/video-player.js', ['video-player.js', 'text/javascript']],
  ['/tab-follow.js', ['tab-follow.js', 'text/javascript']],
  ['/audio-analysis.js', ['audio-analysis.js', 'text/javascript']],
  ['/audio-recorder.js', ['audio-recorder.js', 'text/javascript']],
  ['/icons.woff2', ['icons.woff2', 'font/woff2']],
  ['/vendor/alphaTab.mjs', ['node_modules/@coderline/alphatab/dist/alphaTab.min.mjs', 'text/javascript']],
  ['/vendor/alphaTab.core.min.mjs', ['node_modules/@coderline/alphatab/dist/alphaTab.core.min.mjs', 'text/javascript']],
  ['/vendor/font/Bravura.woff2', ['node_modules/@coderline/alphatab/dist/font/Bravura.woff2', 'font/woff2']],
  ['/vendor/font/Bravura.woff', ['node_modules/@coderline/alphatab/dist/font/Bravura.woff', 'font/woff']],
]);

// The service worker stores these on install so the app opens offline. The score
// engine is large and only needed to import tab files, so it is cached on first use.
export const precache = [...assets.keys()].filter(path =>
  !path.startsWith('/vendor/') && !['/sw.js', '/robots.txt', '/og-image.png', '/icons/icon-maskable-512.png'].includes(path));

// One version for the whole app: when any file changes, the service worker updates.
export async function assetVersion() {
  const hash = createHash('sha256');
  for (const [path, [source]] of assets) {
    if (path === '/sw.js') continue;
    hash.update(path).update(await readFile(new URL(source, import.meta.url)));
  }
  return hash.digest('hex').slice(0, 12);
}

export const serviceWorker = (source, version) => source
  .replace('__VERSION__', version)
  .replace('__PRECACHE__', JSON.stringify(precache));

const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' https://www.youtube.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://cdn-images.dzcdn.net https://i.ytimg.com",
  "font-src 'self' data:",
  "connect-src 'self'",
  "media-src 'self' blob:",
  "frame-src https://www.youtube-nocookie.com https://www.youtube.com",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export const securityHeaders = {
  'Content-Security-Policy': contentSecurityPolicy,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'microphone=(self), camera=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
};

// HTML, the worker and the manifest must always revalidate. Other files keep their
// names between releases, so browsers revalidate them with ETags; the pinned score
// engine can be cached for a day.
export function cacheControl(path) {
  if (path.startsWith('/vendor/')) return 'public, max-age=86400, stale-while-revalidate=604800';
  if (/\.(png|svg|woff2)$/.test(path) && !path.startsWith('/icons.')) return 'public, max-age=86400, stale-while-revalidate=604800';
  return 'no-cache';
}
