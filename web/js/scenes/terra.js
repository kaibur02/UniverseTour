/** First light: a low orbit over an ocean world as its sun clears the horizon. */
import { HEAD, NOISE, GNOISE, CUBE_DIR, VIEW, SKY } from '../engine/glsl.js';
import { bakeCube } from '../engine/bake.js';
import { Scene } from './base.js';
import { bakeFlow } from './gas.js';
import { dirFrom, scale, normalize, dot, cross, add, mix, smooth, glide, clamp, rng } from '../engine/math.js';

const HR = 0.0027;
const HM = 0.0011;
const BR = [17.0, 40.0, 98.0];
const BM = 21.0;
const BO = [6.5, 18.0, 0.8];
const ALT = 0.064;

const SURF_FS = `${HEAD}${GNOISE}${CUBE_DIR}
uniform float uSeed;
float ridge(vec3 p) {
  float a = 0.5, s = 0.0, w = 1.0;
  for (int i = 0; i < 7; i++) {
    float v = 1.0 - abs(gnoise(p)); v *= v;
    s += a * v * w; w = saturate(v * 1.7); p = OCT * p * 2.06; a *= 0.52;
  }
  return s;
}
void main() {
  vec3 n = faceDir();
  vec3 s = n + uSeed * 3.17;
  vec3 warp = vec3(gfbm(s * 2.1, 5), gfbm(s * 2.1 + 31.0, 5), gfbm(s * 2.1 + 67.0, 5));
  float cont = gfbm(s * 1.45 + warp * 1.25, 8) + gfbm(s * 5.0 + warp * 2.0, 6) * 0.28 - 0.035;
  float belt = smoothstep(0.05, 0.45, gfbm(s * 2.4 + warp * 1.6 + 7.0, 4));
  float mount = ridge(s * 9.0 + warp * 3.0);
  float elev = cont + belt * smoothstep(-0.02, 0.1, cont) * (mount - 0.25) * 0.5;
  float moist = gfbm(s * 3.3 + warp * 2.6 + 13.0, 6);
  float detail = gfbm(s * 34.0 + warp * 8.0, 6);
  fragColor = vec4(elev, moist, belt, detail);
}`;

