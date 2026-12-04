#!/usr/bin/env node
/** Listens to the generative score numerically: level, peaks and silence per discovery. */
import { launch, sleep } from './cdp.mjs';

const base = process.argv[2] || 'http://127.0.0.1:8102/';
const b = await launch({ width: 640, height: 360, extra: ['--autoplay-policy=no-user-gesture-required'] });
let bad = 0;
try {
  await b.send('Page.navigate', { url: `${base}?res=320x180` });
  await b.front();
  await sleep(4000);
  const state = await b.evaluate(`(() => { const s = __tour.score; const a = s.ctx.createAnalyser(); a.fftSize = 4096; s.master.connect(a); window.__a = a; return s.ctx.state; })()`);
  console.log('audio context:', state);
  for (const [id, u] of [['dawn', 0.5], ['storm', 0.55], ['sunrise', 0.6], ['furnace', 0.35], ['maw', 0.85], ['maw', 0.97], ['between', 0.05]]) {
    const r = await b.evaluate(`(async () => { const { director: d, SHOTS } = __tour; d.show(SHOTS.findIndex((s) => s.id === '${id}'), 0, ${u}); d.manual = true; d.paused = false; d.speed = 0;
      const buf = new Float32Array(4096); let sum = 0, n = 0, peak = 0;
      await new Promise((r) => setTimeout(r, 9000));
      for (let i = 0; i < 30; i++) { await new Promise((r) => setTimeout(r, 100)); __a.getFloatTimeDomainData(buf); for (const v of buf) { sum += v * v; n++; peak = Math.max(peak, Math.abs(v)); } }
      return { rms: 10 * Math.log10(sum / n + 1e-12), peak, err: window.__error || null }; })()`);
    await b.front();
    const ok = r && !r.err && r.peak < 0.99;
    if (!ok) bad++;
    console.log(ok ? 'ok  ' : 'FAIL', `${id} @ ${u}`.padEnd(16), `rms ${r?.rms?.toFixed(1)} dBFS  peak ${r?.peak?.toFixed(2)}`);
  }
} finally {
  if (b.log.length) console.log(b.log.slice(0, 8).join('\n'));
  await b.close();
}
process.exit(bad ? 1 : 0);
