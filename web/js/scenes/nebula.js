/**
 * The nursery: towers of dust sculpted by their own newborn stars.
 * Density and starlight shadows are baked into a volume, then ray marched
 * with fine erosion added live.
 */
import { HEAD, NOISE, GNOISE, VIEW, SKY } from '../engine/glsl.js';
import { bake3D } from '../engine/bake.js';
import { Scene } from './base.js';
import { add, normalize, mix3, glide, mix, smooth, rng } from '../engine/math.js';

const EXT = [3.2, 2.1, 3.2];
const L1 = [1.05, 1.72, -1.05];
const L3 = [-0.12, -0.35, -1.65];

const DENSITY_FS = `${HEAD}${GNOISE}
uniform float uLayer;
uniform float uSize3;
uniform float uSeed;
uniform vec4 uPA[7];
uniform vec4 uPB[7];
const vec3 EXT = vec3(${EXT.join(', ')});
float capsule(vec3 p, vec4 a, vec4 b) {
  vec3 pa = p - a.xyz, ba = b.xyz - a.xyz;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  float waist = 1.0 - 0.28 * sin(h * 9.0 + a.x * 5.0) * smoothstep(0.15, 0.6, h);
  return length(pa - ba * h) - mix(a.w, b.w, pow(h, 0.7)) * waist;
}
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
float billow(vec3 p, int n) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < n; i++) { s += a * (abs(gnoise(p)) * 2.0 - 0.45); p = OCT * p * 2.07; a *= 0.52; }
  return s;
}
void main() {
  vec3 uvw = vec3(gl_FragCoord.xy / uSize3, uLayer);
  vec3 p = (uvw * 2.0 - 1.0) * EXT;
  vec3 s = p + uSeed * 4.1;
  vec3 w1 = vec3(gfbm(s * 1.05, 4), gfbm(s * 1.05 + 19.0, 4), gfbm(s * 1.05 + 41.0, 4));
  vec3 w2 = vec3(gfbm(s * 3.1 + w1, 4), gfbm(s * 3.1 + 7.0, 4), gfbm(s * 3.1 + 29.0, 4));
  vec3 q = p + w1 * 0.36 + w2 * 0.13;
  float d = 10.0;
  for (int i = 0; i < 7; i++) {
    if (uPB[i].w <= 0.0) continue;
    d = smin(d, capsule(q, uPA[i], uPB[i]), 0.2);
    /* every crown is torn differently: knuckles, a leaning finger, or a blunt shoulder */
    vec3 tip = uPB[i].xyz;
    vec3 k1 = hash33(vec3(float(i), 5.0, uSeed + 2.0)) - 0.5, k2 = hash33(vec3(float(i), 9.0, uSeed + 7.0)) - 0.5;
    float w = uPB[i].w;
    d = smin(d, length(q - tip - vec3(k1.x * 0.2, 0.02 + k1.y * 0.08, k1.z * 0.16)) - w * (0.95 + k2.x * 0.5), 0.05);
    d = smin(d, capsule(q, vec4(tip, w * 0.8), vec4(tip + vec3(k2.x * 0.55, 0.14 + k2.y * 0.16, k2.z * 0.3), w * 0.18)), 0.035);
    d = smin(d, capsule(q, vec4(mix(uPA[i].xyz, tip, 0.68), w * 1.1), vec4(mix(uPA[i].xyz, tip, 0.8) + vec3(k1.x * 0.8, 0.12, k1.y * 0.3), w * 0.2)), 0.05);
  }
  /* the cliff: a ragged wall along the floor, higher at the back */
  float ridge = -1.42 + gfbm(vec3(p.x * 1.1, p.z * 1.1, uSeed), 5) * 0.75 + smoothstep(0.5, -2.6, p.z) * 0.55 + abs(gnoise(vec3(p.x * 2.4, p.z * 2.4, 5.0))) * 0.28;
  d = smin(d, (q.y - ridge) * 0.75, 0.32);
  float lumps = billow(s * 3.6 + w2 * 1.5, 5);
  float knots = billow(s * 11.0 + w1 * 3.0, 4);
  d += lumps * 0.19 + knots * 0.06;
  /* cavities eaten into the walls */
  d = max(d, (abs(gnoise(s * 2.7 + w1)) + abs(gnoise(s * 5.9 + 3.0)) * 0.5 - 0.5) * 0.6);
  float inside = smoothstep(0.035, -0.075, d);
  float grain = saturate(0.62 + gfbm(s * 7.5 + w2 * 2.0, 5) * 1.5);
  float dust = inside * (0.45 + 0.8 * grain);
  /* evaporating streams combed away from the key star */
  vec3 away = normalize(vec3(${L1.join(', ')}) - p);
  vec3 c = s + w1 * 0.5;
  vec3 comb = c - away * dot(c, away) * 0.74;
  float fil = saturate(1.0 - abs(gfbm(comb * 3.9 + w2 * 1.1, 4)) * 3.0);
  float skin = exp(-max(d, 0.0) / 0.085) * (1.0 - inside * 0.85);
  float halo = exp(-max(d, 0.0) / 0.42);
  float gas = skin * (0.06 + 0.8 * fil * fil * fil) + halo * 0.028 * fil * fil;
  /* loose clouds drifting behind and between */
  float veil = smoothstep(0.04, 0.42, gfbm(s * 0.95 + w1 * 1.4 + 71.0, 6));
  veil *= smoothstep(1.2, -1.4, p.z) * smoothstep(1.7, 0.2, p.y);
  gas += veil * 0.055 * (0.15 + fil * fil);
  /* translucent curtains hanging before and behind the towers */
  float front = exp(-pow((p.z - 1.15 - w1.x * 0.5) * 2.3, 2.0)) * smoothstep(0.05, 0.4, gfbm(s * vec3(1.3, 2.4, 1.3) + w1 * 1.6 + 101.0, 5)) * smoothstep(0.55, -0.7, p.y);
  float rear = exp(-pow((p.z + 2.35 + w1.y * 0.4) * 2.0, 2.0)) * smoothstep(-0.02, 0.38, gfbm(s * vec3(1.6, 2.1, 1.6) + w1 * 1.8 + 131.0, 5)) * smoothstep(1.5, 0.1, p.y);
  gas += front * 0.1 + rear * 0.16;
  vec3 e = 1.0 - smoothstep(vec3(0.82), vec3(0.995), abs(p / EXT));
  float fade = e.x * e.y * e.z;
  fragColor = vec4(saturate(dust) * fade, saturate(gas) * fade, saturate(d * 2.0 + 0.5), 0.0);
}`;