const FS = `${HEAD}${NOISE}${VIEW}${SKY}
uniform samplerCube uSurf;
uniform samplerCube uFlow;
uniform float uFlowSize;
uniform float uSurfSize;
uniform vec3 uSun;
uniform vec3 uSunVis;
uniform vec3 uLand;
uniform vec3 uVeg;
uniform vec3 uSea;
uniform float uSpin;
const float HR = ${HR};
const float HM = ${HM};
const vec3 BR = vec3(${BR.join(', ')});
const float BM = ${BM.toFixed(1)};
const vec3 BO = vec3(${BO.join(', ')});
const float TOP = 1.028;
const float SUNI = 7.0;

float chapman(float x, float mu) {
  float c = sqrt(1.5707963 * x);
  if (mu >= 0.0) return c / ((c - 1.0) * mu + 1.0);
  float x0 = sqrt(max(1.0 - mu * mu, 0.0)) * x;
  float c0 = sqrt(1.5707963 * x0);
  return 2.0 * c0 * exp(min(x - x0, 60.0)) - c / ((c - 1.0) * -mu + 1.0);
}
vec3 sunLight(vec3 p, vec3 s) {
  float r = length(p);
  float mu = dot(p, s) / r;
  float vis = 1.0;
  if (mu < 0.0) vis = smoothstep(0.9994, 1.0016, r * sqrt(max(1.0 - mu * mu, 0.0)));
  float h = max(r - 1.0, 0.0);
  float dr = HR * exp(-h / HR) * chapman(r / HR, mu);
  float dm = HM * exp(-h / HM) * chapman(r / HM, mu);
  return exp(-(BR * dr + BM * 1.1 * dm + BO * dr * 0.12)) * vis;
}
vec3 spinY(vec3 p) { float c = cos(uSpin), s = sin(uSpin); return vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z); }

float cloudAt(vec3 n, float foot, out float thick) {
  vec4 f = textureLod(uFlow, n, max(log2(foot * uFlowSize / 1.571), 0.0));
  vec3 q = normalize(n + f.xyz);
  vec3 loose = normalize(n + f.xyz * 0.45);
  float big = fbmLod(q * vec3(3.2, 5.4, 3.2), foot * 5.4, 5, 0.55);
  float mid = fbmLod(q * vec3(13.0, 21.0, 13.0) + big * 3.0, foot * 21.0, 5, 0.6);
  float fine = fbmLod(loose * 95.0 + mid * 3.0, foot * 95.0, 5, 0.62);
  float puff = 0.0;
  float k = 1.0 - smoothstep(0.2, 0.6, foot * 240.0), k2 = 1.0 - smoothstep(0.2, 0.6, foot * 760.0);
  if (k > 0.0) puff += k * (0.55 - worley(loose * 240.0 + noise3(loose * 150.0) * 0.9)) * 0.55;
  if (k2 > 0.0) puff += k2 * (0.55 - worley(loose * 760.0 + noise3(loose * 480.0) * 0.8)) * 0.3;
  float systems = fbmLod(q * vec3(1.5, 2.1, 1.5) + 11.0, foot * 2.1, 3, 0.6);
  float field = big * 1.05 + mid * 0.62 + saturate(f.w) * 0.46 + systems * 1.0 - 0.1;
  float body = smoothstep(-0.02, 0.42, field + fine * 0.62 + puff * 0.5);
  thick = body * saturate(0.55 + fine * 1.5 + puff * 1.2 + field);
  float veil = smoothstep(0.0, 0.4, mid + big * 0.5) * 0.16;
  return saturate(body * body * 1.1 + veil);
}

vec3 ground(vec3 p, vec3 d, float t) {
  vec3 n = normalize(p);
  vec3 m = spinY(n);
  float mu = max(dot(n, -d), 0.001);
  float foot = uPix * t / max(mu, 0.15);
  float lod = max(log2(foot * uSurfSize / 1.571), 0.0);
  vec4 s = textureLod(uSurf, m, lod);
  float fine = fbmLod(m * 420.0, foot * 420.0, 5, 0.58);
  float elev = s.r + fine * 0.022 + s.a * 0.012;
  float mu0 = dot(n, uSun);
  vec3 flat_ = uSun - n * mu0;
  vec3 toSun = flat_ / max(length(flat_), 1e-4);
  float land = smoothstep(-0.003, 0.003, elev);
  vec3 sun = sunLight(n * 1.0004, uSun);
  vec3 sky = vec3(0.03, 0.064, 0.145) * smoothstep(-0.24, 0.25, mu0) + vec3(0.0052, 0.0082, 0.0155);
  vec3 col;
  float shadowThick;
  float shade = cloudAt(spinY(normalize(n + toSun * 0.0042 / (max(mu0, 0.0) + 0.085))), foot * 1.5, shadowThick);
  float lightCut = 1.0 - shade * 0.85;
  if (land > 0.0) {
    float step_ = max(foot * 1.5, 0.0012);
    vec4 s2 = textureLod(uSurf, spinY(normalize(n + toSun * step_)), lod);
    float e2 = s2.r + s2.a * 0.012 + fbmLod(spinY(normalize(n + toSun * step_)) * 420.0, foot * 420.0, 5, 0.58) * 0.022;
    float slope = (e2 - elev) * 0.011 / step_;
    float relief = max(mu0 - slope * 0.75, 0.0);
    vec3 albedo = mix(uLand, uVeg, smoothstep(-0.12, 0.2, s.g + fine * 0.5));
    albedo = mix(albedo, uLand * vec3(0.55, 0.5, 0.5), smoothstep(0.06, 0.2, elev));
    albedo *= 0.75 + 0.9 * saturate(0.4 + fine + s.a * 0.8);
    float snow = smoothstep(0.78, 0.86, abs(m.y) + elev * 0.6 + fine * 0.2) + smoothstep(0.21, 0.3, elev + fine * 0.09);
    albedo = mix(albedo, vec3(0.62, 0.66, 0.72), saturate(snow));
    col = albedo / PI * (sun * relief * lightCut * SUNI * 1.35 + sky * 2.0);
  } else {
    col = vec3(0.0);
  }
  vec3 water = mix(uSea, uSea * 5.0 + vec3(0.0, 0.012, 0.012), exp(elev * 130.0) * 0.6);
  vec3 wave = noise3(m * 900.0 + uTime * 0.05) * (1.0 - smoothstep(0.1, 0.4, foot * 900.0));
  vec3 wn = normalize(n + wave * 0.035);
  vec3 h = normalize(uSun - d);
  float nh = max(dot(wn, h), 0.0);
  float gust = saturate(0.5 + fbmLod(m * 38.0, foot * 38.0, 4, 0.6) * 1.8);
  float rough = mix(0.13, 0.27, gust);
  float a2 = rough * rough * rough * rough;
  float dd = nh * nh * (a2 - 1.0) + 1.0;
  float D = a2 / (PI * dd * dd);
  float F = 0.02 + 0.98 * pow(1.0 - max(dot(h, -d), 0.0), 5.0);
  float spec = D * F / (4.0 * max(mu, 0.07) * max(mu0, 0.07)) * max(mu0, 0.0);
  float Fv = 0.02 + 0.98 * pow(1.0 - mu, 5.0);
  vec3 sea = water / PI * (sun * max(mu0, 0.0) * lightCut * SUNI + sky * 3.0) + sky * Fv * 1.6 + sun * min(spec, 12.0) * SUNI * lightCut;
  col = mix(sea, col, land);

  /* lamps strung along the coasts of the night side, and storms flickering in the dark */
  float night = smoothstep(0.03, -0.1, mu0);
  if (night > 0.0) {
    float coast = land * exp(-elev * 34.0);
    float town = smoothstep(0.1, 0.5, fbmLod(m * 55.0 + 3.0, foot * 55.0, 4, 0.65) + s.g * 0.3);
    float grid = saturate(1.0 - worley(m * 620.0 + noise3(m * 240.0)) * 2.1);
    float keep = 1.0 - smoothstep(0.4, 1.2, foot * 620.0);
    float inland = land * smoothstep(0.22, 0.55, fbmLod(m * 23.0 + 17.0, foot * 23.0, 4, 0.6));
    col += vec3(1.0, 0.56, 0.2) * (coast * town + inland * 0.5) * mix(0.07, pow(grid, 2.2), keep) * night * 0.34;
  }
  /* the cloud deck itself, lit from the side, shading itself */
  vec3 cp = n * 1.0042;
  float thick, thick2;
  float cover = cloudAt(m, foot, thick);
  cloudAt(spinY(normalize(n + toSun * max(0.0019, foot * 2.0))), foot, thick2);
  vec3 csun = sunLight(cp, uSun);
  float cmu = dot(n, uSun);
  float selfShade = exp(-max(thick2 - thick * 0.6, 0.0) * (1.1 + 1.6 * saturate(1.0 - cmu * 4.0)));
  float wrap = saturate((cmu + 0.12) / 1.12) + max((thick - thick2) * 0.45, 0.0) * saturate(cmu * 6.0 + 0.6);
  vec3 cloud = vec3(0.82) / PI * (csun * wrap * selfShade * SUNI * 1.45 + sky * (3.0 + 2.0 * thick));
  if (night > 0.0) {
    vec3 cell = floor(m * 31.0);
    float beat = floor(uTime * 2.2 + hash13(cell) * 30.0);
    vec3 off = fract(m * 31.0) - 0.5;
    float flash = step(0.982, hash13(cell + beat * 0.173)) * exp(-dot(off, off) * 46.0);
    cloud += vec3(0.4, 0.5, 1.0) * flash * thick * night * 0.16 * (0.5 + 0.5 * sin(uTime * 37.0));
  }
  return mix(col, cloud, cover * saturate(0.45 + mu * 3.0));
}

void main() {
  vec3 o = uCamPos;
  vec3 d = viewRay();
  vec2 ph = sphereHit(o, d, 1.0);
  float tp = ph.x > 0.0 ? ph.x : -1.0;
  vec3 col = tp > 0.0 ? ground(o + d * tp, d, tp) : skyColor(d);
  float depth = tp > 0.0 ? tp : FAR;
  float ang = atan(length(cross(d, uSun)), dot(d, uSun));
  if (tp < 0.0) col += (1.0 - smoothstep(0.0047 - uPix, 0.0047 + uPix, ang)) * SUNI * 260.0 * vec3(1.0, 0.96, 0.9);

  vec2 shell = sphereHit(o, d, TOP);
  if (shell.y > 0.0) {
    float a = max(shell.x, 0.0);
    float b = tp > 0.0 ? tp : shell.y;
    float mid = clamp(-dot(o, d), a, b);
    const int N = 40;
    float j = jitterNoise();
    vec3 sum = vec3(0.0), sumM = vec3(0.0);
    float odR = 0.0, odM = 0.0;
    float prev = a;
    for (int i = 0; i < N; i++) {
      /* samples crowd around the lowest point of the ray */
      float f = (float(i) + 1.0) / float(N);
      float split = saturate((mid - a) / max(b - a, 1e-6));
      float next;
      if (f < split) { float k = 1.0 - f / max(split, 1e-5); next = mid - (mid - a) * k * (0.35 + 0.65 * k); }
      else { float k = (f - split) / max(1.0 - split, 1e-5); next = mid + (b - mid) * k * (0.35 + 0.65 * k); }
      float ds = next - prev;
      vec3 q = o + d * (prev + ds * j);
      prev = next;
      float h = max(length(q) - 1.0, 0.0);
      float dr = exp(-h / HR) * ds, dm = exp(-h / HM) * ds;
      odR += dr * 0.5; odM += dm * 0.5;
      vec3 view = exp(-(BR * odR + BM * 1.1 * odM + BO * odR * 0.12));
      vec3 s = sunLight(q, uSun);
      sum += view * s * dr;
      sumM += view * s * dm;
      odR += dr * 0.5; odM += dm * 0.5;
    }
    vec3 T = exp(-(BR * odR + BM * 1.1 * odM + BO * odR * 0.12));
    float c = dot(d, uSun);
    float pr = 3.0 / (16.0 * PI) * (1.0 + c * c);
    vec3 light = (sum * BR * pr + sumM * BM * (hg(c, 0.76) * 0.9 + hg(c, 0.2) * 0.1)) * SUNI;
    /* multiple scattering keeps the shadowed limb a deep blue rather than black */
    light += sum * BR * 0.011 * SUNI + vec3(0.0004, 0.0011, 0.0033) * (1.0 - T) * 0.6;
    /* a thin high haze fades the blue softly out into black */
    if (tp < 0.0) {
      float alt = length(o + d * mid) - 1.0;
      float fadeTop = smoothstep(0.0275, 0.017, alt);
      float lit = smoothstep(-0.2, 0.12, dot(normalize(o + d * mid), uSun));
      light += vec3(0.012, 0.034, 0.12) * exp(-max(alt - 0.012, 0.0) / 0.0085) * smoothstep(0.004, 0.016, alt) * fadeTop * lit * (0.3 + 0.9 * pow(saturate(c), 6.0));
    }
    col = col * T + light;
    float low = length(o + d * mid) - 1.0;
    if (tp < 0.0) {
      float glow = exp(-pow((low - 0.0158) / 0.0011, 2.0));
      col += vec3(0.12, 0.45, 0.2) * glow * 0.0085;
      col += vec3(0.4, 0.14, 0.05) * exp(-pow((low - 0.0205) / 0.002, 2.0)) * 0.0016;
    }
  }
  float glare = 0.55 * exp(-ang / 0.006) + 0.075 * exp(-ang / 0.03) + 0.009 * exp(-ang / 0.12) + 0.0009 * exp(-ang / 0.55);
  vec3 sv = normalize(cross(uSun, vec3(0.0, 1.0, 0.0))), su = cross(sv, uSun);
  float az = atan(dot(d, su), dot(d, sv));
  float spikes = pow(abs(cos(az * 3.0 + 0.4)), 220.0) * exp(-ang / 0.035) * 0.008 * (0.5 + 0.5 * sin(az * 5.0 + 1.0)) + pow(abs(cos(az * 7.0 + 1.9)), 80.0) * exp(-ang / 0.016) * 0.007;
  glare *= 1.0 + 0.11 * noise(vec3(az * 7.0, ang * 30.0, 2.0)) * smoothstep(0.004, 0.03, ang);
  col += (glare + spikes) * uSunVis * SUNI * 1.5;
  fragColor = vec4(col, depth);
}`;

