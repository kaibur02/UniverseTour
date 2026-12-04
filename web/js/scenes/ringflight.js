/** Among the ice: a slow passage through the ring plane of a giant. */
import { HEAD, NOISE, VIEW, SKY } from '../engine/glsl.js';
import { drawFullscreen } from '../engine/gl.js';
import { RockField } from '../engine/rocks.js';
import { Scene } from './base.js';
import { GAS_GLSL, bakeFlow, bandTexture, ringProfile, ringTexture, gasLook } from './gas.js';
import { RINGWORLD_GLSL, OBLATE, sunVisibility } from './ringworld.js';
import { dirFrom, add, scale, normalize, glide, mix, smooth, rng } from '../engine/math.js';

const FS = `${HEAD}${NOISE}${VIEW}${SKY}${GAS_GLSL}${RINGWORLD_GLSL}
uniform vec3 uP0;
uniform float uLift;
uniform float uK;
uniform vec4 uHazeSlab;
void main() {
  vec3 d = viewRay();
  vec3 o = uP0 + uCamPos * uK + vec3(0.0, uLift, 0.0);
  vec3 sunV = cross(d, uSun);
  float ang = atan(length(sunV), dot(d, uSun));
  vec3 col = skyColor(d);
  float disk = 1.0 - smoothstep(uSunSize - uPix, uSunSize + uPix, ang);
  col += disk * uSunColor * uSunI * 120.0;
  float depth = FAR;
  vec2 ph = sphereHit(vec3(o.x, o.y / uOblate, o.z), normalize(vec3(d.x, d.y / uOblate, d.z)), 1.0);
  float tp = ph.x > 0.0 ? ph.x / length(vec3(d.x, d.y / uOblate, d.z)) : -1.0;
  if (tp > 0.0) col = planetSurface(o + d * tp, d, tp);
  vec3 light, trans;
  atmosphere(o, d, tp, light, trans);
  col = col * trans + light;

  /* the far sheet is seen from a little higher than the rocks, so its lanes open out */
  float tw = abs(d.y) > 1e-5 ? -o.y / d.y : -1.0;
  float tl = tw / uK;
  if (tw > 0.0 && (tp < 0.0 || tw < tp)) {
    vec3 hit = uCamPos + d * tl;
    vec4 ring = shadeRing(o + d * tw, d, tw);
    /* grain of countless distant bodies, then nothing where real rocks take over */
    /* thousands of ringlets finer than the baked profile, each fading out below a pixel */
    vec3 q = o + d * tw;
    float r = length(q.xz);
    vec2 rd = q.xz / r;
    float along = abs(dot(rd, normalize(d.xz + 1e-6)));
    float foot = uPix * tw * mix(1.0, 1.0 / max(abs(d.y), 0.03), along * along);
    float lanes = 0.0;
    lanes += noise(vec3(r * 420.0, 0.3, 1.7)) * 0.75 * (1.0 - smoothstep(0.25, 0.7, foot * 420.0));
    lanes += noise(vec3(r * 1500.0, 4.3, 2.1)) * 0.6 * (1.0 - smoothstep(0.25, 0.7, foot * 1500.0));
    lanes += noise(vec3(r * 5200.0, 8.1, 6.7)) * 0.45 * (1.0 - smoothstep(0.25, 0.7, foot * 5200.0));
    float k = max(1.0 + lanes * 1.25, 0.04);
    float gap = smoothstep(-0.5, -0.2, noise(vec3(r * 190.0, 9.0, 3.0)));
    k *= mix(0.12, 1.0, gap);
    /* streaks drawn out along the orbit */
    float ang = atan(q.z, q.x);
    k *= 1.0 + 0.45 * noise(vec3(r * 900.0, ang * 90.0, 5.0)) * (1.0 - smoothstep(0.2, 0.7, foot * 900.0));
    float fade = smoothstep(8.0, 62.0, tl);
    /* near the camera the sheet gives way to bodies, but it must still hide the planet behind it */
    vec3 oo = vec3(o.x, o.y / uOblate, o.z), dd = normalize(vec3(d.x, d.y / uOblate, d.z));
    bool behindIt = tp > 0.0 || (dot(oo, dd) < 0.0 && length(oo - dd * dot(oo, dd)) < 1.04);
    float cover = behindIt ? max(fade, 0.95) : fade;
    float alpha = saturate(ring.a * clamp(k * 1.7, behindIt ? 0.9 : 0.12, 1.12)) * cover;
    if (behindIt) alpha = max(alpha, 0.99 * smoothstep(0.01, 0.16, ring.a));
    vec3 sheet = ring.rgb * vec3(0.8, 0.88, 1.04) * k * 0.66;
    col = sheet * fade + col * (1.0 - alpha);
    if (alpha > 0.4) depth = tl;
  }

  /* fine dust suspended through the slab, blazing when seen against the sun */
  float H = uHazeSlab.w;
  float t0 = 0.0, t1 = 900.0;
  if (abs(d.y) > 1e-4) {
    float a = (-H - uCamPos.y) / d.y, b = (H - uCamPos.y) / d.y;
    t0 = max(min(a, b), 0.0); t1 = min(max(a, b), 900.0);
  } else if (abs(uCamPos.y) > H) t1 = 0.0;
  if (tp > 0.0) t1 = min(t1, tp / uK);
  if (t1 > t0) {
    float len = t1 - t0;
    float clump = 1.0 + 0.7 * noise(vec3((uCamPos + d * (t0 + min(len, 60.0) * 0.5)).xz * 0.07, 3.0));
    float tau = len * 0.0021 * max(clump, 0.2);
    float s = saturate(dot(d, uSun));
    float phase = 0.14 + 1.8 * pow(s, 8.0) + 9.0 * pow(s, 120.0);
    float shade = planetShadow(uP0 + (uCamPos + d * (t0 + min(len, 120.0) * 0.5)) * uK);
    vec3 dust = uHazeSlab.rgb * uSunColor * uSunI * phase * shade * 0.022;
    col = col * exp(-tau) + dust * (1.0 - exp(-tau));
  }
  float glare = 0.9 * exp(-ang / 0.006) + 0.09 * exp(-ang / 0.035) + 0.012 * exp(-ang / 0.17) + 0.0016 * exp(-ang / 0.7);
  col += uSunColor * uSunI * glare * uSunVis;
  fragColor = vec4(col, depth);
}`;

