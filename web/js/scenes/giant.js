/**
 * The storm deep: skimming a gas giant's weather, then falling away from it. Under
 * the flight path lie Jupiter's own clouds as NASA's Juno photographed them
 * (PIA21972, PIA21984), inside weather that is generated everywhere else.
 */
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
uniform sampler2D uJunoA;
uniform sampler2D uJunoB;
uniform mat3 uPatchA;
uniform mat3 uPatchB;
uniform float uTrue;
uniform float uShow;
uniform sampler2D uGlobe;
uniform float uFar;
const vec3 LUMA = vec3(0.3, 0.55, 0.15);

/* Cassini's map of all of Jupiter, turned so the great red vortex stands on this storm's eye */
vec3 globe(vec3 n, float foot) {
  vec2 swirl = noise3(n * 21.0 + uTime * 0.006).xy * 0.0022 + noise3(n * 67.0).xy * 0.0008;
  float lat = degrees(asin(clamp(n.y, -1.0, 1.0))), lon = degrees(atan(n.x, n.z));
  vec2 uv = vec2(0.364 + (lon - 42.5) / 360.0, clamp(0.604 - (lat + 16.5) / 180.0, 0.002, 0.998)) + swirl;
  float lod = max(log2(foot / TAU * 3600.0), 0.0);
  vec3 c = textureLod(uGlobe, uv, lod).rgb;
  /* a second reading, much finer, keeps broad bands from lying flat */
  vec3 fine = textureLod(uGlobe, uv * vec2(7.0, 5.0) + 0.37, lod + 2.6).rgb;
  c *= clamp(1.0 + (dot(fine, LUMA) - dot(textureLod(uGlobe, uv * vec2(7.0, 5.0) + 0.37, lod + 6.0).rgb, LUMA)) * 0.55, 0.75, 1.3);
  float l = dot(c, LUMA);
  c = max(mix(vec3(l), c, 1.22), 0.0);
  /* under a bluer sky than Jupiter's, in keeping with what was seen up close */
  c = mix(c, l * vec3(0.74, 0.93, 1.24), 0.3 * uTrue);
  return pow(c, vec3(1.18)) * 0.9;
}

/* a photograph laid flat against the planet: rgb its colour, a how much of it applies here */
vec4 patchAt(sampler2D tex, mat3 frame, vec2 half_, vec3 n, float foot, vec2 swirl) {
  vec3 q = transpose(frame) * n;
  if (q.z < 0.6) return vec4(0.0);
  vec2 p = q.xy / q.z / half_;
  vec2 edge = p + noise3(n * 17.0).xy * 0.2;
  float w = smoothstep(1.0, 0.62, length(edge * vec2(0.92, 0.96)));
  w *= smoothstep(1.0, 0.9, max(abs(p.x), abs(p.y)));
  if (w <= 0.0) return vec4(0.0);
  vec2 uv = vec2(0.5 + 0.5 * p.x, 0.5 - 0.5 * p.y) + swirl;
  float wanted = log2(foot / (2.0 * half_.x) * float(textureSize(tex, 0).x));
  float lod = max(wanted, 0.0);
  vec3 c = textureLod(tex, uv, lod).rgb;
  /* closer than the photograph resolves, its own cloud forms recur at a smaller scale */
  float near_ = saturate(0.4 - wanted * 0.8);
  if (near_ > 0.0) {
    vec2 uv2 = mat2(0.8, 0.6, -0.6, 0.8) * uv * 4.3 + vec2(0.37, 0.61) + swirl * 6.0;
    float l2 = max(wanted + 2.1, 0.0);
    float low = dot(textureLod(tex, uv2, l2 + 3.5).rgb, vec3(0.3, 0.55, 0.15));
    float high = dot(textureLod(tex, uv2, l2).rgb, vec3(0.3, 0.55, 0.15)) - low;
    c *= 1.0 + clamp(high / (low + 0.015), -0.55, 0.6) * 0.62 * near_;
  }
  return vec4(c, w);
}
vec4 juno(vec3 n, float foot) {
  vec2 swirl = (noise3(n * 55.0 + uTime * 0.018).xy * 0.0022 + noise3(n * 160.0 - uTime * 0.03).xy * 0.0007);
  vec4 a = patchAt(uJunoA, uPatchA, vec2(0.34, 0.289), n, foot, swirl);
  vec4 b = patchAt(uJunoB, uPatchB, vec2(0.3, 0.167), n, foot, swirl);
  float w = max(a.a, b.a);
  if (w <= 0.0) return vec4(0.0);
  float share = a.a / max(a.a + b.a * (1.0 - a.a * 0.8), 1e-4);
  return vec4(mix(b.rgb, a.rgb, share), w * uShow);
}

