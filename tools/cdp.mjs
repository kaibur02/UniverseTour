/** Minimal headless Chrome driver over the DevTools protocol, GPU enabled. */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch({ width = 1920, height = 1080, headless = true, extra = [] } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'tour-chrome-'));
  const chrome = spawn('google-chrome-stable', [
    ...(headless ? ['--headless=new', '--use-gl=angle', '--use-angle=gl-egl'] : []),
    '--ignore-gpu-blocklist', '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--window-size=${width},${height}`,
    '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', ...(headless ? ['--mute-audio'] : []),
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    ...extra, 'about:blank',
  ], { stdio: 'ignore' });
  const close = async () => {
    chrome.kill('SIGKILL');
    await sleep(300);
    rmSync(profile, { recursive: true, force: true });
  };
  try {
    let url;
    const file = join(profile, 'DevToolsActivePort');
    for (let i = 0; i < 200 && !url; i++) {
      await sleep(100);
      if (!existsSync(file)) continue;
      const [port] = readFileSync(file, 'utf8').split('\n');
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      url = list.find((t) => t.type === 'page')?.webSocketDebuggerUrl;
    }
    if (!url) throw new Error('Chrome did not start');
    const ws = new WebSocket(url);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let id = 0;
    const waiting = new Map();
    const log = [];
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); }
      if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(d.params.type))
        log.push(d.params.args.map((a) => a.value ?? a.description).join(' '));
      if (d.method === 'Runtime.exceptionThrown') log.push(d.params.exceptionDetails.exception?.description);
    };
    const send = (method, params = {}) => new Promise((r) => { const n = ++id; waiting.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
    const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
    await send('Runtime.enable');
    await send('Page.enable');
    if (headless) await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    if (headless) await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    const shot = async (path) => {
      const png = await send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(path, Buffer.from(png.result.data, 'base64'));
    };
    const key = async (k) => {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, text: k });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k });
    };
    /* headless tabs can report hidden, which would stop animation frames */
    const front = async () => {
      await send('Page.bringToFront');
      await send('Page.setWebLifecycleState', { state: 'active' });
    };
    return { send, evaluate, shot, key, front, log, close };
  } catch (error) {
    await close();
    throw error;
  }
}
