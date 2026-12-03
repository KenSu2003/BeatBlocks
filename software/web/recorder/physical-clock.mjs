// Firmware advances one eighth note at a time using integer milliseconds.
// A new board snapshot always replaces this projection, including on a tempo change or reboot.
export const offlineAfterMs = 9000;

// The board timestamps LED edges in UTC. Use the browser's UTC clock when the
// measured round trip is consistent with it. This avoids shifting an LED early
// or late just because the request and response took different routes.
export function boardTime(clock, localUtc = Date.now()) {
  if (!clock.ready) return localUtc;
  const serverUtc = clock.now();
  return Math.abs(serverUtc-localUtc) <= clock.errorMs ? localUtc : serverUtc;
}

export function physicalPhase(board, now) {
  if (!Number.isInteger(board?.step) || !Number.isFinite(board.stepAt) ||
      !Number.isInteger(board.bpm) || board.bpm < 50 || board.bpm > 170 ||
      !Number.isFinite(now) || now - board.seen >= offlineAfterMs) return null;
  const duration = Math.floor(30000 / board.bpm);
  const elapsed = Math.max(0, now - board.stepAt);
  const steps = Math.floor(elapsed / duration);
  return {step: (board.step + steps) % 8, next: board.stepAt + (steps + 1) * duration};
}

// In a pattern round the ESP32 locks the dial speed for one complete LED sweep.
// Hold LED 8 until a new round or terminal report arrives.
export function patternSweep(song,now) {
  if (!['count','play'].includes(song?.phase) || !(song.windowMs>0) || !(song.dueAt>0)) return null;
  const start=song.dueAt-song.windowMs, stepMs=song.windowMs/8;
  const step=Math.max(0,Math.min(7,Math.floor((now-start)/stepMs)));
  return {step,next:step<7?start+(step+1)*stepMs:Infinity};
}

export function liveBoardFrame(board, event) {
  if (!board || !event || event.stream !== board.stream ||
      event.top !== board.top || event.bottom !== board.bottom ||
      (board.topSound != null && (event.topSound !== board.topSound || event.bottomSound !== board.bottomSound)) ||
      (board.kit != null && event.kit !== board.kit)) return board;
  return {
    ...board,
    kit: board.kit ?? event.kit,
    step: board.step ?? event.step,
    hitStep: event.step,
    hits: event.hits,
    ms: event.ms
  };
}
