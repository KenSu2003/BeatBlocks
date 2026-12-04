import test from 'node:test';
import assert from 'node:assert/strict';
import { viewFromUrl, urlForView } from '../web/navigation.mjs';

test('hardware bookmarks and shared invitations open the intended view', () => {
  for (const [suffix, view] of [['#game', 'game'], ['#sequencer', 'board'], ['#room=abc', 'studio'], ['?view=board#room=abc', 'board'], ['?view=unknown', 'studio']]) {
    assert.equal(viewFromUrl(new URL('https://example.org/beatblocks/' + suffix)), view);
  }
});
test('switching views retains the session token and existing query parameters', () => {
  const start = new URL('https://example.org/beatblocks/?lang=en#room=abc');
  const game = urlForView(start, 'game');
  assert.equal(game.hash, '#room=abc');
  assert.equal(viewFromUrl(game), 'game');
  assert.equal(urlForView(game, 'studio').href, start.href);
  assert.equal(urlForView(new URL('https://example.org/#game'), 'board').hash, '');
});

test('downloaded demos switch views without changing their local file path or query', () => {
  const studio = new URL('file:///tmp/BeatBlocks.html');
  const board = urlForView(studio, 'board');
  const game = urlForView(board, 'game');
  assert.equal(board.search, '');
  assert.equal(viewFromUrl(board), 'board');
  assert.equal(viewFromUrl(game), 'game');
  assert.equal(urlForView(game, 'studio').href, studio.href);
});
