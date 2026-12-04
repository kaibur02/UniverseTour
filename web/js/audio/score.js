/**
 * A score composed while it plays. Nothing is sampled and nothing loops: drones,
 * pads, glass tones, an organ and air are synthesised, and a scheduler chooses
 * what happens next from the mood of the current discovery.
 */

/*
 * arc: [progress, intensity] points. chords are semitone sets above the root.
 * hush: progress windows of deliberate silence. swell: progress of reveals.
 */
const MOODS = {
  dawn: {
    root: 38, chords: [[0, 7, 14, 18], [0, 7, 16, 21], [-3, 7, 12, 16], [-7, 5, 12, 21]],
    scale: [0, 2, 4, 6, 7, 9, 11], drone: 0.8, pad: 0.8, bells: 0.25, organ: 0.7, air: 0.1, rumble: 0.15, bright: 0.5,
    arc: [[0, 0.35], [0.35, 0.6], [0.5, 1], [0.8, 0.75], [1, 0.4]], swell: [0.44],
  },
  ice: {
    root: 35, chords: [[0, 7, 14, 15], [-4, 7, 12, 19], [3, 10, 14, 19], [-2, 5, 14, 17]],
    scale: [0, 2, 3, 7, 9, 10], drone: 0.45, pad: 0.65, bells: 0.9, organ: 0.2, air: 0.25, rumble: 0.05, bright: 0.68,
    arc: [[0, 0.4], [0.5, 0.65], [0.9, 0.55], [1, 0.3]], swell: [0.6],
  },
  storm: {
    root: 36, chords: [[0, 7, 12, 13], [0, 5, 13, 15], [-4, 8, 12, 15], [-5, 7, 10, 17]],
    scale: [0, 1, 3, 5, 7, 8, 10], drone: 1, pad: 0.55, bells: 0.12, organ: 0.75, air: 0.55, rumble: 0.65, bright: 0.34,
    arc: [[0, 0.45], [0.3, 0.75], [0.55, 1], [0.85, 0.65], [1, 0.3]], swell: [0.52],
  },
  frozen: {
    root: 40, chords: [[0, 7, 19, 26], [-5, 7, 14, 23], [2, 9, 16, 24]],
    scale: [0, 2, 4, 7, 9, 11], drone: 0.18, pad: 0.42, bells: 0.55, organ: 0, air: 0.18, rumble: 0, bright: 0.72,
    arc: [[0, 0.3], [0.6, 0.55], [1, 0.2]], swell: [], hush: [[0.32, 0.46]],
  },
  sunrise: {
    root: 41, chords: [[0, 7, 16, 19], [2, 9, 18, 21], [-3, 9, 12, 19], [0, 11, 16, 23], [-7, 5, 16, 21]],
    scale: [0, 2, 4, 6, 7, 9, 11], drone: 0.65, pad: 1, bells: 0.35, organ: 1, air: 0.1, rumble: 0.1, bright: 0.62,
    arc: [[0, 0.08], [0.15, 0.3], [0.3, 0.85], [0.65, 1], [1, 0.45]], swell: [0.2, 0.55], hush: [[0, 0.05]],
  },
  suns: {
    root: 33, chords: [[0, 7, 15, 19], [-4, 8, 15, 20], [3, 10, 15, 22], [-2, 7, 14, 19]],
    scale: [0, 3, 5, 7, 10], drone: 0.7, pad: 0.75, bells: 0.4, organ: 0.35, air: 0.8, rumble: 0.1, bright: 0.45,
    arc: [[0, 0.35], [0.45, 0.8], [0.8, 0.7], [1, 0.3]], swell: [0.36],
  },
  furnace: {
    root: 34, chords: [[0, 1, 7, 13], [0, 6, 12, 13], [-1, 6, 11, 18], [0, 7, 8, 15]],
    scale: [0, 1, 4, 5, 7, 8], drone: 1, pad: 0.5, bells: 0.08, organ: 0.65, air: 0.35, rumble: 1, bright: 0.4,
    arc: [[0, 0.85], [0.35, 1], [0.7, 0.7], [1, 0.35]], swell: [0.06, 0.6],
  },
  nursery: {
    root: 39, chords: [[0, 7, 16, 23], [5, 12, 16, 21], [-3, 7, 16, 19], [2, 9, 18, 24], [-5, 7, 12, 23]],
    scale: [0, 2, 4, 6, 7, 9, 11], drone: 0.5, pad: 1, bells: 0.8, organ: 0.4, air: 0.5, rumble: 0.08, bright: 0.66,
    arc: [[0, 0.35], [0.4, 0.7], [0.72, 1], [1, 0.4]], swell: [0.68],
  },
  maw: {
    root: 37, chords: [[0, 7, 12, 15], [-4, 8, 12, 15], [-2, 5, 10, 17], [0, 6, 12, 18], [-5, 7, 10, 15]],
    scale: [0, 2, 3, 7, 8], drone: 1, pad: 0.65, bells: 0, organ: 1, air: 0.2, rumble: 0.85, bright: 0.45, pulse: 1,
    arc: [[0, 0.12], [0.3, 0.4], [0.62, 0.75], [0.86, 1], [0.93, 1], [1, 0.1]], swell: [0.55, 0.8], hush: [[0.945, 1]],
  },
  insignificance: {
    root: 38, chords: [[0, 7, 14, 16], [-3, 7, 12, 16], [-7, 5, 9, 16], [0, 9, 14, 21], [-5, 4, 12, 19]],
    scale: [0, 2, 4, 7, 9, 11], drone: 0.8, pad: 1, bells: 0.5, organ: 0.9, air: 0.15, rumble: 0.2, bright: 0.55, pulse: 0.45,
    arc: [[0, 0.2], [0.35, 0.5], [0.66, 1], [0.86, 0.75], [1, 0.25]], swell: [0.62],
  },
  between: {
    root: 31, chords: [[0, 19, 26], [-2, 17, 24]],
    scale: [0, 7, 14], drone: 0.22, pad: 0.22, bells: 0.14, organ: 0, air: 0.07, rumble: 0, bright: 0.4,
    arc: [[0, 0.2], [0.5, 0.45], [1, 0.12]], swell: [], hush: [[0, 0.16], [0.62, 0.76]],
  },
  pale: {
    root: 43, chords: [[0, 7, 16, 23], [-3, 7, 12, 16], [-7, 5, 12, 21], [0, 9, 14, 19]],
    scale: [0, 2, 4, 7, 9], drone: 0.55, pad: 0.85, bells: 0.4, organ: 0.45, air: 0.1, rumble: 0, bright: 0.56,
    arc: [[0, 0.1], [0.4, 0.55], [0.7, 0.85], [1, 0.35]], swell: [0.48],
  },
};

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const lerpArc = (arc, u) => {
  if (u <= arc[0][0]) return arc[0][1];
  for (let i = 1; i < arc.length; i++) {
    const [b, vb] = arc[i];
    const [a, va] = arc[i - 1];
    if (u <= b) return va + ((vb - va) * (u - a)) / Math.max(b - a, 1e-6);
  }
  return arc[arc.length - 1][1];
};

