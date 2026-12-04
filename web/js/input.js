/** Keys and mouse. Director mode never shows anything on screen. */
import { SHOTS } from './shots.js';

const SPEEDS = [-3, -2, -1, -0.5, -0.25, 0, 0.25, 0.5, 1, 1.5, 2, 3, 5, 8];

export function controls(canvas, engine, director, score) {
  const help = document.getElementById('help');
  let hidden = false;
  let idleTimer = 0;
  let wake = null;

  const draw = () => {
    const show = director.manual && !hidden;
    help.hidden = !show;
    if (!show) return;
    const speed = director.paused ? 'paused' : `speed ×${director.speed}`;
    const rows = [
      ['1–9, 0, -, =', 'cameras'],
      ['mouse', 'look around'],
      ['W / S', 'faster / slower'],
      ['space', director.paused ? 'resume' : 'pause'],
      ['C', 'director mode'],
      ['F', 'fullscreen'],
      ['H', 'hide controls'],
    ];
    help.replaceChildren();
    const now = document.createElement('span');
    now.className = 'now';
    now.textContent = `${director.shot.title}, ${speed}`;
    help.append(now);
    for (const [k, v] of rows) {
      const b = document.createElement('b');
      b.textContent = k;
      const s = document.createElement('span');
      s.textContent = v;
      help.append(b, s);
    }
  };

  const idle = () => {
    document.body.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => document.body.classList.add('idle'), 1800);
  };
  document.body.classList.add('idle');

  const keepAwake = async () => {
    try {
      if (!wake || wake.released) wake = await navigator.wakeLock?.request('screen');
    } catch {
      /* not allowed here; the screen may sleep */
    }
  };
  keepAwake();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) keepAwake();
    score?.visibility(!document.hidden);
  });

  const fullscreen = async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  };

  const jump = (index) => {
    director.manual = true;
    director.paused = false;
    director.show(index, director.cycle, 0);
    director.manualAge = 0;
    draw();
  };

  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    score?.start();
    const key = e.key.toLowerCase();
    const index = SHOTS.findIndex((s) => s.key === key);
    if (index >= 0) jump(index);
    else if (key === 'c') director.toggleManual();
    else if (key === 'h') hidden = !hidden;
    else if (key === 'f') fullscreen().catch(() => {});
    else if (key === ' ') {
      e.preventDefault();
      director.paused = !director.paused;
    } else if ((key === 'w' || key === 's') && director.manual) {
      let i = SPEEDS.indexOf(director.speed);
      if (i < 0) i = SPEEDS.indexOf(1);
      director.speed = SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, i + (key === 'w' ? 1 : -1)))];
    } else if ((key === 'arrowright' || key === 'n') && !e.repeat) {
      const [i, cycle] = director.after(director.index, director.cycle);
      director.show(i, cycle, 0);
    } else return;
    draw();
  });

  const look = (dx, dy) => {
    director.yaw = Math.max(-2.6, Math.min(2.6, director.yaw + dx * 0.0017));
    director.pitch = Math.max(-1.25, Math.min(1.25, director.pitch - dy * 0.0017));
  };

  addEventListener('mousemove', (e) => {
    idle();
    if (director.manual) look(e.movementX, e.movementY);
  });
  canvas.addEventListener('click', () => {
    score?.start();
    if (director.manual) canvas.requestPointerLock?.();
  });
  canvas.addEventListener('dblclick', () => fullscreen().catch(() => {}));

  director.onChange = draw;
  draw();
}
