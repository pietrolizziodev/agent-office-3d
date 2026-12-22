// Minimal static server for the demo. No dependencies.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.mp4': 'video/mp4',
};
const port = Number(process.env.PORT) || 5173;
const host = process.env.HOST || '127.0.0.1';

const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = normalize(join(ROOT, path === '/' ? 'index.html' : path));
    const inside = file.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep);
    const hidden = file.slice(ROOT.length).split(sep).some((part) => part.startsWith('.'));
    if (!inside || hidden) throw new Error('outside the project');
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
  }
});
server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE' ? `Port ${port} is busy. Try: PORT=5180 npm start` : error.message);
  process.exit(1);
});
server.listen(port, host, () => console.log(`Agent Office is running at http://localhost:${port}`));