const LOOKS = [
  { land: [0.2, 0.125, 0.068], veg: [0.03, 0.05, 0.022], sea: [0.0035, 0.012, 0.03] },
  { land: [0.19, 0.075, 0.045], veg: [0.085, 0.06, 0.03], sea: [0.004, 0.02, 0.026] },
  { land: [0.12, 0.11, 0.105], veg: [0.02, 0.045, 0.035], sea: [0.002, 0.008, 0.024] },
  { land: [0.25, 0.18, 0.1], veg: [0.045, 0.036, 0.05], sea: [0.008, 0.012, 0.034] },
];

export class Terra extends Scene {
  constructor(engine, seed) {
    super(engine, seed);
    this.main = engine.program('terra', FS);
    this.surfProgram = engine.program('terrasurf', SURF_FS);
    const r = rng(seed + 131);
    this.look = LOOKS[seed % 4];
    this.mirror = seed === 0 ? 1 : r() < 0.5 ? -1 : 1;
    this.spin = seed === 0 ? 2.1 : r() * 6.28;
  }

  *bake() {
    const e = this.e;
    this.surfSize = 2048;
    this.surf = this.own(yield* bakeCube(e, this.surfProgram, this.surfSize, { uSeed: this.seed + 4 }, { tile: 256 }));
    this.flowSize = 1536;
    this.flow = this.own(yield* bakeFlow(e, 'terra', this.seed + 8, this.flowSize));
    this.skyTex = yield* this.sky({ pole: normalize([0.66, 0.7, 0.28]), core: normalize([-0.2, 0.45, -0.87]), seed: 31 + this.seed });
  }

