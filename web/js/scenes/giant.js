/** The storm deep: skimming a gas giant's weather, then falling away from it. */
import { HEAD, NOISE, VIEW, SKY } from '../engine/glsl.js';
import { Scene } from './base.js';
import { GAS_GLSL, bakeFlow, bandTexture, gasLook } from './gas.js';
import { add, scale, normalize, cross, mix, mix3, smooth, logMix, glide, rng } from '../engine/math.js';

const FS = `${HEAD}${NOISE}${VIEW}${SKY}${GAS_GLSL}
uniform vec3 uSun;
uniform vec3 uSunColor;
uniform vec4 uMoon;
uniform vec3 uExt;
uniform vec3 uHaze;

float moonShadow(vec3 p) {
  vec3 m = uMoon.xyz - p;
  float b = dot(m, uSun);
  if (b <= 0.0) return 1.0;
  float d = length(m - uSun * b);
  return mix(0.04, 1.0, smoothstep(uMoon.w * 0.82, uMoon.w * 1.22, d));
}
/* thin high ice haze floating above the deck: parallax and cast shadows */
float cirrus(vec3 n, float foot) {
  vec4 f = textureLod(uFlow, n, max(log2(foot * uFlowSize / 1.571), 0.0));
  vec3 q = normalize(n + f.xyz * 0.82);
  float a = fbmLod(q * vec3(11.0, 34.0, 11.0) + 5.0, foot * 34.0, 6, 0.6);
  float b = fbmLod(q * vec3(60.0, 160.0, 60.0) + a * 4.0, foot * 160.0, 4, 0.55);
  float soft = smoothstep(-0.05, 0.75, a + b * 0.45);
  return soft * soft;
}
vec3 deck(vec3 p, vec3 d, float t) {
  vec3 n = normalize(p);
  float mu = max(dot(n, -d), 0.001);
  float foot = uPix * t / max(mu, 0.18);
  float h0, h1;
  vec3 albedo = gasAlbedo(n, foot, h0);
  float mu0 = dot(n, uSun);
  vec3 flat_ = uSun - n * mu0;
  vec3 toSun = flat_ / max(length(flat_), 1e-4);
  float reach = max(0.0022, foot * 2.4);
  gasAlbedo(normalize(n + toSun * reach), foot, h1);
  float slope = clamp((h1 - h0) * 1.25 / (max(mu0, 0.0) * 2.4 + 0.5), -0.32, 0.4);
  float relief = 1.0 - slope;
  float day = max(mu0 + 0.05, 0.0) / 1.05;
  float diff = day * (0.45 + 0.55 * pow(mu, 0.35)) * smoothstep(-0.05, 0.26, mu0);
  vec3 sunT = exp(-uExt * 0.05 / (max(mu0, 0.0) + 0.085));
  float shade = moonShadow(p);
  float high = cirrus(normalize(n + toSun * 0.006 / (max(mu0, 0.0) + 0.22)), foot);
  float limb = 0.55 + 0.45 * smoothstep(0.0, 0.55, mu);
  vec3 col = albedo * uSunColor * sunT * diff * relief * limb * (1.0 - 0.42 * high) * shade * 2.0;
  col += albedo * vec3(0.045, 0.065, 0.12) * 0.01;
  /* lightning, deep in the night side storms */
  float night = smoothstep(0.02, -0.18, mu0);
  if (night > 0.0) {
    vec3 cell = floor(n * 23.0);
    float beat = floor(uTime * 3.0 + hash13(cell) * 40.0);
    float strike = step(0.993, hash13(cell + beat * 0.137));
    float spot = exp(-dot(fract(n * 23.0) - 0.5, fract(n * 23.0) - 0.5) * 34.0);
    col += vec3(0.45, 0.55, 1.0) * strike * spot * night * (0.3 + saturate(h0 + 0.4)) * 0.35 * (0.5 + 0.5 * sin(uTime * 41.0));
  }
  return col;
}
void main() {
  vec3 o = uCamPos;
  vec3 d = viewRay();
  vec3 col = skyColor(d);
  float depth = FAR;
  vec2 ph = sphereHit(o, d, 1.0);
  float tp = ph.x > 0.0 ? ph.x : -1.0;
  if (tp > 0.0) { col = deck(o + d * tp, d, tp); depth = tp; }

  /* cirrus layer */
  vec2 ch = sphereHit(o, d, 1.0055);
  float tc = ch.x > 0.0 ? ch.x : -1.0;
  if (tc > 0.0) {
    vec3 p = o + d * tc, n = normalize(p);
    float mu = max(abs(dot(n, d)), 0.001);
    float cover = cirrus(n, uPix * tc / max(mu, 0.2));
    float alpha = saturate(cover * 0.28 / (mu + 0.3)) * smoothstep(0.0, 0.3, mu);
    float mu0 = dot(n, uSun);
    vec3 sunT = exp(-uExt * 0.03 / (max(mu0, 0.0) + 0.085));
    vec3 lit = vec3(0.78, 0.74, 0.68) * uSunColor * sunT * smoothstep(-0.09, 0.3, mu0) * max(mu0 + 0.12, 0.0) * 2.0 * moonShadow(p);
    col = mix(col, lit, alpha);
  }

  /* gas above the clouds */
  vec2 shell = sphereHit(o, d, 1.045);
  if (shell.y > 0.0) {
    float a = max(shell.x, 0.0);
    float b = tp > 0.0 ? tp : shell.y;
    const int N = 22;
    float ds = (b - a) / float(N), j = jitterNoise();
    float od = 0.0;
    vec3 sum = vec3(0.0);
    for (int i = 0; i < N; i++) {
      vec3 q = o + d * (a + (float(i) + j) * ds);
      float r = length(q);
      float dens = exp(-max(r - 1.0, 0.0) / 0.0072);
      float mus = dot(q / r, uSun);
      float hor = -sqrt(max(1.0 - 1.0 / (r * r), 0.0));
      float vis = smoothstep(hor - 0.02, hor + 0.05, mus) * moonShadow(q);
      vec3 sunT = exp(-uExt * dens / (max(mus - hor, 0.0) + 0.12) * 0.032);
      od += dens * ds;
      sum += dens * ds * vis * sunT * exp(-uExt * od * 0.75);
    }
    float c = dot(d, uSun);
    vec3 light = sum * (uExt * 0.06 * (1.0 + c * c) + uHaze * hg(c, 0.74) * 0.7) * uSunColor * 7.5;
    col = col * exp(-uExt * od * 0.75) + light;
  }

  /* the small witness */
  vec2 mh = sphereHit(o - uMoon.xyz, d, uMoon.w);
  if (mh.x > 0.0 && mh.x < depth) {
    vec3 n = normalize(o + d * mh.x - uMoon.xyz);
    vec3 m = normalize(n + (noise3(n * 8.0) * 0.5 + noise3(n * 21.0) * 0.35) * 0.4);
    float cr = worley(n * 6.0) * 0.6 + worley(n * 15.0) * 0.5;
    vec3 albedo = vec3(0.24, 0.22, 0.2) * (0.4 + cr * 0.75 + fbm(n * 3.0, 4) * 0.8);
    float diff = max(dot(m, uSun), 0.0) * smoothstep(-0.03, 0.1, dot(n, uSun));
    float shine = max(dot(n, -normalize(uMoon.xyz)), 0.0) * saturate(dot(normalize(uMoon.xyz), uSun) + 0.4);
    col = albedo * uSunColor * (diff * 2.0 + shine * 0.07);
    depth = mh.x;
  }
  float ang = atan(length(cross(d, uSun)), dot(d, uSun));
  if (tp < 0.0) col += uSunColor * ((1.0 - smoothstep(0.004 - uPix, 0.004 + uPix, ang)) * 500.0 + 2.0 * exp(-ang / 0.01) + 0.06 * exp(-ang / 0.09));
  fragColor = vec4(col, depth);
}`;

