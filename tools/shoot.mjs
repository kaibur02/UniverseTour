#!/usr/bin/env node
/**
 * Capture real frames with headless Chrome on the GPU.
 *   node tools/shoot.mjs --out shots/r1 --size 1920x1080 dawn:0.1 dawn:0.6 pale:0.5
 * Each spec is shot:u[:seed]. Prints GPU time per frame at full internal resolution.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? fallback : args.splice(i, 2)[1];
};
const out = resolve(opt('out', 'shots'));
const [W, H] = opt('size', '1920x1080').split('x').map(Number);
const base = opt('url', 'http://127.0.0.1:8102/');
const frames = Number(opt('frames', 40));
const scale = Number(opt('scale', 1));
const specs = args.length ? args : ['dawn:0.3'];
mkdirSync(out, { recursive: true });

const profile = mkdtempSync(join(tmpdir(), 'tour-shoot-'));
const chrome = spawn('google-chrome-stable', [
  '--headless=new', '--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--window-size=${W},${H}`,
  '--hide-scrollbars', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows', '--no-first-run', '--mute-audio', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function endpoint() {
  const file = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 200; i++) {
    if (existsSync(file)) {
      const [port] = readFileSync(file, 'utf8').split('\n');
      if (port) {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        const page = list.find((t) => t.type === 'page');
        if (page) return page.webSocketDebuggerUrl;
      }
    }
    await sleep(100);
  }
  throw new Error('Chrome did not start');
}

let failed = false;
try {
  const ws = new WebSocket(await endpoint());
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); }
    if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(d.params.type))
      console.log('console:', d.params.args.map((a) => a.value ?? a.description).join(' '));
    if (d.method === 'Runtime.exceptionThrown')
      console.log('exception:', d.params.exceptionDetails.exception?.description);
  };
  const send = (method, params = {}) => new Promise((r) => { const n = ++id; waiting.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });

  const retried = new Set();
  for (let n = 0; n < specs.length; n++) {
    const spec = specs[n];
    const [shot, u = '0.3', seed = '0'] = spec.split(':');
    const t0 = Date.now();
    await send('Page.bringToFront');
    await send('Page.navigate', { url: `${base}?still&shot=${shot}&u=${u}&seed=${seed}&frames=${frames}&scale=${scale}&res=${W}x${H}` });
    let state;
    while (Date.now() - t0 < 30000) {
      await sleep(250);
      state = await evaluate('window.__error ? {error: window.__error} : window.__ready ? window.__ready : null');
      if (state) break;
    }
    if (!state) console.log('debug:', await evaluate(`JSON.stringify({vis: document.visibilityState, href: location.search, tour: !!window.__tour, frame: window.__tour?.engine.frame, lost: window.__tour?.engine.gl.isContextLost()})`));
    if (!state && !retried.has(spec)) { retried.add(spec); n--; continue; }
    if (!state || state.error) { console.log(`${spec}: FAILED ${state?.error ?? 'timeout'}`); failed = true; continue; }
    await send('Page.bringToFront');
    await evaluate('new Promise((r) => { window.__tour.director.render(); setTimeout(r, 120); })');
    const png = await send('Page.captureScreenshot', { format: 'png' });
    const name = `${shot}_${String(u).replace('.', '')}${seed !== '0' ? `_s${seed}` : ''}.png`;
    writeFileSync(join(out, name), Buffer.from(png.result.data, 'base64'));
    console.log(`${name}  gpu ${state.gpuMs?.toFixed(2)} ms  total ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
  ws.close();
} finally {
  chrome.kill('SIGKILL');
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