  view(u) {
    const m = this.mirror;
    /* slow through first contact, then let the day come */
    const climb = u < 0.42 ? mix(2.1, 5.8, smooth(0.0, 0.42, u) * 0.6 + (u / 0.42) * 0.4) : mix(5.8, 19.5, glide((u - 0.42) / 0.58, 0.6));
    const orbit = (climb * Math.PI) / 180;
    const up = [0, Math.cos(orbit), -Math.sin(orbit)];
    const fwd = [0, -Math.sin(orbit), -Math.cos(orbit)];
    const pos = scale(up, 1 + ALT - 0.004 * glide(u));
    const pitch = (mix(-25.5, -19, glide(u, 0.3)) * Math.PI) / 180;
    const yaw = (m * mix(-21, -8, glide(u, 0.5)) * Math.PI) / 180;
    const right = cross(fwd, up);
    const flat = add(scale(fwd, Math.cos(yaw)), scale(right, Math.sin(yaw)));
    const look = add(pos, add(scale(flat, Math.cos(pitch)), scale(up, Math.sin(pitch))));
    return {
      pos,
      look,
      up,
      roll: m * mix(0.055, -0.015, glide(u)),
      fov: 46,
      sun: dirFrom(180 - m * 7, -23.4),
      exposure: mix(2.7, 1.5, smooth(0.18, 0.45, u)) - 0.62 * smooth(0.48, 0.88, u),
      bloom: 0.075,
      float: 0.0006,
    };
  }

