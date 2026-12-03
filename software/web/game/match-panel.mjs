import { BEATS, ROUNDS, BoardFrameReader, MatchGame } from './pattern-match.mjs';

export function createMatchPanel() {
  const byId = id => document.getElementById(id);
  const board = byId('match-board');
  const start = byId('match-start');
  const progress = byId('match-progress');
  const cells = [];
  const reader = new BoardFrameReader();
  let game = new MatchGame();
  let frame = null;
  let lastSeen = -Infinity;
  let notice = 'Connect your board to read the magnets.';

  for (const row of ['Top', 'Bottom']) {
    const label = document.createElement('strong');
    label.textContent = row;
    board.append(label);
    for (let index = 1; index <= 8; index++) {
      const cell = document.createElement('span');
      cell.className = 'match-cell';
      cell.dataset.position = row + ' ' + index;
      cells.push(cell);
      board.append(cell);
    }
  }

  function render(now) {
    const active = ['matching', 'matched', 'missed'].includes(game.phase);
    start.textContent = active ? 'End game' : game.phase === 'finished' ? 'Play again' : 'Start game';
    start.disabled = !frame;
    byId('match-round').textContent = (game.round || '–') + ' / ' + ROUNDS;
    byId('match-score').textContent = String(game.score);
    byId('match-bpm').textContent = frame ? String(frame.bpm) : '–';
    const beatsLeft = game.phase === 'matching' ? Math.max(0, (game.deadline - now) / game.beatMs) : 0;
    progress.value = beatsLeft;
    byId('match-beats').textContent = game.phase === 'matching' ? Math.ceil(beatsLeft) + ' beats left' : '8 beats per round';
    let text = notice;
    if (game.phase === 'matching') text = 'Match the marked slots. Remove any extra magnets.';
    if (game.phase === 'matched') text = 'Match! One point. Listen to your rhythm.';
    if (game.phase === 'missed') text = 'Time’s up. Get ready for the next pattern.';
    if (game.phase === 'finished') text = 'Game over. You matched ' + game.score + ' of ' + ROUNDS + ' patterns.';
    if (byId('match-status').textContent !== text) byId('match-status').textContent = text;
    for (const [i, cell] of cells.entries()) {
      const wanted = active && Boolean(game.target & (1 << i));
      const occupied = frame && Boolean(frame.mask & (1 << i));
      let state = 'empty';
      if (wanted) state = occupied ? 'matched' : 'target';
      else if (occupied) state = active ? 'extra' : 'occupied';
      if (cell.dataset.state === state) continue;
      cell.dataset.state = state;
      cell.textContent = {empty:'·', target:'＋', matched:'✓', extra:'×', occupied:'●'}[state];
      cell.setAttribute('aria-label', cell.dataset.position + ', ' + state);
    }
  }

  function reset(message) {
    frame = null;
    lastSeen = -Infinity;
    reader.top = reader.bottom = null;
    game = new MatchGame();
    notice = message;
    render(performance.now());
  }

  function tick(now = performance.now()) {
    if (frame && now - lastSeen > 2200) {
      reset('Sensor readings stopped. Check USB, then start again.');
      return;
    }
    if (frame) game.advance(now, frame.bpm);
    render(now);
  }

  function receive(line) {
    const next = reader.read(line);
    if (!next) return;
    const now = performance.now();
    if (frame && now - lastSeen > 2200) reset('Board reconnected. Start a new game.');
    const first = !frame;
    frame = next;
    lastSeen = now;
    if (first) notice = 'Board ready. Place three magnets within reach.';
    game.observe(frame.mask, now);
    render(now);
  }

  start.addEventListener('click', () => {
    const now = performance.now();
    tick(now);
    if (!frame) return;
    if (game.phase === 'idle' || game.phase === 'finished') game.start(now, frame.bpm);
    else {
      game = new MatchGame();
      notice = 'Game ended. Start again when you’re ready.';
    }
    render(now);
  });

  progress.max = BEATS;
  render(performance.now());
  return { receive, reset, tick };
}
