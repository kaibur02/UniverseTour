/**
 * Offline recording (?record, driven by tools/record.mjs). The tour is stepped
 * frame by frame at a fixed rate with several renders blended into each frame, so
 * picture quality no longer depends on keeping up with the display, and the score
 * is composed into a file alongside. The driver pulls one piece at a time through
 * window.__take(), over the browser's debugging connection: uploads from a busy
 * headless page were seen to be cancelled at random. The live tour is not touched.
 */
import { SHOTS } from './shots.js';
import { Score } from './audio/score.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const SLICE = 3 << 20;

export function record(engine, director, q) {
  const pieces = tour(engine, director, q);
  window.__take = async () => (await pieces.next()).value ?? null;
}

async function* tour(engine, director, q) {
  const fps = Number(q.get('fps') || 60);
  const sub = Number(q.get('sub') || 3);
  const first = director.index;
  const only = q.has('only');
  const limit = Number(q.get('seconds') || 0);
  const quality = Number(q.get('jpeg') || 0.96);
  const shots = only ? [SHOTS[first]] : SHOTS.slice(first);
  const length = Math.min(limit || Infinity, shots.reduce((a, s) => a + s.duration, 0));
  const total = Math.round(length * fps);
  const canvas = engine.gl.canvas;

  /* everything a world needs is baked before its first frame */
  const settle = async () => {
    while (director.pending || !director.current) {
      await wait(30);
      director.update(0);
    }
    const next = director.upcoming;
    while (next && !next.done) {
      if (!director.work(next, Infinity)) await wait(30);
    }
  };
  await settle();
  /* let the picture settle before the first frame is kept */
  for (let i = 0; i < 24; i++) director.render();

  for (let n = 0; n < total; n++) {
    for (let k = 0; k < sub; k++) {
      director.update(1 / (fps * sub));
      if (director.pending || (director.upcoming && !director.upcoming.done)) await settle();
      director.render();
    }
    /* read in the same task that drew it. toDataURL encodes at once, whereas
       toBlob waits for idle time that a busy hidden page rarely has */
    const url = canvas.toDataURL('image/jpeg', quality);
    yield { frame: url.slice(url.indexOf(',') + 1), n: n + 1, total, shot: director.shot.id };
  }
  if (q.has('silent')) return;
  const sound = await soundtrack(shots, director.baseSeed, length);
  for (let at = 0; at < sound.size; at += SLICE) yield { sound: await base64(sound.slice(at, at + SLICE)) };
}

function base64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** The same score the live tour composes, rendered ahead of the pictures. */
async function soundtrack(shots, seed, length) {
  const rate = 48000;
  const ctx = new OfflineAudioContext(2, Math.ceil(length * rate), rate);
  const score = new Score(ctx);
  let shown = -1;
  const cue = (t) => {
    let i = 0;
    let at = t;
    while (i < shots.length - 1 && at >= shots[i].duration) at -= shots[i++].duration;
    const u = Math.min(at / shots[i].duration, 1);
    if (i !== shown) {
      shown = i;
      score.enter(shots[i], seed, u);
    }
    score.progress(u, false);
    score.tick();
  };
  cue(0);
  for (let t = 0.128; t < length - 0.1; t += 0.128) {
    ctx.suspend(t).then(() => {
      cue(t);
      ctx.resume();
    });
  }
  return wav(await ctx.startRendering());
}

function wav(buffer) {
  const n = buffer.length;
  const channels = buffer.numberOfChannels;
  const bytes = n * channels * 2;
  const view = new DataView(new ArrayBuffer(44 + bytes));
  const text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + bytes, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, bytes, true);
  const data = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c));
  let at = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < channels; c++) {
      view.setInt16(at, Math.max(-1, Math.min(1, data[c][i])) * 32767, true);
      at += 2;
    }
  }
  return new Blob([view.buffer], { type: 'audio/wav' });
}
