import assert from 'node:assert/strict';
import test from 'node:test';
import { createPlayer } from '../web/recorder/player.mjs';
import { SOUND_PCM } from '../lib/sound-samples.mjs';

const take = [
  {ms: 0, top: 1, bottom: 0, bpm: 96, kit: 0, step: 0, hits: 1},
  {ms: 100, top: 1, bottom: 2, bpm: 96, kit: 0, step: 1, hits: 2},
  {ms: 100, top: 1, bottom: 6, bpm: 96, kit: 0, step: 1, hits: 0},
  {ms: 600, top: 0, bottom: 6, bpm: 150, kit: 2, step: 2, hits: 6},
  {ms: 1200, top: 0, bottom: 0, bpm: 150, kit: 2, step: 5, hits: 0}
];

async function playback(t) {
  let now = 0, nextTask = 0, finishes = 0;
  const animations = new Map(), intervals = new Map(), sources = [], draws = [];
  const install = (name, value) => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, {configurable: true, writable: true, value});
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    });
  };
  install('AudioContext', class {
    state = 'running';
    get currentTime() { return now; }
    async resume() {}
    createGain() { return {gain: {}, connect() {}}; }
    createBuffer(_channels, length, sampleRate) {
      const samples = new Float32Array(length);
      return {duration: length / sampleRate, getChannelData: () => samples};
    }
    createBufferSource() {
      const source = {
        connect() {}, disconnect() { this.disconnected = true; },
        start(at, offset = 0) { Object.assign(this, {at, offset}); },
        stop() { this.stopped = true; }
      };
      sources.push(source);
      return source;
    }
  });
  install('setInterval', fn => { intervals.set(++nextTask, fn); return nextTask; });
  install('clearInterval', id => intervals.delete(id));
  install('requestAnimationFrame', fn => { animations.set(++nextTask, fn); return nextTask; });
  install('cancelAnimationFrame', id => animations.delete(id));
  const player = createPlayer((frame, ms, duration) => draws.push({frame, ms, duration}), () => finishes++);
  await player.prepare();
  return {
    player, sources, draws, animations, intervals, get finishes() { return finishes; },
    advance(ms) {
      now += ms / 1000;
      for (const fn of intervals.values()) fn();
      for (const source of sources) {
        if (!source.disconnected && now >= source.at + source.buffer.duration - source.offset) source.onended?.();
      }
      const pending = [...animations.values()];
      animations.clear();
      for (const fn of pending) fn();
    }
  };
}

test('seeking back restores board state and overlapping samples at the requested offsets', async t => {
  const p = await playback(t);
  p.player.play(take);
  const initial = p.sources.slice();
  assert.equal(initial.length, 2); // kick now, snare scheduled ahead
  p.player.seek(180);
  assert.ok(initial.every(source => source.stopped && source.disconnected));
  assert.deepEqual(p.draws.at(-1), {frame: take[2], ms: 180, duration: 1200});
  assert.deepEqual(p.sources.slice(2).map(source => source.offset), [.18, .08]);

  p.player.seek(600);
  assert.equal(p.draws.at(-1).frame, take[3]);
  const simultaneous = p.sources.slice(4);
  assert.deepEqual(simultaneous.map(source => source.offset), [0, 0]);
  assert.deepEqual(simultaneous.map(source => source.buffer.duration), [3308 / 44100, .05]);
  p.player.seek(100);
  assert.equal(p.draws.at(-1).frame, take[2]);
  assert.deepEqual(p.sources.slice(6).map(source => source.offset), [.1, 0]);
});

test('silent gaps advance progress and a backward seek reschedules the next beat on time', async t => {
  const p = await playback(t);
  p.player.play(take);
  p.player.seek(850);
  const count = p.sources.length;
  p.advance(140);
  assert.deepEqual(p.draws.at(-1), {frame: take[3], ms: 990, duration: 1200});
  assert.equal(p.sources.length, count);
  p.player.seek(450);
  assert.equal(p.draws.at(-1).frame, take[2]);
  const next = p.sources.slice(count);
  assert.equal(next.length, 2);
  assert.ok(next.every(source => Math.abs(source.at - .29) < 1e-9 && source.offset === 0));
  p.advance(160);
  assert.equal(p.draws.at(-1).frame, take[3]);
});

