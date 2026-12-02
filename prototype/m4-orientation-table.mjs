import { readFile } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';

const port = Number(process.env.PFC_TABLE_PORT ?? 4175);
const bindAddress = process.argv[2] ?? '0.0.0.0';
const pagePath = new URL('./m4-orientation-prototype.html', import.meta.url);
const clients = new Map();
const stagger = [0, 100, 250, 400];
const cueActions = ['visual', 'sound', 'stagger'];
let pending;
let staggerRound = 0;

function sendEvent(client, name, data) {
  client.response.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
}

function publishStatus() {
  const current = [...clients.values()];
  const phones = current.filter(client => !client.host);
  const data = { phones: phones.length, ready: phones.filter(client => client.ready).length, pending: Boolean(pending) };
  for (const client of current.filter(client => client.host)) sendEvent(client, 'status', data);
}

function openStream(url, response) {
  const id = url.searchParams.get('id');
  if (!/^[a-z0-9]{1,32}$/.test(id ?? '')) return response.writeHead(400).end();
  const previous = clients.get(id);
  const client = { response, host: url.searchParams.get('role') === 'host', ready: false };
  clients.set(id, client);
  previous?.response.end();
  response.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  });
  response.write(': connected\n\n');
  response.on('close', () => {
    if (clients.get(id) !== client) return;
    clients.delete(id);
    publishStatus();
  });
  publishStatus();
}

function publishCue(action) {
  pending = undefined;
  let seat = 0;
  for (const client of clients.values()) {
    let soundDelay = null;
    if (!client.host) {
      if (action === 'sound') soundDelay = 0;
      if (action === 'stagger') soundDelay = stagger[(staggerRound + seat) % stagger.length];
      seat++;
    }
    sendEvent(client, 'cue', { soundDelay });
  }
  if (action === 'stagger') staggerRound++;
  publishStatus();
}

async function control(request, response) {
  if (request.headers['content-type'] !== 'application/json') return response.writeHead(415).end();
  try {
    let body = '';
    for await (const chunk of request) {
      body += chunk;
      if (body.length > 1024) return response.writeHead(413).end();
    }
    const { action, handsetId } = JSON.parse(body);
    const client = clients.get(handsetId);
    if (!client) return response.writeHead(403).end();
    if (action === 'ready' && !client.host) {
      client.ready = true;
    } else if (action === 'reset' && client.host) {
      clearTimeout(pending);
      pending = undefined;
      for (const target of clients.values()) sendEvent(target, 'reset', {});
    } else if (cueActions.includes(action) && client.host) {
      if (pending) return response.writeHead(409).end();
      pending = setTimeout(() => publishCue(action), 2500 + Math.floor(Math.random() * 2500));
    } else {
      return response.writeHead(400).end();
    }
    publishStatus();
    response.writeHead(204).end();
  } catch {
    response.writeHead(400).end();
  }
}

const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (request.method === 'GET' && url.pathname === '/table/events') return openStream(url, response);
  if (request.method === 'POST' && url.pathname === '/table/control') return control(request, response);
  if (request.method === 'GET' && url.pathname === '/') {
    readFile(pagePath, (error, page) => {
      if (error) return response.writeHead(500).end();
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(page);
    });
    return;
  }
  response.writeHead(404).end();
});

setInterval(() => {
  for (const { response } of clients.values()) response.write(': heartbeat\n\n');
}, 15000).unref();

server.listen(port, bindAddress, () => {
  const controlAddress = bindAddress === '0.0.0.0' ? 'localhost' : bindAddress;
  console.log(`控台 http://${controlAddress}:${port}/?table&host=1`);
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses) {
      if (address.family === 'IPv4' && !address.internal && !address.address.startsWith('169.254.')
        && (bindAddress === '0.0.0.0' || bindAddress === address.address)) {
        console.log(`手机 http://${address.address}:${port}/?table`);
      }
    }
  }
});
