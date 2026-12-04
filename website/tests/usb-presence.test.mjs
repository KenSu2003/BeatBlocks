import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate} from 'node:timers/promises';
import {once} from 'node:events';
import {request} from 'node:http';
import {observeSerial} from '../web/recorder/usb-presence.mjs';
import {createCompanion} from '../mac-usb/server.mjs';

const boardPort = () => ({getInfo:() => ({usbVendorId:0x303a, usbProductId:0x1001})});
test('Web Serial reports grants and cable changes without opening any port', async () => {
  const serial = new EventTarget();
  const storage = new Map();
  const saved = {getItem:key => storage.get(key), setItem:(key, value) => storage.set(key, value)};
  let ports = [];
  serial.getPorts = async () => ports;
  function dispatch(type, port) {
    serial.dispatchEvent(Object.assign(new Event(type), {port}));
    return setImmediate();
  }
  const changes = [];
  const observer = observeSerial(serial, saved, state => changes.push(state));
  await setImmediate();
  assert.equal(changes.at(-1), 'unknown');
  const board = boardPort(), other = {getInfo:() => ({usbVendorId:1, usbProductId:2})};
  ports = [board, other];
  await observer.refresh();
  assert.equal(changes.at(-1), 'connected');
  await dispatch('disconnect', other);
  assert.equal(changes.at(-1), 'connected');
  ports = [other];
  await dispatch('disconnect', board);
  assert.equal(changes.at(-1), 'disconnected');
  const reconnected = boardPort();
  ports.push(reconnected);
  await dispatch('connect', reconnected);
  assert.equal(changes.at(-1), 'connected');
  ports = [other];
  observeSerial(serial, saved, state => changes.push(state));
  await setImmediate();
  assert.equal(changes.at(-1), 'disconnected');
});

test('a native disconnect wins over a slower initial browser enumeration', async () => {
  const serial = new EventTarget(), board = boardPort(), changes = [];
  let resolve;
  serial.getPorts = () => new Promise(done => { resolve = done; });
  const observer = observeSerial(serial, null, value => changes.push(value));
  observer.select(board);
  serial.dispatchEvent(Object.assign(new Event('disconnect'), {port:board}));
  resolve([board]);
  await setImmediate();
  assert.equal(changes.at(-1), 'disconnected');
});

test('Mac helper streams the current cable status and every transition while limiting origins', async t => {
  const {server, update} = createCompanion(async () => '<main>Recorder</main>');
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {server.closeAllConnections(); server.close();});
  const port = server.address().port;
  const get = (path, headers={}) => new Promise((resolve, reject) => {
    request({host:'127.0.0.1', port, path, headers:{host:'127.0.0.1:8766',...headers}}, resolve)
      .on('error', reject).end();
  });
  const blocked = await get('/usb/events', {origin:'https://example.com'});
  assert.equal(blocked.statusCode, 403);
  blocked.resume();
  const netlifyOrigin = 'https://beatblocks-studio.netlify.app';
  const netlifyStream = await get('/usb/events', {origin:netlifyOrigin});
  assert.equal(netlifyStream.statusCode, 200);
  assert.equal(netlifyStream.headers['access-control-allow-origin'], netlifyOrigin);
  netlifyStream.destroy();
  const rebound = await get('/usb/events', {host:'example.com'});
  assert.equal(rebound.statusCode, 403);
  rebound.resume();
  const secretPath = await get('/api/sessions/test');
  assert.equal(secretPath.statusCode, 404);
  secretPath.resume();
  const page = await get('/');
  assert.equal(page.statusCode, 200);
  assert.equal(page.headers['cache-control'], 'no-store');
  page.resume();

  update('connected');
  const origin = 'https://beatblocks-playground.homerclare.chatgpt.site';
  const stream = await get('/usb/events', {origin});
  t.after(() => stream.destroy());
  assert.equal(stream.headers['access-control-allow-origin'], origin);
  const lines = (await import('node:readline')).createInterface({input:stream})[Symbol.asyncIterator]();
  async function nextStatus() {
    for (;;) {
      const {value, done} = await lines.next();
      if (done) throw new Error('USB stream ended unexpectedly');
      if (value.startsWith('data: ')) return value.slice(6);
    }
  }
  assert.equal(await nextStatus(), 'connected');
  update('disconnected');
  assert.equal(await nextStatus(), 'disconnected');
  update('connected');
  assert.equal(await nextStatus(), 'connected');
  update('unknown');
  assert.equal(await nextStatus(), 'unknown');
});
