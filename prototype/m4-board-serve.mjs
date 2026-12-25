import { readFile } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = Number(process.env.PFC_BOARD_PORT ?? 4176);
const bindAddress = process.argv[2] ?? '0.0.0.0';
const protoDir = resolve(fileURLToPath(new URL('.', import.meta.url)));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/' || rel === '') rel = '/m4-board-prototype.html';
  const safePath = resolve(protoDir, '.' + normalize(rel));
  if (!safePath.startsWith(protoDir)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  readFile(safePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not Found');
      return;
    }
    const type = MIME[extname(safePath).toLowerCase()] ?? 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(data);
  });
});

server.listen(port, bindAddress, () => {
  const host = bindAddress === '0.0.0.0' ? 'localhost' : bindAddress;
  console.log(`本机打开: http://${host}:${port}/?variant=A`);
  console.log(`变体直达: ?variant=A (画卷舞台) | ?variant=B (拼贴地标) | ?variant=C (透视剧场)`);
  for (const addrs of Object.values(networkInterfaces())) {
    for (const addr of addrs ?? []) {
      if (addr.family === 'IPv4' && !addr.internal && !addr.address.startsWith('169.254.')) {
        console.log(`手机同WiFi打开: http://${addr.address}:${port}/?variant=A`);
      }
    }
  }
});
