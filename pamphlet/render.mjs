/** Renders pamphlet.html to one PNG at twice its layout size: node pamphlet/render.mjs */
import { fileURLToPath } from 'node:url';
import { launch, sleep } from '../tools/cdp.mjs';

const page = await launch({ width: 1200, height: 1600 });
try {
  await page.send('Page.navigate', { url: new URL('pamphlet.html', import.meta.url).href });
  await sleep(1200);
  await page.evaluate('Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]).then(() => true)');
  const height = await page.evaluate('Math.ceil(document.body.getBoundingClientRect().height)');
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1200, height, deviceScaleFactor: 2, mobile: false });
  await sleep(700);
  await page.shot(fileURLToPath(new URL('universe-tour-pamphlet.png', import.meta.url)));
  console.log(`1200x${height} at 2x`);
} finally {
  await page.close();
}
