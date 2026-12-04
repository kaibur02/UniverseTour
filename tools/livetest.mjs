#!/usr/bin/env node
/** Runs the live tour: director start, manual keys, every transition, errors. */
import { mkdirSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';

const base = process.argv[2] || 'http://127.0.0.1:8102/';
const out = new URL('../shots/live', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const b = await launch({ width: 1600, height: 900 });
let bad = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${detail}`); if (!ok) bad++; };
const state = async () => (await b.front(), b.evaluate(`(() => { const d = window.__tour?.director; return d && { shot: d.shot.id, u: +d.u.toFixed(3), manual: d.manual, paused: d.paused, speed: d.speed, help: !document.getElementById('help').hidden, error: window.__error || null, perf: window.__perf }; })()`));
try {
  await b.send('Page.navigate', { url: base });
  await b.front();
  await sleep(1200);
  await b.shot(`${out}/first_second.png`);
  await sleep(4000);
  let s = await state();
  check('director starts on the opening shot', s?.shot === 'dawn' && !s.manual && !s.help && !s.error, JSON.stringify(s));
  await b.shot(`${out}/opening_5s.png`);
  await b.key('4');
  await sleep(1500);
  s = await state();
  check('number key selects a camera', s.shot === 'storm' && s.manual && s.help, s.shot);
  await b.key('w');
  await b.key('w');
  s = await state();
  check('W raises travel speed', s.speed === 2, `speed ${s.speed}`);
  await b.key(' ');
  const before = (await state()).u;
  await sleep(1200);
  s = await state();
  check('space pauses', s.paused && Math.abs(s.u - before) < 1e-3);
  await b.key(' ');
  await b.key('h');
  check('H hides controls', !(await state()).help);
  await b.key('c');
  s = await state();
  check('C returns to director', !s.manual && !s.help);
  const n = await b.evaluate('window.__tour.SHOTS.length');
  for (let i = 0; i <= n; i++) {
    const from = await state();
    await b.evaluate('window.__tour.director.u = 0.9995');
    const t0 = Date.now();
    let now = from;
    while (Date.now() - t0 < 15000 && now.shot === from.shot) { await sleep(120); now = await state(); }
    for (let k = 0; k < 8; k++) { await sleep(120); await b.front(); }
    now = await state();
    check(`transition ${from.shot} -> ${now.shot}`, now.shot !== from.shot && !now.error, `${now.error ?? ''} gpu ${now.perf?.gpuMs?.toFixed(1)}ms scale ${now.perf?.scale}`);
    if (now.error) break;
  }
} finally {
  if (b.log.length) console.log(b.log.slice(0, 12).join('\n'));
  await b.close();
}
process.exit(bad ? 1 : 0);
