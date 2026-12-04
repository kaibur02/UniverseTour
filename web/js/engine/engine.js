/** Owns the GL context, program cache, render sizes and adaptive quality. */
import { createContext, Program, Target, FULLSCREEN_VS } from './gl.js';
import { makeNoise } from './bake.js';
import { Post } from './post.js';
import { Assets } from './assets.js';
import { halton } from './math.js';

export class Engine {
  constructor(canvas, options) {
    this.canvas = canvas;
    this.opt = options;
    this.gl = createContext(canvas);
    this.programs = new Map();
    this.frame = 0;
    this.scale = options.scale ?? 0.8;
    this.minScale = 0.45;
    this.maxScale = 1;
    this.quality = 1;
    this.prev = null;
    this.noise = makeNoise(this, 128);
    this.assets = new Assets(this);
    this.post = new Post(this);
    this.scene = null;
    this.gpuMs = 0;
    this.queries = [];
    this.lastAdapt = 0;
    this.frameBudget = 15;
    this.resize();
  }

  program(name, fs, vs = FULLSCREEN_VS) {
    let p = this.programs.get(name);
    if (!p) {
      p = new Program(this.gl, fs, vs, name);
      this.programs.set(name, p);
    }
    return p;
  }

  resize() {
    const { opt, canvas } = this;
    let w;
    let h;
    if (opt.res) [w, h] = opt.res;
    else {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = Math.round(window.innerWidth * dpr);
      h = Math.round(window.innerHeight * dpr);
      const k = Math.min(1, Math.sqrt((3840 * 2160) / (w * h)));
      w = Math.round(w * k);
      h = Math.round(h * k);
    }
    w = Math.max(64, w);
    h = Math.max(64, h);
    if (this.scene && this.w === w && this.h === h) return;
    this.w = canvas.width = w;
    this.h = canvas.height = h;
    this.scene?.dispose();
    this.scene = new Target(this.gl, w, h).withDepth();
    this.post.resize(w, h);
    this.prev = null;
  }

  /** Render one frame of `world` as seen by `cam` ({pos, rot, tanHalf}). */
  render(world, cam, shot, look, { cut = false } = {}) {
    const { gl } = this;
    const iw = Math.max(32, Math.round(this.w * this.scale));
    const ih = Math.max(32, Math.round(this.h * this.scale));
    const n = (this.frame % 16) + 1;
    const jitter = [halton(n, 2) - 0.5, halton(n, 3) - 0.5];
    const reset = cut || !this.prev;
    const query = this.beginQuery();
    const f = {
      iw,
      ih,
      jitter,
      reset,
      frame: this.frame,
      cam,
      prev: reset ? cam : this.prev,
      time: shot.time,
      u: shot.u,
      target: this.scene,
      uniforms: {
        uRes: [iw, ih],
        uJitter: jitter,
        uCamPos: cam.pos,
        uCamRot: cam.rot,
        uTanHalf: cam.tanHalf,
        uPix: (2 * cam.tanHalf) / ih,
        uTime: shot.time,
        uFrame: this.frame % 4096,
        uNoise: this.noise,
        uQuality: this.quality,
      },
      shot,
    };
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    world.render(f);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    this.post.run(this.scene, f, look, world);
    this.endQuery(query);
    this.prev = { pos: [...cam.pos], rot: [...cam.rot], tanHalf: cam.tanHalf };
    this.frame++;
  }

  beginQuery() {
    const { gl } = this;
    const t = gl.ext.timer;
    if (!t || this.queries.length > 4) return null;
    const q = gl.createQuery();
    gl.beginQuery(t.TIME_ELAPSED_EXT, q);
    return q;
  }

  endQuery(q) {
    const { gl } = this;
    const t = gl.ext.timer;
    if (q) {
      gl.endQuery(t.TIME_ELAPSED_EXT);
      this.queries.push(q);
    }
    while (this.queries.length) {
      const head = this.queries[0];
      if (!gl.getQueryParameter(head, gl.QUERY_RESULT_AVAILABLE)) break;
      if (!gl.getParameter(t.GPU_DISJOINT_EXT)) {
        const ms = gl.getQueryParameter(head, gl.QUERY_RESULT) / 1e6;
        this.gpuMs = this.gpuMs ? this.gpuMs * 0.9 + ms * 0.1 : ms;
      }
      gl.deleteQuery(head);
      this.queries.shift();
    }
  }

  /** Keep GPU cost inside the frame budget by trading internal resolution. */
  adapt(now, intervalMs, baking) {
    if (this.opt.scale || now - this.lastAdapt < 400) return;
    const budget = this.frameBudget;
    let load;
    if (this.gl.ext.timer && this.gpuMs) load = this.gpuMs / budget;
    else load = intervalMs > budget * 1.35 ? 1.2 : intervalMs < budget * 1.12 ? 0.82 : 0.95;
    let next = this.scale;
    /* climb whenever the next step is predicted to fit; a fixed low-water mark would leave one heavy moment's resolution in place for good */
    const up = this.scale + 0.04;
    if (load > 1.02) next = this.scale / Math.min(Math.sqrt(load), 1.2);
    /* while the next world is being prepared, only ever step down */
    else if (!baking && load * (up / this.scale) ** 2 < 0.97) next = up;
    next = Math.min(this.maxScale, Math.max(this.minScale, Math.round(next * 50) / 50));
    if (next !== this.scale) {
      this.scale = next;
      this.lastAdapt = now;
    }
    if (this.scale <= this.minScale && load > 1.15) this.quality = Math.max(0.5, this.quality - 0.1);
    else if (this.scale > 0.75 && load < 0.7) this.quality = Math.min(1, this.quality + 0.05);
  }
}