  /** Colour and strength of the sun as seen from the camera through the limb. */
  sunVisibility(pos, sun) {
    const r = Math.hypot(...pos);
    const up = scale(pos, 1 / r);
    const mu = dot(up, sun);
    const seen = [0, 0, 0];
    for (let i = -3; i <= 3; i++) {
      const m = mu + i * 0.0015;
      const low = r * Math.sqrt(Math.max(1 - m * m, 0));
      const h = Math.max(low - 1, 0);
      if (m < 0 && low < 1) continue;
      const dr = 2 * HR * Math.exp(-h / HR) * Math.sqrt((Math.PI / 2) * (low / HR));
      const dm = 2 * HM * Math.exp(-h / HM) * Math.sqrt((Math.PI / 2) * (low / HM));
      BR.forEach((b, c) => {
        seen[c] += Math.exp(-(b * dr + BM * 1.1 * dm + BO[c] * dr * 0.12)) / 7;
      });
    }
    return seen.map((v) => clamp(v));
  }

  uniforms(f) {
    const v = f.shot.view;
    return {
      uSun: v.sun,
      /* the eye lifts the first red sliver far above its true strength */
      uSunVis: this.sunVisibility(v.pos, v.sun).map((c) => Math.pow(c, 0.55)),
      uSurf: this.surf,
      uFlow: this.flow,
      uFlowSize: this.flowSize,
      uSurfSize: this.surfSize,
      uLand: this.look.land,
      uVeg: this.look.veg,
      uSea: this.look.sea,
      uSpin: this.spin,
      uSky: this.skyTex,
      uSkyGain: 0.75,
      uStarGain: 0.65,
    };
  }
}
