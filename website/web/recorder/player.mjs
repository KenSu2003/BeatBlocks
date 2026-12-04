import { SOUND_PCM, SOUND_SAMPLE_RATE } from '../../lib/sound-samples.mjs';
import { instrumentsFor } from '../../lib/sound-catalog.mjs';

function soundBuffer(ctx,name){
 if(name==='hat'){
  const length=2205,buffer=ctx.createBuffer(1,length,SOUND_SAMPLE_RATE),out=buffer.getChannelData(0);
  let noise=0x9e3779b9,previous=0;
  for(let i=0;i<length;i++){
   noise^=noise<<13;noise^=noise>>>17;noise^=noise<<5;
   const value=(noise>>>17)-16384;out[i]=(value-previous)/4/32768*((length-i)/length)**2;previous=value;
  }
  return buffer;
 }
 const bytes=atob(SOUND_PCM[name]),buffer=ctx.createBuffer(1,bytes.length/2,SOUND_SAMPLE_RATE),out=buffer.getChannelData(0);
 for(let i=0;i<out.length;i++){
  const sample=bytes.charCodeAt(i*2)|(bytes.charCodeAt(i*2+1)<<8);
  out[i]=(sample>=32768?sample-65536:sample)/32768;
 }
 return buffer;
}

// A placement change and a beat can share a millisecond. The last frame at
// that time contains the board state, while every frame can contribute sound.
function firstFrameAfter(events, ms) {
  let low = 0, high = events.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (events[middle].ms <= ms) low = middle + 1;
    else high = middle;
  }
  return low;
}

export function createPlayer(draw, finished) {
  let ctx, output, animation, timer, events;
  let epoch = 0, longestSampleMs = 0;
  const buffers = new Map(), voices = new Set();

  function clearPlayback() {
    epoch++;
    cancelAnimationFrame(animation);
    clearInterval(timer);
    for (const voice of voices) {
      voice.onended = null;
      voice.stop();
      voice.disconnect();
    }
    voices.clear();
  }

  function stop() {
    clearPlayback();
    events = null;
  }

  async function prepare() {
    ctx ??= new AudioContext({latencyHint: 'interactive'});
    await ctx.resume();
    if (ctx.state !== 'running') throw new Error('Audio is paused. Press Replay again.');
    if (output) return;
    output = ctx.createGain();
    output.gain.value = .75;
    output.connect(ctx.destination);
    for (const name of [...Object.keys(SOUND_PCM), 'hat']) {
      const buffer = soundBuffer(ctx, name);
      buffers.set(name, buffer);
      longestSampleMs = Math.max(longestSampleMs, buffer.duration * 1000);
    }
  }

  function seek(ms) {
    if (!events?.length || !Number.isFinite(ms)) return;
    clearPlayback();
    const id = epoch;
    const duration = events.at(-1).ms;
    const position = Math.min(duration, Math.max(0, ms));
    const start = ctx.currentTime;
    const elapsedAt = time => position + (time - start) * 1000;
    // Include the tails of all samples still audible at the seek position.
    let audioIndex = firstFrameAfter(events, position - longestSampleMs);

    function schedule() {
      if (id !== epoch) return;
      const now = ctx.currentTime, elapsed = elapsedAt(now);
      while (audioIndex < events.length && events[audioIndex].ms <= elapsed + 180) {
        const frame = events[audioIndex++];
        if (!frame.hits) continue;
        const offset = Math.max(0, (elapsed - frame.ms) / 1000);
        const when = Math.max(now, start + (frame.ms - position) / 1000);
        const instruments = instrumentsFor(frame);
        for (let row = 0; row < 3; row++) {
          if (!(frame.hits & (1 << row))) continue;
          const name = row === 2 ? 'hat' : instruments[row].key;
          const buffer = buffers.get(name);
          if (offset >= buffer.duration) continue;
          const voice = ctx.createBufferSource();
          voice.buffer = buffer;
          voice.connect(output);
          voices.add(voice);
          voice.onended = () => { voices.delete(voice); voice.disconnect(); };
          voice.start(when, offset);
        }
      }
    }

    function render(elapsed) {
      if (id !== epoch) return;
      const at = Math.min(elapsed, duration);
      draw(events[firstFrameAfter(events, at) - 1], at, duration);
      if (at === duration) {
        stop();
        finished();
      } else {
        animation = requestAnimationFrame(() => render(elapsedAt(ctx.currentTime)));
      }
    }

    if (position < duration) {
      schedule();
      timer = setInterval(schedule, 45);
    }
    render(position);
  }

  function play(frames) {
    if (!frames.length) { stop(); return; }
    events = frames;
    seek(0);
  }

  return {prepare, play, stop, seek};
}