test('replay and seek use each hit’s recorded row assignment, including overlapping tails and the partner hat', async t => {
  const p = await playback(t);
  const frames = [
    {...take[0], topSound:2, bottomSound:4, hits:3},
    {...take[1], topSound:2, bottomSound:3, hits:6},
    {...take[4], topSound:2, bottomSound:3}
  ];
  p.player.play(frames);
  const lengths = sources => sources.map(source => Math.round(source.buffer.duration * 44100));
  assert.deepEqual(lengths(p.sources), [11466, 5292, 7938, 2205]);
  p.player.seek(110);
  assert.equal(p.draws.at(-1).frame, frames[1]);
  assert.deepEqual(lengths(p.sources.slice(4)), [11466, 5292, 7938, 2205]);
  assert.deepEqual(p.sources.slice(4).map(source => source.offset), [.11, .11, .01, .01]);
  p.player.seek(0);
  assert.equal(p.draws.at(-1).frame, frames[0]);
});

test('seeking plays the original samples for every historical kit and expanded instrument', async t => {
  const p = await playback(t);
  const changes = [
    [{kit:0}, ['kick','snare']],
    [{kit:1}, ['tom','clap']],
    [{kit:2}, ['woodblock','claves']],
    [{topSound:6,bottomSound:7}, ['piano','bass']],
    [{topSound:8,bottomSound:9}, ['guitar','shaker']],
    [{topSound:10,bottomSound:11}, ['bell','guzheng']],
    [{topSound:12,bottomSound:13}, ['pipa','erhu']],
    [{topSound:14,bottomSound:15}, ['dizi','bianzhong']]
  ];
  const frames = changes.map(([pair], i) => ({...take[0], ...pair, ms:3000*i, hits:3}));
  p.player.play([...frames, {...take[4], ms:3000*changes.length}]);
  for (const [i, [, keys]] of changes.entries()) {
    const start = p.sources.length;
    p.player.seek(frames[i].ms);
    const onsets = p.sources.slice(start).filter(source => source.offset === 0);
    assert.equal(onsets.length, 2);
    keys.forEach((key, row) => {
      assert.ok(SOUND_PCM[key], 'sample for ' + key);
      const pcm = Buffer.from(SOUND_PCM[key], 'base64');
      const samples = onsets[row].buffer.getChannelData(0);
      assert.equal(samples.length, pcm.length / 2, key);
      for (let j = 0; j < samples.length; j += 47) assert.equal(samples[j], pcm.readInt16LE(j*2)/32768, key);
    });
  }
});

test('seek and automatic completion clear active callbacks and sources exactly once', async t => {
  const p = await playback(t);
  p.player.play(take);
  const oldSchedule = [...p.intervals.values()][0], oldDraw = [...p.animations.values()][0];
  p.player.seek(-50);
  assert.equal(p.draws.at(-1).ms, 0);
  p.player.seek(1300);
  assert.deepEqual(p.draws.at(-1), {frame: take[4], ms: 1200, duration: 1200});
  assert.equal(p.finishes, 1);
  assert.equal(p.animations.size + p.intervals.size, 0);
  const drawsAtEnd = p.draws.length, sourcesAtEnd = p.sources.length;
  oldSchedule(); oldDraw(); p.player.seek(50);
  assert.equal(p.draws.length, drawsAtEnd);
  assert.equal(p.sources.length, sourcesAtEnd);
  assert.ok(p.sources.every(source => source.stopped && source.disconnected));
  p.player.play(take);
  p.player.seek(1190);
  p.advance(50);
  assert.equal(p.finishes, 2);
  assert.deepEqual(p.draws.at(-1), {frame: take[4], ms: 1200, duration: 1200});
  p.player.play(take);
  p.player.stop();
  p.advance(1500);
  assert.equal(p.finishes, 2);
});