const K = 3.2e-4;

export class RingFlight extends Scene {
  constructor(engine, seed) {
    super(engine, seed);
    this.main = engine.program('ringflight', FS);
    this.palette = ['saturn', 'glacier', 'dusk', 'jupiter'][seed % 4];
    this.ringTint = ['saturn', 'ice', 'rust', 'saturn'][seed % 4];
    const r = rng(seed + 31);
    this.mirror = seed === 0 ? 1 : r() < 0.5 ? -1 : 1;
  }

  *bake() {
    const e = this.e;
    this.flowSize = 1536;
    this.flow = this.own(yield* bakeFlow(e, this.palette, this.seed, this.flowSize));
    this.bands = this.own(bandTexture(e.gl, this.palette, this.seed));
    this.profile = ringProfile(this.seed + 2, this.ringTint);
    this.ring = this.own(ringTexture(e.gl, this.profile));
    this.skyTex = yield* this.sky({ pole: normalize([0.3, 0.8, 0.52]), core: normalize([0.85, 0.1, -0.5]), seed: 11 + this.seed });
    this.rocks = new RockField(e, { levels: [4, 3, 1], seed: this.seed + 4 });
  }

  view(u) {
    const m = this.mirror;
    const g = glide(u, 0.75);
    const pos = [m * mix(-12, 14, g), mix(3.6, 0.85, glide(u, 0.1)) + 0.1 * Math.sin(u * 5), mix(1.5, -2.5, g)];
    const az = m * mix(103, 131, glide(u, 0.4));
    const el = mix(-9.5, 3.0, glide(u, 0.25));
    return {
      pos,
      lift: mix(0.015, 0.0028, smooth(0.2, 0.95, u)),
      look: add(pos, scale(dirFrom(az, el), 12)),
      roll: m * mix(-0.09, 0.03, g),
      fov: 46,
      sun: dirFrom(m * 119, 7.2),
      sunColor: [1.0, 0.93, 0.84],
      exposure: mix(0.86, 1.08, smooth(0.5, 1, u)),
      contrast: 0.22,
      bloom: 0.085,
      float: 0.0008,
    };
  }

  uniforms(f) {
    const v = f.shot.view;
    const p0 = [0, 0, 1.88];
    const cam = add(p0, scale(v.pos, K));
    return {
      uSun: v.sun,
      uSunColor: v.sunColor,
      uSunSize: 0.0036,
      uSunVis: sunVisibility(add(cam, [0, 2e-4, 0]), v.sun, this.profile) * 0.4 + 0.5,
      uSunI: 6.0,
      uRing: this.ring,
      uFlow: this.flow,
      uBands: this.bands,
      uFlowSize: this.flowSize,
      uCyclone: [0, 0, 1, 0],
      ...gasLook(this.palette),
      uOblate: OBLATE,
      uExt: [2.0, 3.4, 6.0],
      uHaze: [1.25, 0.95, 0.66],
      uSky: this.skyTex,
      uSkyGain: 0.34,
      uStarGain: 0.9,
      uP0: p0,
      uLift: v.lift,
      uK: K,
      uHazeSlab: [1.0, 0.86, 0.68, 0.85],
    };
  }

  render(f) {
    const base = this.uniforms(f);
    f.target.bind(f.iw, f.ih);
    this.main.use({ ...f.uniforms, ...base });
    drawFullscreen(this.e.gl);
    const ice = { saturn: [0.76, 0.78, 0.82], ice: [0.68, 0.8, 0.95], rust: [0.72, 0.62, 0.55] }[this.ringTint];
    const t = f.time;
    this.rocks.draw(
      f,
      {
        uSun: base.uSun,
        uSunColor: base.uSunColor,
        uSunI: 6.0,
        uAlbedo: [0.46, 0.39, 0.31],
        uAlbedo2: ice,
        uIce: 0.28,
        uBounceDir: [0, -0.1, -1],
        uBounce: [0.3, 0.25, 0.18],
        uFill: [0.065, 0.08, 0.11],
        uSlab: 0.45,
        uLanes: 1,
        uHaze: [0.012, 0.0103, 0.0084, 0.0042],
        uSky: this.skyTex,
      },
      [
        { cell: 10.5, grid: 22, size: [0.12, 1.7], thick: 0.3, chance: 0.2, seed: 1, lod: 0, clear: 0.9, drift: [-t * 0.07, 0, 0] },
        { cell: 2.3, grid: 56, size: [0.04, 0.46], thick: 0.24, chance: 0.42, seed: 2, lod: 1, clear: 0.35, drift: [-t * 0.1, 0, 0.0] },
        { cell: 0.66, grid: 96, size: [0.011, 0.12], thick: 0.17, chance: 0.72, seed: 3, lod: 2, clear: 0.15, drift: [-t * 0.13, 0, 0] },
        { cell: 0.22, grid: 128, size: [0.004, 0.032], thick: 0.13, chance: 0.75, seed: 4, lod: 2, clear: 0.07, drift: [-t * 0.15, 0, 0] },
      ],
    );
  }

  dispose() {
    super.dispose();
    this.rocks?.dispose();
  }
}
