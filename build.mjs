import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { assets, assetVersion, serviceWorker } from './assets.mjs';

const output = new URL('./dist/', import.meta.url);
const source = path => new URL(path, import.meta.url);
const target = path => new URL(path === '/' ? 'index.html' : path.slice(1), output);

// SITE_URL, or the production domain Vercel provides, gives absolute links for
// search engines and link previews. Without one the page keeps relative links.
const host = process.env.SITE_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '');
const site = host.replace(/\/+$/, '');
const version = await assetVersion();

await rm(output, { recursive: true, force: true });
await Promise.all(Array.from(assets, async ([path, [file]]) => {
  await mkdir(new URL('.', target(path)), { recursive: true });
  if (path === '/sw.js') return writeFile(target(path), serviceWorker(await readFile(source(file), 'utf8'), version));
  if (path === '/' && site) {
    const html = (await readFile(source(file), 'utf8'))
      .replace('<meta property="og:image" content="/og-image.png">', `<meta property="og:image" content="${site}/og-image.png">\n  <meta property="og:url" content="${site}/">\n  <link rel="canonical" href="${site}/">`);
    return writeFile(target(path), html);
  }
  if (path === '/robots.txt' && site) return writeFile(target(path), `${await readFile(source(file), 'utf8')}\nSitemap: ${site}/sitemap.xml\n`);
  return copyFile(source(file), target(path));
}));

if (site) {
  const today = new Date().toISOString().slice(0, 10);
  await writeFile(new URL('sitemap.xml', output), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${site}/</loc><lastmod>${today}</lastmod><changefreq>weekly</changefreq><priority>1.0</priority></url>
</urlset>
`);
}
console.log(`Built Fretless ${version}${site ? ` for ${site}` : ''}`);