float moonShadow(vec3 p) {
  vec3 m = uMoon.xyz - p;
  float b = dot(m, uSun);
  if (b <= 0.0) return 1.0;
  float d = length(m - uSun * b);
  return mix(0.14, 1.0, smoothstep(uMoon.w * 0.72, uMoon.w * 1.18, d));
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
  if (uFar > 0.0) {
    vec3 g = globe(n, foot);
    albedo = mix(albedo, g, uFar);
    h0 = mix(h0, dot(g, LUMA) * 0.5, uFar);
    h1 = mix(h1, dot(globe(normalize(n + toSun * reach), foot), LUMA) * 0.5, uFar);
  }
  vec4 real = juno(n, foot);
  if (real.a > 0.0) {
    const vec3 L = vec3(0.3, 0.55, 0.15);
    float seen = dot(real.rgb, L);
    /* its own colours in Jupiter's blue weather, only its forms on other worlds */
    vec3 toned = mix(albedo / max(dot(albedo, L), 0.02) * seen, real.rgb, uTrue) * 1.75 + 0.004;
    /* the faintest grain, for where even the repeated forms run out */
    toned *= 1.0 + fbmLod(n * 900.0, foot * 900.0, 3, 0.6) * 0.16;
    albedo = mix(albedo, toned, real.a);
    float sunward = dot(juno(normalize(n + toSun * reach), foot).rgb, L);
    /* relief comes from the picture alone, or unseen weather prints hairlines through it */
    h0 = mix(h0, sqrt(seen) * 0.72, real.a);
    h1 = mix(h1, sqrt(sunward) * 0.72, real.a);
  }
  float slope = clamp((h1 - h0) * 1.25 / (max(mu0, 0.0) * 2.4 + 0.5), -0.32, 0.4);
  float relief = 1.0 - slope;
  float day = max(mu0 + 0.05, 0.0) / 1.05;
  float diff = day * (0.45 + 0.55 * pow(mu, 0.35)) * smoothstep(-0.05, 0.26, mu0);
  vec3 sunT = exp(-uExt * 0.05 / (max(mu0, 0.0) + 0.085));
  float shade = moonShadow(p);
  float limb = 0.55 + 0.45 * smoothstep(0.0, 0.55, mu);
  vec3 col = albedo * uSunColor * sunT * diff * relief * mix(limb, 1.0, uFar * 0.65) * shade * 2.0;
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
      float dens = exp(-max(r - 1.0, 0.0) / mix(0.0072, 0.0058, uFar));
      float mus = dot(q / r, uSun);
      float hor = -sqrt(max(1.0 - 1.0 / (r * r), 0.0));
      float vis = smoothstep(hor - 0.02, hor + 0.05, mus) * moonShadow(q);
      vec3 sunT = exp(-uExt * dens / (max(mus - hor, 0.0) + 0.12) * 0.032);
      od += dens * ds;
      sum += dens * ds * vis * sunT * exp(-uExt * od * 0.75);
    }
    float c = dot(d, uSun);
    vec3 light = sum * (uExt * 0.06 * (1.0 + c * c) + uHaze * hg(c, 0.74) * 0.7) * uSunColor * mix(6.3, 3.4, uFar);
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

/* columns: east, north and outward at a latitude and longitude, turned by a heading */
function facing(lat, lon, turn) {
  const out = ll(lat, lon);
  const east = normalize(cross([0, 1, 0], out));
  const north = cross(out, east);
  const a = (turn * Math.PI) / 180;
  const x = add(scale(east, Math.cos(a)), scale(north, Math.sin(a)));
  return [...x, ...cross(out, x), ...out];
}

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
    this.junoA = this.own(e.assets.texture('juno_blues.jpg', { wrap: 'mirror' }));
    yield;
    this.junoB = this.own(e.assets.texture('juno_storms.jpg', { wrap: 'mirror' }));
    yield;
    this.globe = this.own(yield* e.assets.upload('jupiter_global.jpg', { wrap: 'repeat' }));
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
    const alt = logMix(0.115, 0.074, smooth(0, 0.34, u)) * Math.pow(5.4 / 0.074, away * away * (1.6 - 0.6 * away));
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
      uJunoA: this.junoA,
      uJunoB: this.junoB,
      /* the great dark vortex of the first picture sits on this storm's eye */
      uPatchA: facing(-11.4, 43.0, 0),
      uPatchB: facing(-27.0, 17.0, 24),
      uTrue: this.palette === 'tempest' ? 1.0 : 0.3,
      uGlobe: this.globe,
      uFar: smooth(0.5, 0.74, f.shot.u),
      /* the photographs are local: they melt into the global weather as we fall away */
      uShow: 1 - smooth(0.56, 0.8, f.shot.u),
      uMoon: [p[0], p[1], p[2], 0.021 * smooth(0.42, 0.55, f.shot.u)],
      uExt: [1.7, 3.0, 5.6],
      uHaze: [1.0, 0.8, 0.6],
      uFlow: this.flow,
      uBands: this.bands,
      uFlowSize: this.flowSize,
      uCyclone: [...ll(-16.5, 42.5), 0.105],
      ...gasLook(this.palette),
      uSky: this.skyTex,
      /* beside a sunlit world the stars all but go out */
      uSkyGain: mix(0.5, 0.12, smooth(0.45, 0.8, f.shot.u)),
      uStarGain: mix(0.55, 0.15, smooth(0.45, 0.8, f.shot.u)),
    };
  }
}
