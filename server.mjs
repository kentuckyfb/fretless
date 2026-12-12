import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { assets, assetVersion, cacheControl, securityHeaders, serviceWorker } from './assets.mjs';
import handleCatalog, { send } from './catalog-api.mjs';

const compressible = /^(text\/|application\/(json|manifest\+json)|image\/svg)/;

async function contents(path, source) {
  const body = await readFile(new URL(source, import.meta.url));
  // The worker carries the app's version so an edit to any file updates installed copies.
  return path === '/sw.js' ? Buffer.from(serviceWorker(body.toString(), await assetVersion())) : body;
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  const asset = (request.method === 'GET' || request.method === 'HEAD') && assets.get(url.pathname);
  if (!asset) return handleCatalog(request, response);

  let body;
  try {
    body = await contents(url.pathname, asset[0]);
  } catch {
    return send(response, 500, 'Unable to load the application.', 'text/plain');
  }
  const [, mime] = asset;
  const etag = `"${createHash('sha1').update(body).digest('base64url').slice(0, 20)}"`;
  const headers = {
    ...(mime === 'text/html' ? securityHeaders : { 'X-Content-Type-Options': 'nosniff' }),
    'Content-Type': mime.startsWith('font/') || mime.startsWith('image/png') ? mime : `${mime}; charset=utf-8`,
    'Cache-Control': cacheControl(url.pathname),
    ETag: etag,
    Vary: 'Accept-Encoding',
  };
  if (url.pathname === '/sw.js') headers['Service-Worker-Allowed'] = '/';
  if (request.headers['if-none-match'] === etag) {
    response.writeHead(304, headers);
    return response.end();
  }
  if (compressible.test(mime) && body.length > 1024 && /\bgzip\b/.test(request.headers['accept-encoding'] ?? '')) {
    body = gzipSync(body);
    headers['Content-Encoding'] = 'gzip';
  }
  headers['Content-Length'] = body.length;
  response.writeHead(200, headers);
  response.end(request.method === 'HEAD' ? undefined : body);
});

const port = Number(process.env.PORT ?? 5174);
server.listen(port, '127.0.0.1', () => console.log(`Fretless is running at http://127.0.0.1:${server.address().port}`));
