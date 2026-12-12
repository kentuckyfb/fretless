import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { assets, precache, securityHeaders, serviceWorker } from './assets.mjs';

const file = path => new URL(path, import.meta.url);

test('every served file exists and the offline cache only lists served files', async () => {
  for (const [, [source]] of assets) await access(file(source));
  for (const path of precache) assert.ok(assets.has(path), path);
  assert.ok(precache.includes('/') && precache.includes('/app.js'));
  assert.ok(!precache.includes('/sw.js'));
});

test('Vercel sends the same security headers as the local server', async () => {
  const config = JSON.parse(await readFile(file('vercel.json'), 'utf8'));
  const all = Object.fromEntries(config.headers.find(rule => rule.source === '/(.*)').headers.map(({ key, value }) => [key, value]));
  assert.deepEqual(all, securityHeaders);
});

test('the manifest icons are served and the worker gets its version and file list', async () => {
  const manifest = JSON.parse(await readFile(file('manifest.webmanifest'), 'utf8'));
  for (const icon of [...manifest.icons, ...manifest.screenshots]) assert.ok(assets.has(icon.src), icon.src);
  const worker = serviceWorker(await readFile(file('sw.js'), 'utf8'), 'abc123');
  assert.match(worker, /const VERSION = 'abc123'/);
  assert.ok(!worker.includes('__PRECACHE__'));
  assert.deepEqual(JSON.parse(worker.match(/const PRECACHE = (.*);/)[1]), precache);
});
