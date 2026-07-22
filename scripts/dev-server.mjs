// Serveur local de vérification : sert dist/ + monte les Netlify Functions sur /api/*.
// Reproduit le routage netlify.toml pour tester l'app complète sans CLI Netlify.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

const PORT = 5510;
const DIST = new URL('../dist/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json',
};

const fns = {
  diagnostic: (await import('../netlify/functions/diagnostic.mjs')).handler,
  suggest: (await import('../netlify/functions/suggest.mjs')).handler,
};

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const apiMatch = url.pathname.match(/^\/api\/(\w+)$/);
  if (apiMatch && fns[apiMatch[1]]) {
    const out = await fns[apiMatch[1]]({
      queryStringParameters: Object.fromEntries(url.searchParams),
      headers: { 'x-forwarded-for': req.socket.remoteAddress ?? 'local' },
    });
    res.writeHead(out.statusCode, out.headers);
    res.end(out.body);
    return;
  }
  const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  try {
    const buf = await readFile(join(DIST, file));
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(buf);
  } catch {
    res.writeHead(404);
    res.end('not found');
  }
}).listen(PORT, () => console.log(`SAFI local: http://localhost:${PORT}`));
