const ROW = /^R([KS])\[([01](?:,[01]){7})\]$/;
const FIRST_TARGET = (1 << 1) | (1 << 5) | (1 << 11);
export const ROUNDS = 5;
export const BEATS = 8;

// Q returns RK, RS and BPM in order. UI rows and asynchronous logs are not sensor frames.
export class BoardFrameReader {
  top = null;
  bottom = null;

  read(line) {
    if (line.startsWith('RK[') || line.startsWith('RS[')) {
      if (line.startsWith('RK[')) this.top = null;
      this.bottom = null;
      const row = ROW.exec(line);
      if (row) {
        const bits = row[2].split(',').reduce((mask, bit, i) => mask | (Number(bit) << i), 0);
        if (row[1] === 'K') this.top = bits;
        else if (this.top !== null) this.bottom = bits;
      }
    }
    if (!line.startsWith('BPM ')) return null;
    const bpm = Number(line.slice(4));
    let frame = null;
    if (this.top !== null && this.bottom !== null && Number.isInteger(bpm) && bpm >= 50 && bpm <= 170) {
      frame = { mask: this.top | (this.bottom << 8), bpm };
    }
    this.top = this.bottom = null;
    return frame;
  }
}

function moveOneMagnet(pattern) {
  const occupied = [];
  for (let i = 0; i < 16; i++) if (pattern & (1 << i)) occupied.push(i);
  const from = occupied[Math.floor(Math.random() * occupied.length)];
  const rowStart = from < 8 ? 0 : 8;
  const empty = [];
  for (let i = rowStart; i < rowStart + 8; i++) if (!(pattern & (1 << i))) empty.push(i);
  const to = empty[Math.floor(Math.random() * empty.length)];
  return pattern ^ (1 << from) ^ (1 << to);
}

export class MatchGame {
  phase = 'idle';
  score = 0;
  round = 0;
  target = 0;
  deadline = 0;
  beatMs = 0;

  start(now, bpm) {
    this.round = 0;
    this.score = 0;
    this.nextRound(now, bpm);
  }

  nextRound(now, bpm) {
    this.round++;
    this.target = this.round === 1 ? FIRST_TARGET : moveOneMagnet(this.target);
    this.beatMs = 60000 / bpm;
    this.deadline = now + BEATS * this.beatMs;
    this.phase = 'matching';
  }

  observe(mask, now) {
    if (this.phase !== 'matching') return;
    if (this.expireRound(now)) return;
    if (mask === this.target) {
      this.score++;
      this.phase = 'matched';
      this.deadline = now + this.beatMs * 4;
    }
  }

  expireRound(now) {
    if (this.phase !== 'matching' || now < this.deadline) return false;
    this.phase = 'missed';
    this.deadline = now + this.beatMs * 2;
    return true;
  }

  advance(now, bpm) {
    if (now < this.deadline || this.expireRound(now)) return;
    if (this.phase === 'matched' || this.phase === 'missed') {
      if (this.round === ROUNDS) this.phase = 'finished';
      else this.nextRound(now, bpm);
    }
  }
}
