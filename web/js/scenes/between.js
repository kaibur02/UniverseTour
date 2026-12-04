/**
 * Between: islands of light in intergalactic night. Every galaxy here is a real
 * one: individual galaxies cut from Webb's first deep field (ESA/Webb) and a few
 * famous ones from Hubble, scattered in clusters through depth so they slide
 * against each other as the camera drifts.
 */
import { HEAD, NOISE, VIEW, SKY } from '../engine/glsl.js';
import { Program, drawFullscreen } from '../engine/gl.js';
import { Scene } from './base.js';
import { add, normalize, mix, glide, rng } from '../engine/math.js';

/* behind everything lies Webb's deep field itself, its foreground stars taken out:
   thousands of true galaxies too far off ever to shift against one another */
const MAIN = `${HEAD}${NOISE}${VIEW}${SKY}
uniform sampler2D uDeep;
void main() {
  vec3 d = viewRay();
  vec3 col = skyColor(d);
  if (d.z < -0.2) {
    /* turned a little, so its quilting runs along no edge of the frame */
    vec2 uv = mat2(0.92, 0.39, -0.39, 0.92) * (d.xy / -d.z) / 3.1 + 0.5;
    float lod = max(log2(uPix / 3.1 * 4096.0 / max(-d.z, 0.2)), 0.0);
    vec3 far = max(textureLod(uDeep, uv, lod).rgb - 0.0105, 0.0);
    /* faint ones stay faint, the brighter keep their colour */
    col += far * (0.35 + 0.65 * smoothstep(0.0, 0.12, dot(far, vec3(0.3, 0.55, 0.15)))) * 0.62 * smoothstep(-0.2, -0.55, d.z);
  }
  fragColor = vec4(col, FAR);
}`;

const VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 iAt;
layout(location = 1) in vec4 iLook;
uniform vec3 uCamPos;
uniform mat3 uCamRot;
uniform float uTanHalf;
uniform vec2 uRes;
uniform vec4 uFrame;
out vec2 vUV;
out vec3 vTint;
flat out float vGain;
void main() {
  vec2 c = vec2((gl_VertexID & 1) * 2 - 1, (gl_VertexID >> 1) * 2 - 1);
  vec3 rel = iAt.xyz - uCamPos;
  vec3 v = transpose(uCamRot) * rel;
  float w = -v.z;
  float pix = 2.0 * uTanHalf / uRes.y;
  float px = iAt.w / max(w * pix, 1e-6);
  /* never narrower than a pixel and a half: the rest of the light becomes faintness */
  float grow = max(1.0, 1.6 / max(px, 0.05));
  float a = iLook.x;
  vec2 q = vec2(c.x * cos(a) - c.y * sin(a), c.x * sin(a) + c.y * cos(a)) * iAt.w * grow;
  q.y *= iLook.w;
  vec2 xy = (v.xy + q) ;
  vec2 clip = vec2(xy.x * uRes.y / uRes.x, xy.y) / uTanHalf;
  gl_Position = w > 0.01 ? vec4(clip, 0.0, w) : vec4(2.0, 2.0, 2.0, 1.0);
  vec2 cell = iLook.y < 0.0 ? vec2(0.0) : vec2(mod(iLook.y, 16.0), floor(iLook.y / 16.0));
  vec2 local = vec2(c.x, -c.y) * 0.5 + 0.5;
  vUV = iLook.y < 0.0 ? local : (cell + local) / 16.0;
  float h = fract(iLook.z * 7.31);
  /* old systems gold, young ones blue, most somewhere near white */
  vec3 hue = h < 0.34 ? vec3(1.12, 0.92, 0.56) : h < 0.62 ? vec3(0.66, 0.84, 1.2) : vec3(1.0, 0.95, 0.9);
  vTint = mix(vec3(1.0), hue, (iLook.y < 0.0 ? 0.12 : 0.35 + 0.65 * fract(iLook.z * 3.7)));
  vGain = iLook.z * uFrame.x / (grow * grow);
}`;

const FS = `${HEAD}
uniform sampler2D uTex;
in vec2 vUV;
in vec3 vTint;
flat in float vGain;
void main() {
  vec3 c = texture(uTex, vUV).rgb;
  /* the eye sees faint things nearly without colour */
  c = mix(vec3(dot(c, vec3(0.3, 0.55, 0.15))), c, 0.72);
  fragColor = vec4(c * vTint * vGain, 0.0);
}`;

/* [position, radius, spin, squash, picture, gain]: one great spiral close enough
   to read, and the other famous shapes far off among the rest */
const HEROES = (m) => [
  [[5.9 * m, -1.5, -16.5], 3.5, -0.42 * m, 0.7, 1, 1.05],
  [[-13 * m, 5.6, -37], 3.0, 0.9, 0.8, 3, 0.95],
  [[30 * m, 11, -66], 2.8, 2.3, 0.55, 2, 0.85],
];
/* atlas cells that hold a single clean galaxy, and those that caught a foreground star
   or a camera streak and are better left out */
const FINE = [3, 4, 9, 14, 15, 16, 17, 21, 22, 24, 25, 31, 32, 34, 39, 41, 42, 45, 46, 47, 48, 49, 50, 51, 52, 54, 55, 57, 59, 61, 62, 63, 66, 73, 74, 76, 78, 79, 81, 84, 86, 87, 88, 89, 91, 93, 94, 95, 96, 97, 99, 100, 101, 105, 107, 109, 110, 111];
const MARRED = new Set([1, 8, 12, 19, 20, 23, 26, 28, 36, 38, 43, 53, 56, 58, 68, 70, 71, 75, 77, 92, 98, 102, 103, 104, 106, 108]);
const PICTURES = ['sombrero.jpg', 'ngc1300.jpg', 'cartwheel.jpg', 'm51.jpg'];
/* (the first is held in reserve: seen small it reads as a drawn circle) */

function spriteProgram(engine) {
  let p = engine.programs.get('betweensprites');
  if (!p) {
    p = new Program(engine.gl, FS, VS, 'betweensprites');
    engine.programs.set('betweensprites', p);
  }
  return p;
}

/**
 * Faint, far galaxies on a shell around a scene: the real deep field as a
 * backdrop, so that even the darkest sky is full of other places.
 */
export class Backdrop {
  constructor(engine, random, { count = 420, radius = 40, size = [0.05, 0.42], gain = 0.5 } = {}) {
    const { gl } = engine;
    this.e = engine;
    this.program = spriteProgram(engine);
    this.count = count;
    const data = new Float32Array(count * 8);
    for (let i = 0; i < count; i++) {
      const z = random() * 2 - 1;
      const a = random() * Math.PI * 2;
      const q = Math.sqrt(1 - z * z);
      const r = radius * (0.7 + random() * 0.8);
      const s = size[0] + random() ** 4 * (size[1] - size[0]);
      data.set([r * q * Math.cos(a), r * z, r * q * Math.sin(a), s, random() * 6.28, (random() * 255) | 0, gain * (0.35 + random() ** 2), 1], i * 8);
    }
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    for (const [loc, off] of [[0, 0], [1, 16]]) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 32, off);
      gl.vertexAttribDivisor(loc, 1);
    }
    gl.bindVertexArray(null);
  }

  draw(f, atlas, gain = 1) {
    if (gain <= 0) return;
    const { gl } = this.e;
    f.target.bind(f.iw, f.ih);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    gl.bindVertexArray(this.vao);
    this.program.use({ ...f.uniforms, uTex: atlas, uFrame: [gain, 0, 0, 0] });
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }

  dispose() {
    this.e.gl.deleteBuffer(this.buffer);
    this.e.gl.deleteVertexArray(this.vao);
  }
}

export class Between extends Scene {
  constructor(engine, seed) {
    super(engine, seed);
    this.main = engine.program('between', MAIN);
    this.sprites = spriteProgram(engine);
    const r = rng(seed + 911);
    this.random = r;
    this.mirror = seed === 0 ? 1 : r() < 0.5 ? -1 : 1;
  }

  *bake() {
    const e = this.e;
    const { gl } = e;
    this.skyTex = yield* this.sky({ pole: normalize([0.0, 0.0, -1.0]), core: normalize([1.0, 0.0, 0.0]), seed: 13 + this.seed });
    this.atlas = this.own(e.assets.texture('deepfield_sprites.jpg'));
    yield;
    this.deep = this.own(yield* e.assets.upload('deepfield.jpg', { wrap: 'repeat' }));
    this.pictures = [];
    for (const name of PICTURES) {
      this.pictures.push(this.own(e.assets.texture(name)));
      yield;
    }
    const r = this.random;
    const m = this.mirror;
    const jitter = () => (this.seed === 0 ? 0 : (r() - 0.5) * 3);
    const list = [];
    HEROES(m).forEach(([pos, size, spin, squash, picture, gain]) => {
      list.push({ pos: [pos[0] + jitter(), pos[1] + jitter() * 0.5, pos[2] + jitter()], size, spin, squash, cell: -1 - picture, gain });
    });
    /* each of the well-resolved cut-outs is used once before any comes round again */
    const deck = FINE.map((c) => [r(), c]).sort((a, b) => a[0] - b[0]).map((p) => p[1]);
    let dealt = 0;
    const deal = () => deck[dealt++ % deck.length];
    /* The atlas is ordered from the largest galaxy in the deep field to the smallest.
       A few dozen of middling distance are spread evenly across the view, so the eye
       can step from the near spiral out into the depth without a gap... */
    for (let i = 0; i < 58; i++) {
      const gx = (i % 12) - 5.5 + (r() - 0.5) * 0.95;
      const gy = ((i / 12) | 0) - 2 + (r() - 0.5) * 0.95;
      const z = 19 + r() * 36;
      list.push({ pos: [gx * z * 0.19, gy * z * 0.17, -z + 3], size: 0.55 + r() ** 2.2 * 1.7, spin: r() * 6.28, squash: 0.55 + r() * 0.45, cell: deal(), gain: 1.05 + r() * 0.85 });
    }
    /* ...then thousands more, mostly alone, partly drawn into loose clouds */
    const centres = Array.from({ length: 16 }, () => [(r() - 0.5) * 150, (r() - 0.5) * 84, -30 - r() * 140, 11 + r() * 15]);
    for (let i = 0; i < 5200; i++) {
      let pos;
      if (r() < 0.3) {
        const c = centres[(r() * centres.length) | 0];
        const g = () => (r() + r() + r() - 1.5) * c[3];
        pos = [c[0] + g(), c[1] + g() * 0.6, c[2] + g()];
      } else pos = [(r() - 0.5) * 190, (r() - 0.5) * 108, -13 - r() * 178];
      if (Math.hypot(pos[0], pos[1]) < 3.5 && pos[2] > -24) continue;
      /* a power law: a great many small, a handful large */
      const size = Math.min(0.13 / Math.pow(1 - r() * 0.9985, 0.42), 1.5);
      const far = Math.min(1, Math.max(0, (-pos[2] - 40) / 140));
      let cell = size > 0.7 ? FINE[(r() * FINE.length) | 0] : 30 + ((r() * 225) | 0);
      if (MARRED.has(cell)) cell += 87;
      list.push({ pos, size, spin: r() * 6.28, squash: 0.5 + r() * 0.5, cell, gain: (0.85 + r() ** 2 * 1.7) * (1 - 0.4 * far) });
    }
    this.count = list.length;
    const data = new Float32Array(list.length * 8);
    list.forEach((g, i) => data.set([...g.pos, g.size, g.spin, g.cell, g.gain * (0.97 + (i % 7) * 0.003), g.squash], i * 8));
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    for (const [loc, off] of [[0, 0], [1, 16]]) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 32, off);
      gl.vertexAttribDivisor(loc, 1);
    }
    gl.bindVertexArray(null);
    this.shown = HEROES(m).map((h) => h[4]);
    this.heroCount = this.shown.length;
    /* and behind them all, the faintest: too far to be more than specks */
    this.beyond = new Backdrop(e, r, { count: 7000, radius: 120, size: [0.12, 0.62], gain: 1.3 });
    yield;
  }

  view(u) {
    const m = this.mirror;
    const g = glide(u, 0.8);
    return {
      pos: [m * mix(-3.2, 3.4, g), mix(0.9, -0.3, g), mix(8.5, 0.2, g)],
      look: [m * mix(5.4, -5.6, g), mix(-0.2, 1.1, g), -22],
      roll: m * mix(-0.09, 0.015, g),
      fov: 47,
      exposure: 1.25,
      bloom: 0.07,
      contrast: 0.08,
      vignette: 0.34,
      float: 0.0005,
    };
  }

  uniforms() {
    return { uSky: this.skyTex, uDeep: this.deep, uSkyGain: 0.35, uStarGain: 0.06 };
  }

  render(f) {
    f.target.bind(f.iw, f.ih);
    this.main.use({ ...f.uniforms, ...this.uniforms() });
    drawFullscreen(this.e.gl);
  }

  /** The galaxies are drawn after temporal reconstruction, so they stay sharp. */
  late(f) {
    const { gl } = this.e;
    this.beyond.draw(f, this.atlas);
    f.target.bind(f.iw, f.ih);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    const point = (first) => {
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, first * 32);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, first * 32 + 16);
    };
    const common = { ...f.uniforms, uFrame: [1, 0, 0, 0] };
    for (let k = 0; k < this.heroCount; k++) {
      point(k);
      this.sprites.use({ ...common, uTex: this.pictures[this.shown[k]] });
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 1);
    }
    point(this.heroCount);
    this.sprites.use({ ...common, uTex: this.atlas });
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count - this.heroCount);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }

  dispose() {
    super.dispose();
    this.beyond?.dispose();
    this.e.gl.deleteBuffer(this.buffer);
    this.e.gl.deleteVertexArray(this.vao);
  }
}
