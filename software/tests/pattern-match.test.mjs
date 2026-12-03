import test from 'node:test';
import assert from 'node:assert/strict';
import { BoardFrameReader, MatchGame } from '../web/game/pattern-match.mjs';

const top = 'RK[0,1,0,0,0,1,0,0]';
const bottom = 'RS[0,0,0,1,0,0,0,0]';
const firstTarget = (1 << 1) | (1 << 5) | (1 << 11);

test('scores only paired physical rows in a complete board reply', () => {
  const reader = new BoardFrameReader();
  for (const line of [top, 'UIS[0,0,0,1,0,0,0,0]', 'BPM 96', bottom, 'BPM 96',
    top, 'RS[1,0]', 'BPM 96', top, bottom]) {
    assert.equal(reader.read(line), null);
  }
  assert.deepEqual(reader.read('BPM 96'), { mask: firstTarget, bpm: 96 });
  assert.equal(reader.read('BPM 96'), null);
});

test('a match needs all three magnets, no extras, and a fresh reading before timeout', () => {
  const game = new MatchGame();
  game.start(0, 120);
  assert.equal(game.deadline, 4000);
  game.observe(firstTarget & ~(1 << 1), 50);
  game.observe(firstTarget | 1, 100);
  assert.equal(game.score, 0);
  game.observe(firstTarget, 3999);
  game.observe(firstTarget, 4000);
  assert.equal(game.score, 1);
  assert.equal(game.phase, 'matched');
  const first = game.target;
  game.advance(game.deadline, 60);
  assert.equal(game.round, 2);
  assert.equal((first ^ game.target).toString(2).split('1').length - 1, 2);
  game.observe(game.target, game.deadline);
  assert.equal(game.score, 1);
  assert.equal(game.phase, 'missed');
});

test('five rounds finish once and a replay starts with a clean score', () => {
  const game = new MatchGame();
  game.start(0, 50);
  for (let round = 1; round <= 5; round++) {
    assert.equal(game.round, round);
    game.observe(game.target, game.deadline - 1);
    game.advance(game.deadline, 50);
  }
  assert.equal(game.phase, 'finished');
  assert.equal(game.score, 5);
  game.start(100000, 170);
  assert.equal(game.round, 1);
  assert.equal(game.score, 0);
  assert.equal(game.target, firstTarget);
});