const LIGHT_FS = `${HEAD}
uniform float uLayer;
uniform float uSize3;
uniform sampler3D uDens;
const vec3 EXT = vec3(${EXT.join(', ')});
float shadow(vec3 p, vec3 l) {
  vec3 to = l - p;
  float len = length(to);
  vec3 d = to / max(len, 1e-3);
  float tau = 0.0, t = 0.03;
  for (int i = 0; i < 40; i++) {
    if (t >= len) break;
    vec3 u = (p + d * t) / EXT * 0.5 + 0.5;
    if (any(lessThan(u, vec3(0.0))) || any(greaterThan(u, vec3(1.0)))) break;
    vec4 s = textureLod(uDens, u, 0.0);
    float ds = 0.03 + t * 0.075;
    tau += (s.r * 13.0 + s.g * 0.45) * min(ds, len - t);
    t += ds;
  }
  /* a second, softer lobe stands in for light scattered many times */
  return exp(-tau) * 0.82 + exp(-tau * 0.18) * 0.18;
}
void main() {
  vec3 uvw = vec3(gl_FragCoord.xy / uSize3, uLayer);
  vec3 p = (uvw * 2.0 - 1.0) * EXT;
  vec4 s = textureLod(uDens, uvw, 0.0);
  fragColor = vec4(s.r, s.g, shadow(p, vec3(${L1.join(', ')})), shadow(p, vec3(${L3.join(', ')})));
}`;

