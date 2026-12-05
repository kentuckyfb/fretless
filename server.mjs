import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { assets } from './assets.mjs';
import handleCatalog, { send } from './catalog-api.mjs';

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (request.method !== 'GET') return handleCatalog(request, response);
  const asset = assets.get(url.pathname);
  if (asset) {
    try {
      const contents = await readFile(new URL(asset[0], import.meta.url));
      return send(response, 200, contents, asset[1]);
    } catch {
      return send(response, 500, 'Unable to load the application.', 'text/plain');
    }
  }
  return handleCatalog(request, response);
});

const port = Number(process.env.PORT ?? 5174);
server.listen(port, '127.0.0.1', () => console.log(`Fretless is running at http://127.0.0.1:${server.address().port}`));