const ll = (lat, lon) => {
  const a = (lat * Math.PI) / 180;
  const o = (lon * Math.PI) / 180;
  return [Math.cos(a) * Math.sin(o), Math.sin(a), Math.cos(a) * Math.cos(o)];
};

export class Giant extends Scene {
  constructor(engine, seed) {
    super(engine, seed);
    this.main = engine.program('giant', FS);
    this.palette = ['tempest', 'jupiter', 'dusk', 'glacier'][seed % 4];
    const r = rng(seed + 77);
    this.mirror = seed === 0 ? 1 : r() < 0.5 ? -1 : 1;
  }

  *bake() {
    const e = this.e;
    this.flowSize = 2048;
    this.flow = this.own(yield* bakeFlow(e, this.palette, this.seed, this.flowSize));
    this.bands = this.own(bandTexture(e.gl, this.palette, this.seed));
    this.skyTex = yield* this.sky({ pole: normalize([0.5, 0.75, -0.45]), core: normalize([-0.7, 0.1, -0.7]), seed: 23 + this.seed });
  }

  view(u) {
    const m = this.mirror;
    const travel = glide(u, 0.75);
    const lat = mix(-26, -15.5, travel);
    const lon = mix(17, 50, travel);
    const away = smooth(0.34, 1.0, u);
    const alt = logMix(0.074, 0.043, smooth(0, 0.34, u)) * Math.pow(5.4 / 0.043, away * away * (1.6 - 0.6 * away));
    const turn = smooth(0.38, 0.9, u);
    const radial = ll(mix(lat, -4, turn), mix(lon, 42, turn));
    const pos = scale(radial, 1 + alt);
    const aheadSurface = ll(lat + 6.5, lon + 15);
    const eyeAt = ll(-16.5, 42.5);
    const ahead = scale(normalize(mix3(aheadSurface, eyeAt, smooth(0.04, 0.34, u))), 1.004);
    const f = normalize(scale(radial, -1));
    const right = normalize(cross(f, [0, 1, 0]));
    const offset = scale(right, -0.55 * m);
    const k = smooth(0.47, 0.88, u);
    return {
      pos,
      look: mix3(ahead, offset, k),
      up: normalize(mix3(radial, [-0.18 * m, 1, 0], k)),
      roll: mix(-0.1 * m, 0, k),
      fov: mix(52, 36, smooth(0.35, 0.95, u)),
      exposure: mix(1.0, 1.08, k),
      bloom: 0.05,
      float: 0.0012,
    };
  }

  uniforms(f) {
    const sun = normalize([0.97, 0.19, -0.04]);
    const target = normalize([0.66, -0.03, 0.75]);
    const t = f.time;
    const moon = add(scale(target, 1.0), scale(sun, 0.62));
    const along = normalize(cross(sun, [0, 1, 0]));
    const p = add(moon, scale(along, 0.0022 * (t - 40)));
    return {
      uSun: sun,
      uSunColor: [1.0, 0.95, 0.88],
      uMoon: [p[0], p[1], p[2], 0.027 * smooth(0.42, 0.55, f.shot.u)],
      uExt: [1.7, 3.0, 5.6],
      uHaze: [1.0, 0.8, 0.6],
      uFlow: this.flow,
      uBands: this.bands,
      uFlowSize: this.flowSize,
      uCyclone: [...ll(-16.5, 42.5), 0.105],
      ...gasLook(this.palette),
      uSky: this.skyTex,
      uSkyGain: 0.55,
      uStarGain: 0.7,
    };
  }
}