const FS = `${HEAD}${NOISE}${VIEW}${SKY}
uniform sampler3D uVol;
uniform float uMirror;
uniform vec3 uDustA;
uniform vec3 uKey;
uniform vec3 uRim;
uniform vec3 uInner;
uniform vec3 uGasNear;
uniform vec3 uGasFar;
uniform vec3 uBackA;
uniform vec3 uBackB;
uniform vec4 uStars[14];
uniform vec3 uStarCol[14];
/* seconds into this passage: the weather of the cloud runs on it */
uniform float uFlowT;
const vec3 EXT = vec3(${EXT.join(', ')});
const vec3 L1 = vec3(${L1.join(', ')});
const vec3 L3 = vec3(${L3.join(', ')});

vec3 backdrop(vec3 d) {
  vec3 m = vec3(d.x * uMirror, d.y, d.z);
  m += vec3(0.0, -0.0011, 0.0006) * uFlowT;
  vec3 w = vec3(fbm(m * 3.0, 4), fbm(m * 3.0 + 11.0, 4), fbm(m * 3.0 + 23.0, 4));
  float cloud = saturate(0.5 + 1.15 * fbm(m * 2.4 + w * 1.9, 6));
  float wisp = pow(saturate(1.0 - abs(fbm(m * 5.0 + w * 2.8 + 5.0, 6)) * 2.5), 4.0);
  float dark = smoothstep(-0.02, 0.3, fbm(m * 3.4 + w * 2.2 + 41.0, 6));
  float high = smoothstep(-0.45, 0.55, d.y + w.x * 0.3);
  vec3 col = mix(uBackB, uBackA, high) * (0.09 + 1.5 * cloud * cloud * cloud);
  col += mix(uBackB, uBackA, 0.5) * wisp * 0.55 * cloud;
  col *= 1.0 - dark * 0.86;
  col += skyColor(d) * (1.0 - dark * 0.7) * 1.15;
  return col;
}

void main() {
  vec3 o = uCamPos;
  vec3 d = viewRay();
  vec3 mo = vec3(o.x * uMirror, o.y, o.z), md = vec3(d.x * uMirror, d.y, d.z);
  vec3 inv = 1.0 / (md + vec3(equal(md, vec3(0.0))) * 1e-6);
  vec3 ta = (-EXT - mo) * inv, tb = (EXT - mo) * inv;
  vec3 lo = min(ta, tb), hi = max(ta, tb);
  float t0 = max(max(lo.x, max(lo.y, lo.z)), 0.02);
  float t1 = min(hi.x, min(hi.y, hi.z));

  float starT[14];
  float starV[14];
  for (int i = 0; i < 14; i++) { starT[i] = dot(uStars[i].xyz - mo, md); starV[i] = -1.0; }

  vec3 col = vec3(0.0);
  float trans = 1.0, wsum = 0.0, dsum = 0.0;
  float c1base = 0.0;
  if (t1 > t0) {
    float base = 0.019 / (0.55 + 0.45 * uQuality);
    float t = t0 + base * jitterNoise() * 1.6;
    int steps = int(120.0 + 100.0 * uQuality);
    for (int i = 0; i < steps; i++) {
      if (t > t1 || trans < 0.018) break;
      vec3 p = mo + md * t;
      /* the whole cloud churns: slow eddies fold its surfaces over one another */
      vec3 eddy = noise3(p * 1.9 + vec3(0.0, -uFlowT * 0.021, uFlowT * 0.012)) * 0.034
        + noise3(p * 5.3 + vec3(uFlowT * 0.034, -uFlowT * 0.05, 7.0)) * 0.012;
      vec4 s = textureLod(uVol, (p + eddy) / EXT * 0.5 + 0.5, 0.0);
      float stepLen = base * (1.0 + t * 0.24);
      for (int k = 0; k < 14; k++) if (starV[k] < 0.0 && t >= starT[k]) starV[k] = trans;
      if (s.r + s.g < 0.005) { t += stepLen * 3.1; continue; }
      float foot = uPix * t;
      /* starlight boils gas off every face it touches, and its wind carries it downstream */
      vec3 downwind = normalize(p - L1);
      vec3 boil = p - downwind * uFlowT * 0.0085 + eddy * 1.6;
      /* live erosion: crumbs and threads finer than a voxel */
      float n1 = fbmLod(boil * 17.0, foot * 17.0, s.r > 0.004 ? 4 : 2, 0.62);
      float edge = 1.0 - smoothstep(0.25, 0.85, s.r);
      float dust = saturate(s.r + (n1 * 0.62 - 0.02) * smoothstep(0.06, 0.3, s.r) * edge);
      dust *= dust * (3.0 - 2.0 * dust);
      float gas = max(s.g * (1.0 + n1 * 0.22), 0.0);
      if (gas > 0.003) {
        /* streamers lifting off the lit crests, drawn out along the wind and moving fastest */
        vec3 w = p - downwind * uFlowT * 0.034 + eddy * 2.5;
        w -= downwind * dot(w, downwind) * 0.72;
        float stream = noise(w * 13.0) + noise(w * 29.0 + 5.0) * 0.5;
        gas *= max(1.0 + stream * 1.25 * (1.0 - smoothstep(0.1, 0.4, s.r)), 0.1);
      }
      /* denser hearts, so the towers keep dark cores behind their burning skins */
      float sigma = dust * (30.0 + 14.0 * smoothstep(0.45, 0.9, s.r)) + gas * 0.55;

      vec3 toL = L1 - p;
      float r1 = dot(toL, toL);
      float key = s.b * 3.6 / (0.9 + r1);
      float c = dot(md, toL * inversesqrt(r1));
      float phase = 0.34 + 3.4 * hg(c, 0.6) + 1.2 * hg(c, -0.3);
      vec3 toI = L3 - p;
      float r3 = dot(toI, toI);
      float inner = s.a / (0.16 + r3 * 1.5);
      float openness = 1.0 - smoothstep(0.02, 0.5, s.r);

      float face = s.r > 0.012 ? saturate((s.r - textureLod(uVol, (p + vec3(-0.5, 0.25, 0.85) * 0.07) / EXT * 0.5 + 0.5, 0.0).r) * 3.2) : 0.0;
      vec3 lit = uKey * key * phase + uInner * inner * 0.5 + uBackA * (0.2 * face + 0.03 * openness) + uDustA * face * 0.085 + uBackB * 0.012;
      vec3 tone = uDustA * mix(vec3(0.62, 0.66, 0.8), vec3(1.12, 1.0, 0.86), saturate(0.5 + noise(p * 2.3) * 1.5 + n1));
      vec3 scatter = tone * lit * dust * 23.0;
      /* ionisation fronts: skins that see the star directly burn bright */
      float front = smoothstep(0.015, 0.12, s.r + n1 * 0.12 * smoothstep(0.0, 0.07, s.r)) * (1.0 - smoothstep(0.16, 0.55, s.r)) * smoothstep(0.003, 0.03, s.r);
      float crisp = saturate(0.55 + noise(p * 9.0 + n1 * 2.0) * 1.3);
      vec3 emit = uRim * front * key * s.b * s.b * 19.0 * crisp * crisp;
      /* the thinnest outermost skin, facing the star, burns as a fine bright edge */
      float hair = smoothstep(0.015, 0.05, s.r + n1 * 0.05) * (1.0 - smoothstep(0.07, 0.17, s.r + n1 * 0.08));
      emit += mix(uRim, vec3(1.0, 0.9, 0.78), 0.5) * hair * face * key * s.b * s.b * 26.0;
      emit += uRim * front * inner * 2.4;
      float ion = saturate(key * 1.35);
      emit += mix(uGasFar, uGasNear, ion) * gas * (0.12 + 2.2 * key + 0.25 * inner);
      emit += uInner * gas * inner * 0.8;

      float a = exp(-sigma * stepLen);
      vec3 src = (scatter + emit) / max(sigma, 1e-3);
      /* emission survives where there is almost nothing to absorb it */
      col += trans * (sigma > 0.05 ? src * (1.0 - a) : (scatter + emit) * stepLen);
      float w = trans * (1.0 - a);
      wsum += w; dsum += w * t;
      trans *= a;
      t += stepLen;
    }
  }
  if (trans > 0.02) col += backdrop(d) * trans;
  for (int k = 0; k < 14; k++) {
    if (starT[k] <= 0.0) continue;
    float v = starV[k] < 0.0 ? trans : starV[k];
    vec3 rel = uStars[k].xyz - mo;
    float miss = length(rel - md * starT[k]);
    float ang = miss / starT[k];
    float size = uStars[k].w;
    float core = exp(-ang * ang / (uPix * uPix * 1.6));
    float halo = 0.016 * exp(-ang / (0.0045 + size * 0.004)) + 0.0014 * exp(-ang / 0.03) + 0.00014 / (0.004 + ang * ang * 40.0) * 0.02;
    vec3 sx = normalize(cross(rel, vec3(0.0, 1.0, 0.0))), sy = normalize(cross(sx, rel));
    vec3 off = md - normalize(rel);
    vec2 q = vec2(dot(off, sx), dot(off, sy));
    float spikes = 0.0;
    if (size > 0.8) for (int j = 0; j < 3; j++) {
      float an = float(j) * 1.0472 + 0.35;
      vec2 ax = vec2(cos(an), sin(an));
      float across = abs(q.x * ax.y - q.y * ax.x), alongS = abs(dot(q, ax));
      spikes += exp(-across / (uPix * 0.7)) * exp(-alongS / (0.012 * size)) * 0.045;
    }
    col += uStarCol[k] * size * (core * 5.0 + halo * 3.0 + spikes) * (0.06 + 0.94 * v) * 1.5;
  }
  fragColor = vec4(col, wsum > 0.08 ? dsum / wsum : FAR);
}`;

