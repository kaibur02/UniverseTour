import { Engine } from './engine/engine.js';
import { Director } from './director.js';
import { SHOTS, byId } from './shots.js';
import { Score } from './audio/score.js';
import { controls } from './input.js';
import { record } from './record.js';

const q = new URLSearchParams(location.search);
const canvas = document.getElementById('view');
const size = q.get('res')?.split('x').map(Number);

function fail(error) {
  console.error(error);
  window.__error = String(error.stack || error);
  const p = document.getElementById('error');
  p.hidden = false;
  p.textContent = `The tour can't start here. ${error.message}`;
}

try {
  const engine = new Engine(canvas, {
    res: size?.length === 2 ? size : null,
    scale: q.has('record') ? 1 : q.has('scale') ? Number(q.get('scale')) : null,
  });
  const still = q.has('still');
  const score = still || q.has('mute') || q.has('record') ? null : new Score();
  const director = new Director(engine, { seed: Number(q.get('seed') || 0), score });
  const start = Math.max(byId(q.get('shot') || 'dawn'), 0);
  /* the first world needs its files before anything can be drawn */
  director.show(start, 0, Number(q.get('u') || 0));

  if (q.has('record')) record(engine, director, q);
  else if (still) runStill(engine, director);
  else {
    controls(canvas, engine, director, score);
    runLive(engine, director);
    /* start every shader compiling early so later worlds arrive without a hitch */
    const warm = SHOTS.slice();
    const warmNext = () => {
      const shot = warm.shift();
      if (!shot) return;
      shot.make(engine, Number(q.get('seed') || 0));
      setTimeout(warmNext, 700);
    };
    setTimeout(warmNext, 2500);
  }
  window.__tour = { engine, director, score, SHOTS };
} catch (error) {
  fail(error);
}

function runLive(engine, director) {
  let last = performance.now();
  let tick = 0;
  let refresh = 16.7;
  let smoothInterval = 16.7;
  let lastDraw = last;
  const samples = [];
  const loop = (now) => {
    requestAnimationFrame(loop);
    const raw = now - last;
    last = now;
    /* learn the display's refresh, then draw every n-th vsync (never below 60 fps) */
    if (samples.length < 90 && raw > 2 && raw < 40) {
      samples.push(raw);
      if (samples.length === 90) refresh = [...samples].sort((a, b) => a - b)[22];
    }
    /* heavy worlds on fast displays give up some frames for sharpness: every n-th
       vsync nearest above 60 fps becomes the one nearest below it (165 Hz: 55) */
    const heavy = director.shot?.heavy;
    const stride = Math.max(1, heavy ? Math.ceil(1000 / refresh / 62) : Math.floor(1000 / refresh / 59));
    if (++tick % stride) return;
    const interval = now - lastDraw;
    lastDraw = now;
    const dt = Math.min(interval / 1000, 0.05);
    smoothInterval = smoothInterval * 0.92 + Math.min(interval, 100) * 0.08;
    engine.frameBudget = Math.min(refresh * stride, heavy ? 18.2 : 16.7) * 0.82;
    engine.minScale = heavy ? 0.7 : 0.45;
    try {
      director.update(dt);
      director.render();
      engine.adapt(now, smoothInterval / ((refresh * stride) / 16.7), director.baking);
      window.__perf = { gpuMs: engine.gpuMs, scale: engine.scale, interval: smoothInterval, stride, refresh };
    } catch (error) {
      fail(error);
      throw error;
    }
  };
  window.addEventListener('resize', () => engine.resize());
  requestAnimationFrame(loop);
}

/* stills must not depend on the tab being visible */
function next(fn) {
  setTimeout(fn, 4);
}

/** Deterministic frames for review: ?still&shot=id&u=0.4 */
function runStill(engine, director) {
  engine.scale = Number(q.get('scale') || 1);
  engine.opt.scale = engine.scale;
  director.manual = true;
  director.manualAge = 10;
  director.clock = director.u * director.shot.duration;
  const need = Number(q.get('frames') || 40);
  let n = 0;
  const loop = () => {
    try {
      if (director.pending) {
        director.show(...director.pending);
        director.manual = true;
        director.manualAge = 10;
        director.clock = director.u * director.shot.duration;
        return next(loop);
      }
      director.render();
      if (++n === need) {
        window.__ready = { gpuMs: engine.gpuMs };
      }
      if (n < need) next(loop);
    } catch (error) {
      fail(error);
    }
  };
  next(loop);
  /* only for the first shot of a still */
  window.__still = (id, u, frames = need) =>
    new Promise((resolve) => {
      director.show(byId(id), 0, u);
      director.manual = true;
      director.manualAge = 10;
      director.clock = u * director.shot.duration;
      let k = 0;
      const go = () => {
        director.render();
        if (++k < frames) next(go);
        else resolve(engine.gpuMs);
      };
      next(go);
    });
}
