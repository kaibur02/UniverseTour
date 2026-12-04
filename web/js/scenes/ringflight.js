/** Among the ice: a slow passage through the ring plane of a giant. */
import { HEAD, NOISE, VIEW, SKY } from '../engine/glsl.js';
import { drawFullscreen } from '../engine/gl.js';
import { RockField } from '../engine/rocks.js';
import { Grains } from '../engine/grains.js';
import { Scene } from './base.js';
import { GAS_GLSL, bakeFlow, bandTexture, ringProfile, ringTexture, gasLook } from './gas.js';
import { RINGWORLD_GLSL, OBLATE, sunVisibility } from './ringworld.js';
import { dirFrom, add, sub, cross, scale, normalize, glide, mix, smooth, rng } from '../engine/math.js';

const FS = `${HEAD}${NOISE}${VIEW}${SKY}${GAS_GLSL}${RINGWORLD_GLSL}
uniform vec3 uP0;
uniform float uLift;
uniform float uK;
uniform vec4 uHazeSlab;
/* a shepherd moon sweeping its own gap: xyz centre, w radius (planet units) */
uniform vec4 uMoonlet;
const float GAPW = 0.0031;

/* walnut-shaped, with a ridge of swept-up ice around its waist */
float moonletShape(vec3 p) {
  vec3 q = p / uMoonlet.w;
  float ridge = 0.24 * exp(-q.y * q.y * 40.0) * (0.85 + 0.3 * noise(q * 5.0));
  float r = 0.86 + ridge + fbm(q * 2.1 + 4.0, 4) * 0.34 + fbm(q * 7.0, 3) * 0.07;
  return (length(q * vec3(1.0, 1.35, 1.08)) - r) * uMoonlet.w * 0.55;
}
float moonletHit(vec3 o, vec3 d) {
  vec3 oc = o - uMoonlet.xyz;
  vec2 b = sphereHit(oc, d, uMoonlet.w * 1.35);
  if (b.y <= 0.0) return -1.0;
  float t = max(b.x, 0.0);
  for (int i = 0; i < 40; i++) {
    float h = moonletShape(oc + d * t);
    if (h < max(uPix * t * 0.4, uMoonlet.w * 0.002)) return t;
    t += h;
    if (t > b.y) break;
  }
  return -1.0;
}
vec3 moonletColor(vec3 p, vec3 d, float t) {
  vec3 q = p - uMoonlet.xyz;
  float e = max(uPix * t, uMoonlet.w * 0.012);
  float h = moonletShape(q);
  vec3 n = normalize(vec3(moonletShape(q + vec3(e, 0, 0)), moonletShape(q + vec3(0, e, 0)), moonletShape(q + vec3(0, 0, e))) - h);
  vec3 s = q / uMoonlet.w;
  n = normalize(n + noise3(s * 13.0) * 0.22 + noise3(s * 37.0) * 0.14);
  vec3 albedo = mix(vec3(0.34, 0.28, 0.22), vec3(0.72, 0.7, 0.68), saturate(0.5 + fbm(s * 3.3, 4) * 1.5));
  float lit = max(dot(n, uSun), 0.0);
  float shadow = moonletHit(p + n * uMoonlet.w * 0.03, uSun) > 0.0 ? 0.0 : 1.0;
  vec3 col = albedo * uSunColor * uSunI * lit * shadow * 0.3;
  col += albedo * vec3(0.5, 0.42, 0.33) * pow(saturate(0.62 - 0.5 * n.y), 1.2) * 0.55;
  col += albedo * vec3(0.06, 0.08, 0.12) * 0.5;
  col += uSunColor * uSunI * pow(1.0 - saturate(dot(n, -d)), 3.0) * pow(saturate(dot(d, uSun)), 3.0) * 0.07;
  return col;
}
/* everything that gives the nearby ring its character: returns a brightness factor */
float ringFeatures(vec3 q, float r, float foot, out float open) {
  float ang = atan(q.z, q.x);
  float am = atan(uMoonlet.z, uMoonlet.x);
  float rm = length(uMoonlet.xz);
  float s = (ang - am) * rm;
  float dg = r - rm;
  /* the moon's pull leaves scalloped waves on the edge behind and ahead of it */
  float wander = 1.0 + 0.7 * noise(vec3(s * 310.0, 11.0, 4.0));
  float waveIn = s > 0.0 ? 0.00042 * wander * sin(s * 980.0 + noise(vec3(s * 190.0, 1.0, 1.0)) * 2.5) * exp(-s * 34.0) * smoothstep(0.001, 0.004, s) : 0.0;
  float waveOut = s < 0.0 ? 0.00042 * wander * sin(-s * 980.0 + noise(vec3(s * 170.0, 6.0, 2.0)) * 2.5) * exp(s * 34.0) * smoothstep(0.001, 0.004, -s) : 0.0;
  float lo = -GAPW + waveIn + 0.00012 * noise(vec3(ang * 5200.0, 3.0, 1.0));
  float hi = GAPW + waveOut + 0.00012 * noise(vec3(ang * 4700.0, 7.0, 5.0));
  float fw = max(foot * 0.7, 0.00004);
  open = smoothstep(lo - fw, lo + fw, dg) * (1.0 - smoothstep(hi - fw, hi + fw, dg));
  float edges = exp(-pow((dg - hi - 0.0005) / 0.0005, 2.0)) + exp(-pow((dg - lo + 0.0005) / 0.0005, 2.0));
  float k = 1.0 + edges * 0.75;
  /* a kinked, clumpy thread of dust riding down the middle of the gap */
  float kink = 0.00045 * noise(vec3(ang * 900.0 + uTime * 0.02, 1.0, 9.0));
  float thread = exp(-pow((dg - kink) / max(0.00016, foot), 2.0)) * min(0.00016 / max(foot, 1e-6), 1.0);
  thread *= saturate(0.55 + noise(vec3(ang * 3000.0, 5.0, 2.0)) * 1.5) * smoothstep(0.0016, 0.004, abs(s));
  /* faint dusty ringlets still circle inside the gap */
  float faint = saturate(noise(vec3(dg * 4200.0, 2.0, 7.0)) * 1.4 + 0.25) * (1.0 - smoothstep(0.2, 0.7, foot * 4200.0) * 0.5);
  open = saturate(open - thread * 0.8 - faint * 0.16 * open);
  /* spiral density waves wound off distant resonances, crowding as they travel */
  for (int i = 0; i < 3; i++) {
    float r0 = i == 0 ? 1.8625 : i == 1 ? 1.918 : 1.792;
    float x = r - r0;
    if (x <= 0.0 || x > 0.07) continue;
    float f = 26000.0 * x + 900.0;
    float keep = 1.0 - smoothstep(0.7, 1.8, foot * f * 2.0);
    k *= 1.0 + 0.5 * sin(13000.0 * x * x + 900.0 * x + ang * 9.0) * exp(-x * 52.0) * smoothstep(0.0, 0.0015, x) * keep;
  }
  /* self-gravity wakes: short clumps all leaning the same way */
  vec2 a = vec2(r * 0.93 + ang * rm * 0.36, ang * rm * 0.93 - r * 0.36);
  float near = 1.0 - smoothstep(0.2, 0.65, foot * 2300.0);
  if (near > 0.0) k *= 1.0 + near * (0.27 * noise(vec3(a.x * 2300.0, a.y * 900.0, 3.0)) + 0.2 * noise(vec3(a.x * 5200.0, a.y * 1500.0, 11.0)) * (1.0 - smoothstep(0.2, 0.65, foot * 5200.0)));
  /* the grain of individual pebbles just resolving close below */
  float grain = 1.0 - smoothstep(0.2, 0.6, foot * 6500.0);
  if (grain > 0.0) k *= 1.07 + grain * (noise(vec3(q.x * 6500.0, q.z * 6500.0, 7.0)) * 0.4 + saturate(0.46 - worley(vec3(q.x * 2400.0, q.z * 2400.0, 3.0))) * 1.9 - 0.17);
  float speck = 1.0 - smoothstep(0.2, 0.6, foot * 17000.0);
  if (speck > 0.0) k *= 1.0 + speck * (saturate(0.4 - worley(vec3(q.x * 9000.0, q.z * 9000.0, 9.0))) * 2.6 - 0.2);
  /* broad patches of finer, dimmer dust, drawn out into radial spokes */
  float spoke = smoothstep(0.12, 0.55, noise(vec3(ang * 95.0 + (r - rm) * 60.0, r * 17.0, 4.0)) + noise(vec3(ang * 260.0, r * 31.0, 8.0)) * 0.35);
  k *= 1.0 - 0.3 * spoke * smoothstep(0.004, 0.02, abs(r - rm));
  return k;
}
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
    /* close below, the ringlets soften into drifts of separate grains */
    float close_ = 1.0 - smoothstep(0.012, 0.06, tw);
    float k = max(1.0 + lanes * mix(1.15, 0.36, close_), 0.06);
    float s1 = 1.0 - smoothstep(0.25, 0.7, foot * 5200.0), s2 = 1.0 - smoothstep(0.25, 0.7, foot * 13000.0);
    float stipple = s1 * (0.46 - worley(vec3(q.x * 5200.0, q.z * 5200.0, 21.0))) * 1.5 + s2 * (0.46 - worley(vec3(q.x * 13000.0, q.z * 13000.0, 27.0))) * 1.1;
    k *= max(1.0 + stipple * close_, 0.2) * mix(1.0, 0.9, close_);
    float open;
    k *= max(ringFeatures(q, r, foot, open), 0.0);
    float gap = smoothstep(-0.5, -0.2, noise(vec3(r * 190.0, 9.0, 3.0)));
    k *= mix(mix(0.2, 0.55, close_), 1.0, gap);
    /* streaks drawn out along the orbit */
    float ang = atan(q.z, q.x);
    k *= 1.0 + 0.45 * mix(1.0, 0.25, close_) * noise(vec3(r * 900.0, ang * 90.0, 5.0)) * (1.0 - smoothstep(0.2, 0.7, foot * 900.0));
    float fade = smoothstep(8.0, 62.0, tl);
    /* near the camera the sheet gives way to bodies, but it must still hide the planet behind it */
    vec3 oo = vec3(o.x, o.y / uOblate, o.z), dd = normalize(vec3(d.x, d.y / uOblate, d.z));
    bool behindIt = tp > 0.0 || (dot(oo, dd) < 0.0 && length(oo - dd * dot(oo, dd)) < 1.04);
    float cover = behindIt ? max(fade, 0.95) : fade;
    float alpha = saturate(ring.a * clamp(k * 1.7, behindIt ? 0.9 : 0.12, 1.12)) * cover;
    if (behindIt) alpha = max(alpha, 0.99 * smoothstep(0.01, 0.16, ring.a));
    /* ice and rust mingle from ringlet to ringlet */
    vec3 tint = mix(vec3(1.07, 0.97, 0.86), vec3(0.9, 0.99, 1.11), smoothstep(-0.32, 0.32, noise(vec3(r * 31.0, 2.0, 2.0)) + noise(vec3(r * 130.0, 6.0, 1.0)) * 0.45));
    vec3 sheet = ring.rgb * vec3(0.8, 0.88, 1.04) * tint * k * 0.72;
    /* close below, it is plainly water ice: brighter, and nearly without colour */
    sheet = mix(sheet, vec3(dot(sheet, vec3(0.33, 0.5, 0.17))) * vec3(1.16, 1.2, 1.28), 0.6 * (1.0 - smoothstep(0.01, 0.1, tw)));
    /* the moon's long shadow, drawn out by the low sun */
    vec3 toMoon = uMoonlet.xyz - q;
    float b = dot(toMoon, uSun);
    if (b > 0.0) sheet *= mix(0.55, 1.0, smoothstep(uMoonlet.w * 0.4, uMoonlet.w * 1.2 + b * 0.02, length((toMoon - uSun * b) * vec3(1.0, 1.25, 1.0))));
    sheet *= 1.0 - open * 0.9;
    alpha *= 1.0 - open * (behindIt ? 0.0 : 0.9);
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
  float tm = moonletHit(o, d);
  if (tm > 0.0 && (tp < 0.0 || tm < tp)) {
    col = moonletColor(o + d * tm, d, tm);
    depth = tm / uK;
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

  /** The shepherd moon creeps along its gap ahead of the viewer. */
  moonlet(t) {
    const r = 1.8452;
    const a = ((87.9 + (this.mirror < 0 ? 4.2 : 0)) * Math.PI) / 180 - t * 1.6e-5;
    return [r * Math.cos(a), 0.00105, r * Math.sin(a), 0.00155];
  }

  *bake() {
    const e = this.e;
    this.flowSize = 1536;
    this.flow = this.own(yield* bakeFlow(e, this.palette, this.seed, this.flowSize));
    this.bands = this.own(bandTexture(e.gl, this.palette, this.seed, e.assets.pixels('saturn_bands.png')));
    this.profile = ringProfile(this.seed + 2, this.ringTint, e.assets.pixels('ring_profile.png'));
    this.ring = this.own(ringTexture(e.gl, this.profile));
    this.skyTex = yield* this.sky({ pole: normalize([0.3, 0.8, 0.52]), core: normalize([0.85, 0.1, -0.5]), seed: 11 + this.seed });
    this.rocks = yield* RockField.build(e, { seed: this.seed + 4, shapes: new Float32Array(e.assets.bytes('shapes.bin')) });
    this.bodies = this.heroes();
    this.grains = new Grains(e, [
      { cell: 1.15, grid: 180, per: 5, size: [0.028, 0.36], chance: 1.0, seed: 1, pace: 1, rise: 0.8 },
      { cell: 4.2, grid: 150, per: 3, size: [0.11, 0.9], chance: 0.95, seed: 2, pace: 0.9, rise: 1.2 },
      { cell: 2.9, grid: 84, per: 1, size: [0.015, 0.3], chance: 0.34, seed: 3, pace: 1.2, rise: 2.9 },
    ]);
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

  /** A few large bodies set beside the flight path, to be passed closely. */
  heroes() {
    const r = rng(this.seed + 77);
    return [
      [0.2, 5.4, -2.7, 0.62],
      [0.4, 6.5, 3.4, 0.9],
      [0.58, 3.8, 1.5, 0.36],
      [0.74, 5.2, -2.2, 0.55],
      [0.93, 4.6, 2.1, 0.48],
      [1.04, 7.5, -3.6, 0.85],
    ].map(([u, ahead, side, size], i) => {
      const v = this.view(u);
      const fwd = normalize(sub(v.look, v.pos));
      const right = normalize(cross(fwd, [0, 1, 0]));
      const pos = add(v.pos, add(scale(fwd, ahead), scale(right, side * this.mirror)));
      pos[1] = Math.min(v.pos[1] - size * 1.5 - 0.15, 0.55 - size * 0.6 + r() * 0.15);
      return { pos, size, variant: 2 + (i % 2), seed: 200 + i + this.seed, spin: 0.045 + r() * 0.05, drift: [-0.025 - r() * 0.03, 0, 0], tone: 0.2 + r() * 0.7, shape: [1.1, 0.68 + r() * 0.16, 0.86] };
    });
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
      uNight: 0.001,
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
      uMoonlet: this.moonlet(f.time),
    };
  }

  render(f) {
    f.target.bind(f.iw, f.ih);
    this.main.use({ ...f.uniforms, ...this.uniforms(f) });
    drawFullscreen(this.e.gl);
  }

  late(f) {
    const base = this.uniforms(f);
    const ice = { saturn: [0.9, 0.93, 0.98], ice: [0.8, 0.94, 1.08], rust: [0.9, 0.76, 0.65] }[this.ringTint];
    const t = f.time;
    this.rocks.draw(
      f,
      {
        uSun: base.uSun,
        uSunColor: base.uSunColor,
        uSunI: 6.0,
        uAlbedo: [0.82, 0.8, 0.76],
        uAlbedo2: ice,
        uIce: 0.8,
        uBounceDir: [0, -0.1, -1],
        uBounce: [0.13, 0.115, 0.095],
        uBelow: [0.62, 0.58, 0.52],
        uFill: [0.14, 0.16, 0.21],
        uSnow: 1,
        uSlab: 0.45,
        uHaze: [0.012, 0.0103, 0.0084, 0.0042],
        uSky: this.skyTex,
      },
      [
        { whole: true, kinds: [2, 3], lumps: true, cell: 10.5, grid: 22, size: [0.1, 1.3], thick: 0.3, chance: 0.11, seed: 1, lanes: true, ceil: 0.52, spin: 0.09, drift: [-t * 0.07, 0, 0] },
        { whole: true, kinds: [2, 3], lumps: true, cell: 2.3, grid: 56, size: [0.03, 0.4], thick: 0.22, chance: 0.3, seed: 2, lanes: true, ceil: 0.5, spin: 0.14, drift: [-t * 0.1, 0, 0] },
        { whole: true, kinds: [2, 3], lumps: true, cell: 0.66, grid: 96, size: [0.01, 0.11], thick: 0.16, chance: 0.7, seed: 3, lanes: true, ceil: 0.48, spin: 0.2, drift: [-t * 0.13, 0, 0] },
        { whole: true, kinds: [2, 3], lumps: true, cell: 0.22, grid: 128, size: [0.0035, 0.03], thick: 0.13, chance: 0.6, seed: 4, lanes: true, ceil: 0.45, spin: 0.26, drift: [-t * 0.15, 0, 0] },
      ],
      {
        bodies: this.bodies,
        shadowReach: 11,
        behind: () => {
          const sheetY = -base.uLift / base.uK;
          this.grains.draw(f, { ...base, uHaze: [0.012, 0.0103, 0.0084, 0.0022] }, { drift: [-t * 0.11, 0], sheetY, thick: 0.3 * (f.cam.pos[1] - sheetY) });
        },
      },
    );
  }

  dispose() {
    super.dispose();
    this.rocks?.dispose();
  }
}