const LOOKS = [
  { dust: [0.5, 0.24, 0.115], key: [1.0, 0.86, 0.68], rim: [1.0, 0.5, 0.19], inner: [1.0, 0.36, 0.1], gasNear: [0.16, 0.42, 0.56], gasFar: [0.17, 0.055, 0.03], backA: [0.012, 0.05, 0.12], backB: [0.04, 0.02, 0.028] },
  { dust: [0.34, 0.25, 0.14], key: [0.86, 0.95, 1.0], rim: [0.95, 0.68, 0.3], inner: [0.9, 0.5, 0.16], gasNear: [0.14, 0.46, 0.36], gasFar: [0.13, 0.08, 0.025], backA: [0.012, 0.07, 0.07], backB: [0.035, 0.032, 0.012] },
  { dust: [0.36, 0.13, 0.13], key: [0.92, 0.9, 1.0], rim: [1.0, 0.3, 0.2], inner: [1.0, 0.4, 0.42], gasNear: [0.18, 0.4, 0.5], gasFar: [0.2, 0.025, 0.05], backA: [0.016, 0.04, 0.085], backB: [0.075, 0.01, 0.024] },
  { dust: [0.2, 0.17, 0.3], key: [0.8, 0.9, 1.0], rim: [0.46, 0.55, 1.0], inner: [1.0, 0.6, 0.3], gasNear: [0.2, 0.34, 0.65], gasFar: [0.085, 0.03, 0.12], backA: [0.012, 0.025, 0.085], backB: [0.034, 0.012, 0.05] },
];

