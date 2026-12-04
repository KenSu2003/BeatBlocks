// Loopback companion for the recorder and the paired board’s USB internet connection.
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createInterface} from 'node:readline';
import {fileURLToPath, pathToFileURL} from 'node:url';

export const port = 8766;
const localOrigin = 'http://127.0.0.1:' + port;
const origins = new Set([localOrigin, 'https://beatblocks-playground.homerclare.chatgpt.site', 'https://hitianji.github.io', 'https://beatblocks-studio.netlify.app', 'http://127.0.0.1:8765', 'http://localhost:8765']);

export function createCompanion(readPage) {
  const clients = new Set();
  let status = 'unknown';
  let relaySeen = 0;
  let boardConfirmed = 0;
  function relayUpdate(state) {
    if (state === 'ok') relaySeen = Date.now();
    else if (state === 'confirmed') boardConfirmed = Date.now();
    else { relaySeen = 0; boardConfirmed = 0; }
  }
  function send(response) {
    response.write('data: ' + status + '\n\n');
  }
  function update(next) {
    if (!['connected', 'disconnected', 'unknown'].includes(next) || status === next) return;
    status = next;
    for (const client of clients) send(client);
  }
  const server = createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    const origin = request.headers.origin;
    if (request.headers.host !== new URL(localOrigin).host || (origin && !origins.has(origin))) {
      response.writeHead(403).end();
      return;
    }
    const pathname = request.url.split('?', 1)[0];
    if (pathname === '/usb/relay' && request.method === 'GET') {
      response.writeHead(200, {'Content-Type':'application/json'}).end(JSON.stringify({
        cable:status, online:status === 'connected' && Math.min(relaySeen, boardConfirmed) > Date.now() - 6000,
        lastForwardedAt:relaySeen, lastBoardConfirmation:boardConfirmed
      }));
      return;
    }
    if (pathname === '/usb/events') {
      if (origin) {
        response.setHeader('Access-Control-Allow-Origin', origin);
        response.setHeader('Vary', 'Origin');
      }
      if (request.method === 'OPTIONS') {
        response.setHeader('Access-Control-Allow-Methods', 'GET');
        response.setHeader('Access-Control-Allow-Private-Network', 'true');
        response.writeHead(204).end();
        return;
      }
      if (request.method === 'GET') {
        response.writeHead(200, {'Content-Type':'text/event-stream', 'Connection':'keep-alive'});
        response.write('retry: 1000\n');
        clients.add(response);
        send(response);
        const heartbeat = setInterval(() => response.write(': keepalive\n\n'), 15000);
        response.on('close', () => {
          clearInterval(heartbeat);
          clients.delete(response);
        });
        return;
      }
    }
    if (pathname === '/' && request.method === 'GET') {
      try {
        const page = await readPage();
        response.writeHead(200, {'Content-Type':'text/html; charset=utf-8', 'X-Frame-Options':'DENY'}).end(page);
      } catch {
        response.writeHead(503).end('Reinstall the BeatBlocks USB helper to restore the recorder.');
      }
      return;
    }
    response.writeHead(404).end();
  });
  return {server, update, relayUpdate};
}

function run(serial) {
  if (!serial) throw new Error('Missing paired USB board. Run install.sh with the board attached.');
  const {server, update, relayUpdate} = createCompanion(() => readFile(new URL('./index.html', import.meta.url)));
  let monitor, relay;
  let attached = false;
  function startRelay() {
    if (!attached || relay) return;
    relay = spawn('/usr/bin/python3', ['-B', fileURLToPath(new URL('./relay.py', import.meta.url)), serial],
      {stdio:['pipe', 'pipe', 'inherit']});
    createInterface({input:relay.stdout}).on('line', relayUpdate);
    relay.on('error', () => relayUpdate(false));
    relay.once('close', () => {
      relay = null;
      relayUpdate(false);
      if (attached) setTimeout(startRelay, 1000);
    });
  }
  function cable(next) {
    update(next);
    attached = next === 'connected';
    if (attached) startRelay();
    else relay?.kill();
  }
  function observe() {
    const binary = fileURLToPath(new URL('./usb-watch', import.meta.url));
    monitor = spawn(binary, [serial], {stdio:['ignore', 'pipe', 'inherit']});
    createInterface({input:monitor.stdout}).on('line', cable);
    monitor.on('error', () => cable('unknown'));
    monitor.once('close', () => {
      cable('unknown');
      setTimeout(observe, 1000);
    });
  }
  process.on('exit', () => { attached = false; relay?.kill(); monitor?.kill(); });
  process.once('SIGTERM', () => process.exit(0));
  server.listen(port, '127.0.0.1', observe);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run(process.argv[2]);