export class Score {
  /** Pass an OfflineAudioContext to compose into a file; the caller then drives tick(). */
  constructor(offline = null) {
    this.ctx = null;
    this.mood = MOODS.dawn;
    this.u = 0;
    this.paused = false;
    this.nextChord = 0;
    this.nextBell = 0;
    this.nextPulse = 0;
    this.chord = 0;
    this.swells = new Set();
    this.pattern = [0, 1, 2, 1];
    this.step = 0;
    this.offline = !!offline;
    if (offline) {
      this.ctx = offline;
      this.build();
    } else this.start();
  }

  /** Safe to call repeatedly; browsers may hold audio until the first gesture. */
  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx({ latencyHint: 'playback' });
    this.build();
    this.timer = setInterval(() => this.tick(), 120);
    this.ctx.resume();
  }

  visibility(visible) {
    if (!this.ctx) return;
    if (visible) this.ctx.resume();
    else this.ctx.suspend();
  }

  noiseBuffer(seconds, colour) {
    const { ctx } = this;
    const n = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buffer.getChannelData(c);
      let last = 0;
      for (let i = 0; i < n; i++) {
        const white = Math.random() * 2 - 1;
        if (colour === 'brown') {
          last = (last + white * 0.02) / 1.02;
          d[i] = last * 3.2;
        } else d[i] = white;
      }
      /* cross-fade the ends so the long bed has no seam */
      const k = Math.floor(ctx.sampleRate * 0.5);
      for (let i = 0; i < k; i++) {
        const t = i / k;
        d[i] = d[i] * t + d[n - k + i] * (1 - t);
      }
    }
    return buffer;
  }

  impulse(seconds) {
    const { ctx } = this;
    const n = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buffer.getChannelData(c);
      let low = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        const white = Math.random() * 2 - 1;
        low += (white - low) * (0.55 - 0.47 * t);
        d[i] = low * (1 - t) ** 3.2 * Math.min(i / (ctx.sampleRate * 0.06), 1);
      }
    }
    return buffer;
  }

  gain(value, to) {
    const g = this.ctx.createGain();
    g.gain.value = value;
    if (to) g.connect(to);
    return g;
  }

  filter(type, freq, q, to) {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    if (to) f.connect(to);
    return f;
  }

  osc(type, freq, to, detune = 0) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    o.connect(to);
    o.start();
    return o;
  }

  pan(value, to) {
    const p = this.ctx.createStereoPanner();
    p.pan.value = value;
    p.connect(to);
    return p;
  }

  build() {
    const { ctx } = this;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.ratio.value = 3;
    comp.attack.value = 0.08;
    comp.release.value = 0.9;
    comp.connect(ctx.destination);
    this.master = this.gain(0, comp);
    this.master.gain.setTargetAtTime(0.75, ctx.currentTime, 1.4);

    const verb = ctx.createConvolver();
    verb.buffer = this.impulse(8.5);
    verb.connect(this.gain(0.9, this.master));
    this.verb = this.gain(1, verb);
    this.dry = this.gain(0.7, this.master);
    this.bus = this.gain(1);
    this.bus.connect(this.dry);
    this.bus.connect(this.gain(0.65, this.verb));

    /* drone: detuned saws far underground, plus a pure sub */
    this.droneGain = this.gain(0, this.bus);
    this.droneFilter = this.filter('lowpass', 160, 0.8, this.droneGain);
    this.drones = [
      [0, -7, -0.45, 'sawtooth', 0.075],
      [0, 6, 0.45, 'sawtooth', 0.075],
      [7, 3, 0.12, 'sawtooth', 0.04],
      [12, -4, -0.12, 'triangle', 0.075],
      [-12, 0, 0, 'sine', 0.2],
    ].map(([interval, detune, pan, type, level]) => {
      const out = type === 'sine' ? this.droneGain : this.droneFilter;
      const g = this.gain(level, this.pan(pan, out));
      return { interval, osc: this.osc(type, hz(MOODS.dawn.root + interval), g, detune), gain: g, level };
    });

    /* pad: slow voices that glide from chord to chord */
    this.padGain = this.gain(0, this.bus);
    this.padFilter = this.filter('lowpass', 900, 0.4, this.padGain);
    this.pads = [0, 1, 2, 3].map((i) => {
      const g = this.gain(0, this.pan((i - 1.5) * 0.45, this.padFilter));
      const a = this.osc('triangle', 200, g, -5 - i);
      const b = this.osc('sawtooth', 200, this.gain(0.14, g), 6 + i);
      const c = this.osc('sine', 400, this.gain(0.22, g), 2);
      const lfo = this.ctx.createOscillator();
      lfo.frequency.value = 0.031 + i * 0.017;
      const depth = this.gain(0.022, g.gain);
      lfo.connect(depth);
      lfo.start();
      return { a, b, c, g };
    });

    /* organ: additive pipes for the great reveals */
    this.organGain = this.gain(0, this.bus);
    this.organGain.connect(this.gain(0.5, this.verb));
    const partials = new Float32Array([0, 1, 0.62, 0.24, 0.42, 0.05, 0.14, 0, 0.2, 0, 0.04, 0, 0.07, 0, 0, 0, 0.05]);
    this.pipe = ctx.createPeriodicWave(new Float32Array(partials.length), partials);
    this.organ = [0, 1, 2, 3, 4].map((i) => {
      const g = this.gain(i === 4 ? 0.075 : 0.036, this.pan(i === 4 ? 0 : (i - 1.5) * 0.3, this.organGain));
      const o = ctx.createOscillator();
      o.setPeriodicWave(this.pipe);
      o.detune.value = (i - 2) * 2.5;
      o.connect(g);
      o.start();
      return o;
    });

    /* air and rumble: shaped noise */
    const bed = (buffer, type, freq, q) => {
      const out = this.gain(0, this.bus);
      const f = this.filter(type, freq, q, out);
      const s = ctx.createBufferSource();
      s.buffer = buffer;
      s.loop = true;
      s.playbackRate.value = 0.93 + Math.random() * 0.14;
      s.connect(f);
      s.start();
      return { out, f };
    };
    this.air = bed(this.noiseBuffer(37, 'white'), 'bandpass', 620, 3.5);
    this.rumble = bed(this.noiseBuffer(43, 'brown'), 'lowpass', 90, 0.9);
    this.retune(0.1);
  }

  enter(shot, seed, u) {
    this.mood = MOODS[shot.id] ?? MOODS.dawn;
    this.transpose = [0, -2, 3, -4, 2][seed % 5];
    this.u = u;
    this.chord = 0;
    this.swells.clear();
    for (const s of this.mood.swell ?? []) if (u > s + 0.02) this.swells.add(s);
    if (!this.ctx) return;
    this.retune(2.4);
    this.nextChord = this.ctx.currentTime + 11 + Math.random() * 6;
  }

  progress(u, paused) {
    if (u < this.u - 0.2) this.swells.clear();
    this.u = u;
    this.paused = paused;
  }

  retune(glide) {
    const t = this.ctx.currentTime;
    const m = this.mood;
    const root = m.root + (this.transpose ?? 0);
    const chord = m.chords[this.chord % m.chords.length];
    const bass = Math.min(chord[0], 0);
    for (const d of this.drones) d.osc.frequency.setTargetAtTime(hz(root + d.interval), t, glide);
    this.pads.forEach((p, i) => {
      const note = root + 12 + chord[i % chord.length] + (i >= chord.length ? 12 : 0);
      const delay = t + i * 0.7 * Math.random();
      p.a.frequency.setTargetAtTime(hz(note), delay, glide * (0.5 + Math.random() * 0.6));
      p.b.frequency.setTargetAtTime(hz(note), delay, glide * (0.5 + Math.random() * 0.6));
      p.c.frequency.setTargetAtTime(hz(note + 12), delay, glide);
      p.g.gain.setTargetAtTime(i < chord.length ? 0.07 - i * 0.008 : 0, delay, 2.2);
    });
    this.organ.forEach((o, i) => {
      const note = i === 4 ? root + bass : root + 12 + chord[i % chord.length];
      o.frequency.setTargetAtTime(hz(note), t, 0.35);
    });
  }

  glass(when, note, level) {
    const { ctx } = this;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, when);
    out.gain.linearRampToValueAtTime(level, when + 0.02 + Math.random() * 0.5);
    out.gain.setTargetAtTime(0, when + 0.6, 1.1 + Math.random());
    const p = this.pan(Math.random() * 1.6 - 0.8, this.verb);
    out.connect(p);
    out.connect(this.gain(0.12, this.dry));
    const car = ctx.createOscillator();
    car.frequency.value = hz(note);
    const mod = ctx.createOscillator();
    mod.frequency.value = hz(note) * (Math.random() < 0.5 ? 2.001 : 3.503);
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(hz(note) * 0.55, when);
    depth.gain.setTargetAtTime(0, when, 0.8);
    mod.connect(depth);
    depth.connect(car.frequency);
    car.connect(out);
    car.start(when);
    mod.start(when);
    car.stop(when + 9);
    mod.stop(when + 9);
  }

  pipeNote(when, note, level, length) {
    const { ctx } = this;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(level, when + 0.07);
    g.gain.setTargetAtTime(0, when + length * 0.55, length * 0.4);
    g.connect(this.bus);
    g.connect(this.gain(0.35, this.verb));
    const o = ctx.createOscillator();
    o.setPeriodicWave(this.pipe);
    o.frequency.value = hz(note);
    o.connect(g);
    o.start(when);
    o.stop(when + length * 3);
  }

  /** A reveal: the organ opens and a deep note falls beneath it. */
  swell() {
    const { ctx } = this;
    const t = ctx.currentTime;
    const root = this.mood.root + (this.transpose ?? 0);
    const sub = ctx.createGain();
    sub.gain.setValueAtTime(0, t);
    sub.gain.linearRampToValueAtTime(0.28, t + 2.6);
    sub.gain.setTargetAtTime(0, t + 4, 2.4);
    sub.connect(this.bus);
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(hz(root) * 1.5, t);
    o.frequency.exponentialRampToValueAtTime(hz(root - 12), t + 5);
    o.connect(sub);
    o.start(t);
    o.stop(t + 16);
    this.surge = t;
    const chord = this.mood.chords[this.chord % this.mood.chords.length];
    chord.forEach((n, i) => this.glass(t + 2 + i * (0.35 + Math.random() * 0.4), root + 36 + n, 0.022));
  }

  tick() {
    const { ctx } = this;
    if (!ctx || (!this.offline && ctx.state !== 'running')) return;
    const t = ctx.currentTime;
    const m = this.mood;
    const u = this.u;
    const hush = (m.hush ?? []).some(([a, b]) => u >= a && u < b) ? 0 : 1;
    const energy = lerpArc(m.arc, u) * hush;
    const surge = this.surge ? Math.max(0, Math.min((t - this.surge) / 4, 1) - Math.max(0, t - this.surge - 9) / 8) : 0;
    const set = (param, value, k = 2.2) => param.setTargetAtTime(value, t, hush ? k : 1.1);

    set(this.master.gain, this.paused ? 0.22 : 0.75, 0.8);
    set(this.droneGain.gain, m.drone * (0.18 + 0.62 * energy) * hush);
    set(this.droneFilter.frequency, 70 + 420 * m.bright * (0.25 + energy) + 260 * surge + Math.sin(t * 0.053) * 30);
    set(this.padGain.gain, m.pad * (0.15 + 0.85 * energy) * hush * 0.85, 3);
    set(this.padFilter.frequency, 240 + 2600 * m.bright * m.bright * (0.2 + energy) + 900 * surge, 3);
    set(this.organGain.gain, m.organ * (Math.max(energy - 0.52, 0) ** 1.4 * 1.5 + surge * 0.55) * hush, 2.6);
    set(this.air.out.gain, m.air * 0.045 * (0.4 + energy) * hush);
    set(this.air.f.frequency, 380 + 700 * (0.5 + 0.5 * Math.sin(t * 0.037) * Math.sin(t * 0.0113 + 1.7)), 4);
    set(this.rumble.out.gain, m.rumble * (0.05 + 0.4 * energy * energy) * hush);
    set(this.rumble.f.frequency, 45 + 130 * energy + 90 * surge);

    for (const s of m.swell ?? []) {
      if (u >= s && !this.swells.has(s)) {
        this.swells.add(s);
        if (u < s + 0.04) this.swell();
      }
    }
    if (t > this.nextChord) {
      const jump = Math.random() < 0.72 ? 1 : 2;
      this.chord = (this.chord + jump) % m.chords.length;
      this.retune(2.8);
      this.nextChord = t + 12 + Math.random() * 11;
    }
    if (t > this.nextBell) {
      const quiet = !hush && m !== MOODS.between;
      if (!quiet && m.bells > 0 && Math.random() < 0.35 + m.bells * 0.55) {
        const root = m.root + (this.transpose ?? 0);
        const note = root + 36 + m.scale[Math.floor(Math.random() * m.scale.length)] + (Math.random() < 0.3 ? 12 : 0);
        this.glass(t + 0.1, note, 0.012 + 0.028 * m.bells * (0.4 + energy));
        if (Math.random() < 0.3) this.glass(t + 0.4 + Math.random(), note + 7, 0.012);
      }
      this.nextBell = t + 1.6 + (Math.random() * 7) / (0.35 + m.bells);
    }
    /* a slow organ figure that tightens with tension and keeps mutating */
    if (m.pulse && hush && !this.paused && t > this.nextPulse - 0.2) {
      const root = m.root + (this.transpose ?? 0);
      const chord = m.chords[this.chord % m.chords.length];
      const when = Math.max(this.nextPulse, t + 0.05);
      const note = root + 24 + chord[this.pattern[this.step % this.pattern.length] % chord.length];
      const level = 0.034 * m.pulse * Math.max(energy - 0.18, 0);
      if (level > 0.001) this.pipeNote(when, note, level, 0.7);
      this.step++;
      if (this.step % this.pattern.length === 0) {
        const i = Math.floor(Math.random() * this.pattern.length);
        this.pattern[i] = Math.floor(Math.random() * 4);
        if (Math.random() < 0.15 && this.pattern.length < 7) this.pattern.push(Math.floor(Math.random() * 4));
        else if (Math.random() < 0.12 && this.pattern.length > 3) this.pattern.pop();
      }
      this.nextPulse = when + 0.95 - 0.52 * energy + (Math.random() - 0.5) * 0.015;
    }
  }
}