export class Nebula extends Scene {
  constructor(engine, seed) {
    super(engine, seed);
    this.main = engine.program('nebula', FS);
    this.densProgram = engine.program('nebuladensity', DENSITY_FS);
    this.lightProgram = engine.program('nebulalight', LIGHT_FS);
    const r = rng(seed + 511);
    this.look = LOOKS[seed % 4];
    this.mirror = seed === 0 ? 1 : r() < 0.5 ? -1 : 1;
    const pillars = [
      [[-1.05, -1.8, -0.35, 0.46], [-0.34, 0.78, 0.0, 0.1]],
      [[-0.55, -0.75, -0.2, 0.2], [-0.02, 0.12, 0.34, 0.052]],
      [[0.28, -1.8, -0.85, 0.36], [0.78, 0.2, -0.55, 0.075]],
      [[2.05, -1.8, 0.05, 0.4], [1.12, -0.55, 0.72, 0.045]],
      [[-2.35, -1.8, -1.7, 0.62], [-1.42, 1.02, -1.85, 0.17]],
      [[1.95, -1.9, 2.15, 0.3], [1.38, -0.42, 2.02, 0.07]],
      [[2.5, -1.8, -1.9, 0.5], [2.05, 0.35, -2.2, 0.13]],
    ];
    this.pa = new Float32Array(28);
    this.pb = new Float32Array(28);
    pillars.forEach(([a, b], i) => {
      const j = () => (seed === 0 ? 0 : (r() - 0.5) * 0.34);
      this.pa.set([a[0] + j(), a[1], a[2] + j(), a[3]], i * 4);
      this.pb.set([b[0] + j(), b[1] + j(), b[2] + j(), b[3]], i * 4);
    });
    this.stars = new Float32Array(56);
    this.starCol = new Float32Array(42);
    const fixed = [
      [...L1, 1.7, [0.92, 0.95, 1.0]],
      [...L3, 0.55, [1.0, 0.72, 0.45]],
      [1.9, 1.25, -0.9, 1.0, [0.7, 0.82, 1.0]],
      [0.95, 1.5, -1.5, 0.5, [0.75, 0.85, 1.0]],
      [-2.1, 1.55, -0.4, 0.9, [1.0, 0.8, 0.6]],
      [-0.7, -0.05, -2.3, 0.22, [1.0, 0.6, 0.35]],
    ];
    for (let i = 0; i < 14; i++) {
      const s = fixed[i] ?? [(r() - 0.5) * 5.2, (r() - 0.35) * 2.6, -2.8 + r() * 3.6, 0.07 + r() * r() * 0.3, r() < 0.6 ? [0.72, 0.84, 1.0] : [1.0, 0.74, 0.5]];
      this.stars.set(s.slice(0, 4), i * 4);
      this.starCol.set(s[4], i * 3);
    }
  }

