/**
 * Load one still, run an expression in the page, redraw and save it:
 *   node tools/probe.mjs <shot> <u> <out.png> [expression]
 */
import { launch, sleep } from './cdp.mjs';

const [shot, u, out, expr = ''] = process.argv.slice(2);
const [W, H] = (process.env.SIZE || '1920x1080').split('x').map(Number);
const page = await launch({ width: W, height: H });
try {
  await page.front();
  await page.send('Page.navigate', { url: `http://127.0.0.1:8102/?still&shot=${shot}&u=${u}&frames=24&scale=1&res=${W}x${H}` });
  for (let i = 0; i < 240; i++) {
    await sleep(250);
    if (await page.evaluate('!!(window.__ready || window.__error)')) break;
  }
  const result = expr ? await page.evaluate(expr) : null;
  if (result !== null && result !== undefined) console.log(JSON.stringify(result));
  await page.evaluate('new Promise((done) => { let k = 0; const go = () => { window.__tour.director.render(); if (++k < 20) setTimeout(go, 0); else setTimeout(done, 100); }; go(); })');
  await page.shot(out);
  for (const line of page.log) console.log(line);
} finally {
  await page.close();
}
