import {instrumentsFor} from '../../lib/sound-catalog.mjs';

export function createBoard(grid, dial, tempo, playhead) {
  function span(parent, className, text = '') {
    const node = document.createElement('span');
    node.className = className;
    node.textContent = text;
    parent.append(node);
    return node;
  }

  span(grid, 'step-title', 'Step');
  const lights = Array.from({length: 8}, (_, i) => {
    const head = span(grid, 'step-number');
    span(head, 'led');
    span(head, '', String(i + 1));
    return head;
  });

  const rows = ['top', 'bottom'].map((side) => {
    const label = span(grid, 'track-label ' + side);
    const name = span(label, 'track-name');
    const hint = span(label, 'track-hint');
    const slots = lights.map(() => {
      const slot = span(grid, 'pad slot ' + side);
      const block = span(slot, 'token');
      span(block, 'token-mark');
      return slot;
    });
    return {side, name, hint, slots};
  });

  return function draw(frame) {
    const instruments = instrumentsFor(frame);
    const step = frame?.step ?? -1;
    const positions = [];
    const songMode = frame?.song?.musicPlaying || ['count','play','paused'].includes(frame?.song?.phase);

    rows.forEach(({side, name, hint, slots}, row) => {
      const rowName = row === 0 ? 'Top row' : 'Bottom row';
      if (songMode) {
        name.textContent = rowName;
        hint.textContent = '';
      } else {
        name.textContent = frame ? instruments[row].name : rowName;
        hint.textContent = frame ? instruments[row].hint : '';
      }
      const mask = frame?.[side] ?? 0;
      const steps = [];
      slots.forEach((slot, i) => {
        const occupied = Boolean(mask & (1 << i));
        slot.dataset.on = String(occupied);
        slot.classList.toggle('current', i === step);
        slot.classList.toggle('hit', occupied && i === step && Boolean(frame.hits & (1 << row)));
        if (occupied) steps.push(i + 1);
      });
      if (frame) positions.push(rowName + ', ' + name.textContent + (steps.length ? ', steps ' + steps.join(', ') : ', empty'));
    });

    grid.setAttribute('aria-label', positions.length ? positions.join('. ') : 'Waiting for board data.');
    lights.forEach((head, i) => head.classList.toggle('current', i === step));
    if (frame?.bpm != null) {
      // The physical tempo knob turns counterclockwise to speed up.
      dial.style.setProperty('--angle', (130 - (frame.bpm - 50) * 260 / 120) + 'deg');
    } else {
      dial.style.removeProperty('--angle');
    }
    dial.classList.toggle('known', frame?.bpm != null);
    tempo.textContent = (frame?.bpm ?? '—') + ' BPM';
    playhead.textContent = 'Step ' + (step >= 0 ? step + 1 : '—') + ' / 8';
  };
}
