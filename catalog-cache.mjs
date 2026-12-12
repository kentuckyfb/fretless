import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// The desktop app passes its user-data folder; the dev server keeps the cache beside the code.
const directory = process.env.FRETLESS_DATA ? pathToFileURL(process.env.FRETLESS_DATA.replace(/[\\/]*$/, '/')) : new URL('./.local/', import.meta.url);
const file = new URL('catalog-cache-v1.json', directory);
const temporary = new URL(`catalog-cache-${process.pid}.tmp`, directory);
const limit = 250;
const pending = new Map();
const persistLocally = process.env.VERCEL !== '1';
let saved = Promise.resolve();

const loadedEntries = persistLocally ? readFile(file, 'utf8').then(text => {
  const savedEntries = JSON.parse(text);
  return new Map(savedEntries.filter(([key, entry]) => typeof key === 'string' && entry?.until > Date.now()).slice(-limit));
}).catch(() => new Map()) : Promise.resolve(new Map());

export async function cachedCatalog(key, load, ttl) {
  const entries = await loadedEntries;
  const entry = entries.get(key);
  if (entry?.until > Date.now()) return entry.data;
  if (pending.has(key)) return pending.get(key);

  const request = Promise.resolve().then(load).then(async data => {
    entries.delete(key);
    entries.set(key, { data, until: Date.now() + ttl(data) });
    if (entries.size > limit) entries.delete(entries.keys().next().value);
    if (!persistLocally) return data;

    saved = saved.then(async () => {
      await mkdir(directory, { recursive: true });
      await writeFile(temporary, JSON.stringify([...entries]));
      await rename(temporary, file);
    }).catch(error => console.warn('Could not save catalog cache:', error.code ?? error.message));
    await saved;
    return data;
  }).finally(() => pending.delete(key));

  pending.set(key, request);
  return request;
}
