// Zero-dependency static server. Spotify only accepts http on loopback IPs, so bind 127.0.0.1.
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { extname, join } from 'node:path';

const PORT = Number(process.env.PORT) || 8888;
const DIR = join(import.meta.dirname, 'public');
const FILES = new Set(await readdir(DIR)); // whitelist: no path traversal possible
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

createServer(async (req, res) => {
  const path = new URL(req.url, 'http://127.0.0.1').pathname;
  const file = path === '/' || path === '/callback' ? 'index.html' : path.slice(1);
  if (!FILES.has(file)) return res.writeHead(404).end('Not found');
  res.writeHead(200, {
    'Content-Type': `${TYPES[extname(file)] ?? 'text/plain'}; charset=utf-8`,
    'Cache-Control': 'no-store',
  });
  res.end(await readFile(join(DIR, file)));
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Transfert Spotify : http://127.0.0.1:${PORT}`);
  console.log(`Redirect URI à déclarer dans l'app Spotify : http://127.0.0.1:${PORT}/callback`);
});
