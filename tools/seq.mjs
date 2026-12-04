/**
 * Capture a moving sequence as real playback would draw it, for judging motion:
 *   node tools/seq.mjs <shot> <u> <count> <secondsApart> <outDir>
 * Frames between captures are rendered at 60 per second so temporal filtering behaves normally.
 */
import { mkdirSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';

const [shot = 'ice', u = '0.4', count = '6', apart = '0.25', out = 'shots/seq'] = process.argv.slice(2);
const [W, H] = (process.env.SIZE || '1920x1080').split('x').map(Number);
mkdirSync(out, { recursive: true });
const page = await launch({ width: W, height: H });
try {
  await page.front();
  await page.send('Page.navigate', { url: `http://127.0.0.1:8102/?still&shot=${shot}&u=${u}&frames=30&scale=1&res=${W}x${H}` });
  for (let i = 0; i < 240; i++) {
    await sleep(250);
    if (await page.evaluate('!!(window.__ready || window.__error)')) break;
  }
  const error = await page.evaluate('window.__error || null');
  if (error) throw new Error(error);
  await page.evaluate('window.__tour.director.manual = false');
  const steps = Math.max(1, Math.round(Number(apart) * 60));
  for (let n = 0; n < Number(count); n++) {
    await page.evaluate(`new Promise((done) => { const d = window.__tour.director; let k = 0; const go = () => { d.update(1 / 60); d.render(); if (++k < ${steps}) setTimeout(go, 0); else setTimeout(done, 60); }; go(); })`);
    await page.shot(`${out}/${shot}_${String(n).padStart(2, '0')}.png`);
  }
  for (const line of page.log) console.log(line);
} finally {
  await page.close();
}
