import { copyFile, mkdir } from 'node:fs/promises';
import { assets } from './assets.mjs';

const output = new URL('./dist/', import.meta.url);
await Promise.all(Array.from(assets, async ([path, [source]]) => {
  const target = new URL(path === '/' ? 'index.html' : path.slice(1), output);
  await mkdir(new URL('.', target), { recursive: true });
  await copyFile(new URL(source, import.meta.url), target);
}));
