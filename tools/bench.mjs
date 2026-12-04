#!/usr/bin/env node
/** True frame cost on the GPU: render, force a sync, divide. node tools/bench.mjs [WxH] [scale] */
import { launch, sleep } from './cdp.mjs';

const [W, H] = (process.argv[2] || '2560x1440').split('x').map(Number);
const scale = Number(process.argv[3] || 0.8);
const base = process.argv[4] || 'http://127.0.0.1:8102/';
const shots = (process.env.SHOTS || 'dawn,ice,storm,frozen,sunrise,suns,furnace,nursery,maw,insignificance,between,pale').split(',');
const b = await launch({ width: W, height: H });
const results = [];
try {
  await b.send('Page.navigate', { url: `${base}?still&shot=dawn&res=${W}x${H}&scale=${scale}&frames=4` });
  await b.front();
  for (let i = 0; i < 100 && !(await b.evaluate('!!window.__ready || !!window.__error')); i++) await sleep(200);
  for (const shot of shots) {
    const row = { shot };
    for (const u of [0.15, 0.5, 0.85]) {
      row[`u${u}`] = await b.evaluate(`(() => {
        const { director: d, engine: e, SHOTS } = window.__tour;
        const index = SHOTS.findIndex((s) => s.id === '${shot}');
        d.show(index, 0, ${u}); d.manual = true; d.manualAge = 10; d.clock = ${u} * SHOTS[index].duration;
        const gl = e.gl, px = new Uint8Array(4);
        const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        d.render(); d.render(); sync();
        const t = performance.now();
        for (let i = 0; i < 24; i++) { d.clock += 1 / 60; d.render(); if (i % 4 === 3) sync(); }
        return +((performance.now() - t) / 24).toFixed(2);
      })()`);
    }
    results.push(row);
    console.log(shot.padEnd(16), 'ms per frame:', row['u0.15'], row['u0.5'], row['u0.85']);
  }
} finally {
  if (b.log.length) console.log(b.log.slice(0, 5).join('\n'));
  await b.close();
}
