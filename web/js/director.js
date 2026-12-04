/** Keeps the journey going: worlds are baked ahead, shots fade into each other. */
import { SHOTS } from './shots.js';
import { clamp, smooth, cameraBasis, add, scale, noise1 } from './engine/math.js';

export class Director {
  constructor(engine, { seed = 0, score = null } = {}) {
    this.e = engine;
    this.score = score;
    this.baseSeed = seed;
    this.cycle = 0;
    this.worlds = new Map();
    this.index = 0;
    this.u = 0;
    this.elapsed = 0;
    this.clock = 0;
    this.manual = false;
    this.paused = false;
    this.speed = 1;
    this.yaw = 0;
    this.pitch = 0;
    this.smoothYaw = 0;
    this.smoothPitch = 0;
    this.current = null;
    this.upcoming = null;
    this.cut = true;
    this.manualAge = 0;
    /* a requested shot whose files are still arriving */
    this.pending = null;
  }

  seedFor(index, cycle) {
    return this.baseSeed + cycle;
  }

  /** Get or create the world for a shot; its bake may still be pending. */
  load(index, cycle = this.cycle) {
    const shot = SHOTS[index];
    const seed = this.seedFor(index, cycle);
    const key = `${shot.world}:${seed}`;
    let w = this.worlds.get(key);
    if (!w) {
      const scene = shot.make(this.e, seed);
      w = { key, scene, gen: scene.bake(), done: false, used: 0, assets: ['sky.jpg', ...(shot.assets ?? [])] };
      this.e.assets.ready(w.assets);
      this.worlds.set(key, w);
    }
    w.used = performance.now();
    return w;
  }

  /** Advance a bake. `budget` is a step count; Infinity finishes it. */
  work(w, budget = 1) {
    if (!w.done && !w.started && !this.e.assets.ready(w.assets)) return false;
    w.started = true;
    while (!w.done && budget-- > 0) w.done = !!w.gen.next().done;
    return w.done;
  }

  trim() {
    const keep = 5;
    const live = [this.current?.key, this.upcoming?.key];
    const old = [...this.worlds.values()].filter((w) => !live.includes(w.key)).sort((a, b) => b.used - a.used);
    for (const w of old.slice(Math.max(keep - 2, 0))) {
      w.scene.dispose();
      this.worlds.delete(w.key);
    }
  }

  show(index, cycle = this.cycle, u = 0) {
    const world = this.load(index, cycle);
    if (!world.done && !world.started && !this.e.assets.ready(world.assets)) {
      this.pending = [index, cycle, u];
      return;
    }
    this.pending = null;
    this.cycle = cycle;
    this.index = index;
    this.current = world;
    this.work(this.current, Infinity);
    this.u = u;
    this.elapsed = u * SHOTS[index].duration;
    this.cut = true;
    /* each world opens at a resolution it can hold, not at whatever the last one fell to,
       and is given a moment to warm up before being judged */
    if (!this.e.opt.scale) {
      this.e.scale = Math.min(Math.max(this.e.scale, 0.8), SHOTS[index].startScale ?? 1);
      this.e.lastAdapt = performance.now() + 1200;
    }
    this.speed = 1;
    this.yaw = this.pitch = this.smoothYaw = this.smoothPitch = 0;
    this.manualAge = 0;
    const [ni, nc] = this.after(index, cycle);
    this.upcoming = this.load(ni, nc);
    this.trim();
    this.score?.enter(SHOTS[index], this.seedFor(index, cycle), u);
    this.onChange?.();
  }

  after(index, cycle) {
    return index + 1 < SHOTS.length ? [index + 1, cycle] : [0, cycle + 1];
  }

  get shot() {
    return SHOTS[this.index];
  }

  get baking() {
    return this.upcoming && !this.upcoming.done;
  }

  toggleManual(on = !this.manual) {
    this.manual = on;
    this.paused = false;
    this.speed = 1;
    this.manualAge = 0;
    if (!on) {
      this.yaw = this.pitch = 0;
      this.u = clamp(this.u, 0, 0.97);
      this.elapsed = this.u * this.shot.duration;
      document.exitPointerLock?.();
    }
    this.onChange?.();
  }

  update(dt) {
    if (this.pending) this.show(...this.pending);
    if (!this.current) return;
    const shot = this.shot;
    const step = this.paused ? 0 : dt;
    this.clock += step * (this.manual ? this.speed : 1);
    this.elapsed += step;
    this.u += (step * (this.manual ? this.speed : 1)) / shot.duration;
    this.manualAge += dt;
    if (this.manual) this.u = clamp(this.u, 0, 1);
    else if (this.u >= 1) {
      const [ni, nc] = this.after(this.index, this.cycle);
      this.show(ni, nc);
      return;
    }
    /* bake the next world quietly, once its shaders have finished compiling */
    if (this.baking && this.upcoming.scene.ready()) this.work(this.upcoming, 1);
    const k = 1 - Math.exp(-dt * 4);
    this.smoothYaw += (this.yaw - this.smoothYaw) * k;
    this.smoothPitch += (this.pitch - this.smoothPitch) * k;
    this.score?.progress(this.u, this.paused);
  }

  fade() {
    const s = this.shot;
    if (this.manual) return smooth(0, 0.7, this.manualAge) * 0.999 + 0.001;
    const t = this.u * s.duration;
    return smooth(-0.15, s.fadeIn, t) * (1 - smooth(s.duration - s.fadeOut, s.duration - 0.05, t));
  }

  /** Camera and finish for the present moment. */
  frame() {
    const { scene } = this.current;
    const v = scene.view(this.u, this.clock);
    /* barely perceptible float, so a held composition still breathes */
    const dist = Math.hypot(v.look[0] - v.pos[0], v.look[1] - v.pos[1], v.look[2] - v.pos[2]);
    const float = (v.float ?? 0.0016) * dist;
    const drift = [0, 1, 2].map((i) => (noise1(this.clock * 0.07, i + 3) - 0.5) * 2);
    const look = add(v.look, scale(drift, float));
    const rot = cameraBasis(v.pos, look, v.up ?? [0, 1, 0], v.roll ?? 0, this.smoothYaw, this.smoothPitch);
    const cam = { pos: v.pos, rot, tanHalf: Math.tan(((v.fov ?? 40) * Math.PI) / 360) };
    const aspect = this.e.w / this.e.h;
    if (aspect < 1.5) cam.tanHalf *= Math.min(1.5 / aspect, 2.1) ** 0.82;
    const fade = this.fade();
    let white = v.white ?? 0;
    const s = this.shot;
    if (!this.manual && s.flareOut) white += smooth(s.duration - s.fadeOut, s.duration, this.u * s.duration) ** 2 * 0.5;
    return {
      cam,
      state: { u: this.u, time: this.clock, view: v },
      look: {
        exposure: v.exposure ?? 1,
        bloom: v.bloom ?? 0.07,
        spread: v.spread,
        saturation: v.saturation ?? 1,
        contrast: v.contrast ?? 0.14,
        sharpen: v.sharpen,
        vignette: v.vignette ?? 0.3,
        fade,
        white,
      },
    };
  }

  render() {
    if (!this.current) return;
    const f = this.frame();
    this.e.render(this.current.scene, f.cam, f.state, f.look, { cut: this.cut });
    this.cut = false;
  }
}