  *bake() {
    const e = this.e;
    const n = 256;
    const dens = yield* bake3D(e, this.densProgram, n, { uSeed: (this.seed % 11) * 1.7 + 0.3, uPA: this.pa, uPB: this.pb }, { format: 'rgba16f', perStep: 2 });
    this.vol = this.own(yield* bake3D(e, this.lightProgram, n, { uDens: dens }, { format: 'rgba16f', perStep: 3 }));
    e.gl.deleteTexture(dens.tex);
    this.skyTex = yield* this.sky({ pole: normalize([0.35, 0.55, 0.76]), core: normalize([0.2, 0.35, -0.9]), seed: 71 + this.seed });
  }

  view(u) {
    const m = this.mirror;
    const g = glide(u, 0.7);
    const flip = (p) => [p[0] * m, p[1], p[2]];
    const pos = mix3([1.02, 1.18, 3.55], [0.34, -0.2, 1.62], g);
    pos[0] += Math.sin(g * Math.PI) * 0.18;
    const look = mix3([-0.16, 0.14, -0.35], [-0.3, 0.06, -1.1], glide(u, 0.4));
    return {
      pos: flip(pos),
      look: flip(look),
      roll: m * mix(-0.05, 0.035, g),
      fov: mix(48, 55, g),
      exposure: mix(1.08, 1.02, smooth(0.4, 1, u)),
      contrast: 0.26,
      bloom: 0.085,
      saturation: 0.98,
      float: 0.0014,
    };
  }

  uniforms(f) {
    const l = this.look;
    const stars = new Float32Array(this.stars);
    return {
      uVol: this.vol,
      uMirror: this.mirror,
      uDustA: l.dust,
      uKey: l.key,
      uRim: l.rim,
      uInner: l.inner,
      uGasNear: l.gasNear,
      uGasFar: l.gasFar,
      uBackA: l.backA,
      uBackB: l.backB,
      uStars: stars,
      uStarCol: this.starCol,
      uFlowT: f.shot.u * 56,
      uSky: this.skyTex,
      uSkyGain: 0.5,
      uStarGain: 1.05,
    };
  }
}
