#!/usr/bin/env node
/**
 * Live-loop frame pacing on this machine's GPU, with adaptive quality running.
 *   node tools/perftest.mjs [url] [--window]   (--window uses a visible full-screen window)
 */
import { launch, sleep } from './cdp.mjs';

const base = process.argv[2]?.startsWith('http') ? process.argv[2] : 'http://127.0.0.1:8102/';
const windowed = process.argv.includes('--window');
const [W, H] = (process.env.SIZE || '2560x1440').split('x').map(Number);
const b = await launch({ width: W, height: H, headless: !windowed, extra: windowed ? ['--ozone-platform=wayland', '--start-fullscreen', '--mute-audio'] : [] });
const wait = async (ms) => {
  for (let t = 0; t < ms; t += 250) {
    await sleep(250);
    if (!windowed) await b.front();
  }
};
try {
  await b.send('Page.navigate', { url: base });
  if (!windowed) await b.front();
  await wait(6000);
  const info = await b.evaluate(`JSON.stringify({ inner: [innerWidth, innerHeight], canvas: [__tour.engine.w, __tour.engine.h], vis: document.visibilityState })`);
  console.log(info);
  await b.evaluate(`(() => { const d = __tour.director, render = d.render.bind(d); window.__stamps = []; d.render = () => { render(); __stamps.push(performance.now()); }; })()`);
  const ids = await b.evaluate('__tour.SHOTS.map((s) => s.id)');
  console.log('shot             fps    p95 ms   worst ms   scale  quality');
  for (const [i, id] of ids.entries()) {
    await b.evaluate(`__tour.director.show(${i}, 0, 0.3)`);
    await wait(4000);
    await b.evaluate('__stamps.length = 0');
    await wait(4000);
    const r = await b.evaluate(`(() => { const g = __stamps.slice(1).map((t, i) => t - __stamps[i]).sort((a, c) => a - c); const sum = g.reduce((a, c) => a + c, 0); return { fps: 1000 * g.length / sum, p95: g[Math.floor(g.length * 0.95)], max: g.at(-1), n: g.length, scale: __tour.engine.scale, q: __tour.engine.quality, vis: document.visibilityState, err: window.__error || null }; })()`);
    console.log(id.padEnd(16), r.fps?.toFixed(1).padStart(5), r.p95?.toFixed(1).padStart(8), r.max?.toFixed(1).padStart(10), String(r.scale).padStart(7), String(r.q).padStart(8), r.vis === 'visible' ? '' : r.vis, r.err ?? '');
  }
  console.log(await b.evaluate('JSON.stringify(window.__perf)'));
} finally {
  if (b.log.length) console.log(b.log.slice(0, 8).join('\n'));
  await b.close();
}
