#!/usr/bin/env node
/**
 * Record the tour to a video file, rendering offline at full quality.
 *
 *   node tools/record.mjs --out tour.mp4                      the whole tour, 4K 60
 *   node tools/record.mjs --size 1920x1080 --shot maw --only  one shot
 *
 * Options: --size WxH  --fps 60  --samples 3  --seconds N  --shot id  --only
 *          --seed N  --crf 18  --preset fast  --silent
 * Needs Chrome and ffmpeg (with libx265).
 * The server it starts listens on 127.0.0.1 only and ends with the recording.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync, createReadStream, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? fallback : args.splice(i, 2)[1];
};
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  if (i >= 0) args.splice(i, 1);
  return i >= 0;
};
const out = resolve(opt('out', 'tour.mp4'));
const [W, H] = opt('size', '3840x2160').split('x').map(Number);
const fps = Number(opt('fps', 60));
const samples = Number(opt('samples', 3));
const seconds = Number(opt('seconds', 0));
const shot = opt('shot', 'dawn');
const seed = Number(opt('seed', 0));
const crf = Number(opt('crf', 18));
const preset = opt('preset', 'fast');
const only = flag('only');
const silent = flag('silent');
const web = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'web');
/* beside the output: a whole tour is too large for a memory-backed temp folder */
const work = mkdtempSync(join(dirname(out), '.record-'));
const picture = join(work, 'picture.mp4');
const sound = join(work, 'sound.wav');

/* Software HEVC, ten bits so the long dim gradients do not band. The GPU encoder
   is left alone on purpose: sharing the card with the renderer it returned
   broken pictures on the test machine. */
const colour = 'scale=in_range=full:in_color_matrix=bt601:out_range=limited:out_color_matrix=bt709';
const tags = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-tag:v', 'hvc1'];
const encoder = ['-vf', `${colour},format=yuv420p10le`, '-c:v', 'libx265', '-preset', preset, '-crf', String(crf), '-x265-params', 'aq-mode=3:log-level=error'];
const ffmpeg = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', ...encoder, '-g', String(fps * 2), ...tags, picture], { stdio: ['pipe', 'inherit', 'inherit'] });
const encoded = new Promise((r) => ffmpeg.on('close', r));
ffmpeg.stdin.on('error', () => {});
let frames = 0;

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.bin': 'application/octet-stream', '.svg': 'image/svg+xml' };
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const file = resolve(web, `.${decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)}`);
  if (req.method !== 'GET' || !file.startsWith(web + sep) || !existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

const profile = mkdtempSync(join(tmpdir(), 'tour-chrome-'));
const chrome = spawn('google-chrome-stable', [
  '--headless=new', '--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=1280,720',
  '--hide-scrollbars', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows', '--no-first-run', '--mute-audio', '--disable-hang-monitor', 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ok = false;
try {
  const portFile = join(profile, 'DevToolsActivePort');
  let target;
  for (let i = 0; i < 200 && !target; i++) {
    await sleep(100);
    if (!existsSync(portFile)) continue;
    const [port] = readFileSync(portFile, 'utf8').split('\n');
    if (port) target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page');
  }
  if (!target) throw new Error('Chrome did not start');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0;
  const waiting = new Map();
  let broken = null;
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); }
    if (d.method === 'Runtime.exceptionThrown') broken = d.params.exceptionDetails.exception?.description;
  };
  ws.onclose = () => (broken ??= 'Chrome closed the connection');
  const send = (method, params = {}) => new Promise((r) => { const n = ++id; waiting.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  await send('Runtime.enable');
  await send('Page.enable');
  const query = new URLSearchParams({ record: '', res: `${W}x${H}`, fps, sub: samples, shot, seed, ...(seconds ? { seconds } : {}), ...(only ? { only: '' } : {}), ...(silent ? { silent: '' } : {}) });
  await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/?${query}` });

  const page = async (expression) => {
    let timer;
    const stalled = new Promise((_, j) => (timer = setTimeout(() => j(new Error(`the browser stopped answering (after ${frames} frames)`)), 600000)));
    const answer = await Promise.race([send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }), stalled]);
    clearTimeout(timer);
    const thrown = answer.result?.exceptionDetails;
    if (thrown) throw new Error(thrown.exception?.description ?? thrown.text);
    return answer.result?.result?.value;
  };
  const started = Date.now();
  while (!(await page('typeof window.__take === "function"'))) {
    const error = await page('window.__error');
    if (broken || error) throw new Error(broken || error);
    if (Date.now() - started > 60000) throw new Error('the page did not start recording');
    await sleep(200);
  }
  const voice = [];
  let told = 0;
  for (;;) {
    const piece = await page('window.__take()');
    if (broken) throw new Error(broken);
    if (!piece) break;
    if (piece.sound) {
      voice.push(Buffer.from(piece.sound, 'base64'));
      continue;
    }
    frames++;
    if (!ffmpeg.stdin.write(Buffer.from(piece.frame, 'base64'))) await new Promise((r) => ffmpeg.stdin.once('drain', r));
    if (Date.now() - told > 30000) {
      told = Date.now();
      const rate = frames / ((Date.now() - started) / 1000);
      console.log(`frame ${piece.n}/${piece.total} (${piece.shot}) ${rate.toFixed(1)} fps, about ${Math.round((piece.total - piece.n) / rate / 60)} min left`);
    }
  }
  if (voice.length) writeFileSync(sound, Buffer.concat(voice));
  ffmpeg.stdin.end();
  if ((await encoded) !== 0) throw new Error('ffmpeg failed while encoding the picture');
  const length = frames / fps;
  /* the score is written to sit quietly under a room; a file gets one fixed lift
     so that its loudest moment lands just below full scale */
  let gain = 0;
  if (!silent && existsSync(sound)) {
    const told = spawnSync('ffmpeg', ['-v', 'info', '-i', sound, '-af', 'volumedetect', '-f', 'null', '-']).stderr.toString();
    const peak = Number(told.match(/max_volume: (-?[\d.]+) dB/)?.[1]);
    if (Number.isFinite(peak)) gain = Math.min(Math.max(-3 - peak, -12), 20);
  }
  const mux = silent || !existsSync(sound)
    ? ['-y', '-v', 'error', '-i', picture, '-c', 'copy', '-movflags', '+faststart', out]
    : ['-y', '-v', 'error', '-i', picture, '-i', sound, '-c:v', 'copy', '-tag:v', 'hvc1', '-c:a', 'aac', '-b:a', '256k', '-af', `volume=${gain.toFixed(1)}dB,afade=t=out:st=${Math.max(length - 3, 0)}:d=3`, '-shortest', '-movflags', '+faststart', out];
  if (spawnSync('ffmpeg', mux, { stdio: 'inherit' }).status !== 0) throw new Error('ffmpeg failed while adding the sound');
  console.log(`${out}: ${frames} frames, ${length.toFixed(1)} s, ${(statSync(out).size / 1e6).toFixed(0)} MB, HEVC, took ${((Date.now() - started) / 60000).toFixed(1)} min`);
  ok = true;
} catch (error) {
  console.error('recording failed:', error.message ?? error);
} finally {
  if (!ok) ffmpeg.kill('SIGKILL');
  chrome.kill('SIGKILL');
  server.close();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
  rmSync(work, { recursive: true, force: true });
  process.exit(ok ? 0 : 1);
}
