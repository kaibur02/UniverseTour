/** Two suns: a canyon world at the moment both of its stars come up. */
import { HEAD, NOISE, GNOISE, VIEW, SKY } from '../engine/glsl.js';
import { bake2D } from '../engine/bake.js';
import { Scene } from './base.js';
import { dirFrom, add, normalize, glide, mix, smooth, rng } from '../engine/math.js';

const SIZE = 56.0;

const HEIGHT_FS = `${HEAD}${GNOISE}
uniform vec2 uSize2;
uniform float uSeed;
float n2(vec2 p) { return gnoise(vec3(p, uSeed)); }
float f2(vec2 p, int oct) { return gfbm(vec3(p, uSeed + 3.7), oct); }
const mat2 R = mat2(0.8, 0.6, -0.6, 0.8);
/* ridged multifractal whose finer octaves thin out on steep ground, like erosion */
float mountains(vec2 p) {
  float a = 0.55, s = 0.0, w = 1.0, steep = 0.0;
  for (int i = 0; i < 11; i++) {
    float v = n2(p);
    float e = 0.04;
    vec2 g = vec2(n2(p + vec2(e, 0.0)) - v, n2(p + vec2(0.0, e)) - v) / e;
    float r = 1.0 - abs(v) * 1.25; r *= r;
    steep += dot(g, g) * 0.06;
    s += a * r * w / (1.0 + steep * 0.35);
    w = saturate(r * 1.5);
    p = R * p * 2.03 + 11.3; a *= 0.5;
  }
  return s;
}
float terrace(float h, float st) { float q = h / st; float f = fract(q); return (floor(q) + smoothstep(0.55, 0.95, f)) * st; }
float pathX(float z) { return 1.7 * sin(z * 0.21) + 0.75 * sin(z * 0.53 + 1.0); }
void main() {
  vec2 p = (gl_FragCoord.xy / uSize2 - 0.5) * ${SIZE.toFixed(1)};
  vec2 w = vec2(f2(p * 0.14, 5), f2(p * 0.14 + 9.0, 5)) * 2.8;
  float c = p.x - pathX(p.y) + w.x * 0.45 + f2(p * 0.9, 4) * 0.35;
  float away = abs(c);
  float mt = mountains((p + w) * 0.17);
  float rise = smoothstep(2.0, 11.0, away) * (0.55 + 0.9 * smoothstep(-0.25, 0.35, f2(p * 0.07 + 31.0, 3)));
  float h = 0.62 + f2(p * 0.3, 5) * 0.34 + pow(mt, 1.7) * 3.1 * rise + mt * 0.2;
  float strata = f2(p * 0.5, 4) * 0.12;
  h = mix(h, terrace(h + strata, 0.27) - strata, 0.6 * (1.0 - rise * 0.55));
  /* impact scars */
  vec2 cell = floor(p / 3.6);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 id = cell + vec2(x, y);
    vec3 k = hash33(vec3(id, uSeed));
    if (k.z > 0.3) continue;
    float r = 0.25 + k.x * k.x * 1.1;
    float d = length(p - (id + 0.2 + 0.6 * k.xy) * 3.6) / r + f2(p * 2.0, 3) * 0.16;
    h += ((d < 1.0 ? (d * d - 1.0) * 0.24 : 0.0) + 0.11 * exp(-pow((d - 1.05) * 3.6, 2.0))) * r;
  }
  /* the great canyon, stepped walls over a sediment floor */
  float width = 1.15 + f2(p * 0.33 + 5.0, 4) * 0.9;
  float gully = (1.0 - abs(f2(p * 1.25 + w * 0.4, 5)) * 2.2) * 0.26;
  float k = smoothstep(width * 0.38, width * 1.55, away + gully);
  float wall = terrace(k + f2(p * 1.4, 4) * 0.08, 0.2);
  wall = mix(k, wall, 0.82);
  float bed = 0.05 + f2(p * 1.8, 5) * 0.05 - 0.05 * smoothstep(0.35, 0.0, abs(c + f2(p * 0.8, 4) * 0.7));
  h = mix(bed, h, saturate(wall));
  float rock = mountains(p * 1.55 + w);
  h += (rock - 0.55) * 0.082 * (0.15 + saturate(wall));
  /* blown sand settles smooth in sheltered ground */
  float drift = smoothstep(0.02, 0.3, f2(p * 0.75 + w * 0.3 + 71.0, 4)) * (1.0 - rise * 0.7);
  h = mix(h, bed + (h - bed) * 0.86 + (f2(p * 0.9, 3) - 0.1) * 0.06, drift * 0.55 * saturate(wall));
  /* stacks of rock standing close beside the path, for the camera to slip past */
  for (int i = 0; i < 4; i++) {
    vec4 at = i == 0 ? vec4(-1.35, 5.6, 0.36, 2.25) : i == 1 ? vec4(-1.05, 5.0, 0.2, 1.55) : i == 2 ? vec4(1.75, 2.1, 0.42, 1.95) : vec4(-2.0, -2.4, 0.6, 2.4);
    vec2 c0 = vec2(pathX(at.y) + at.x, at.y);
    float dd = length((p - c0) * vec2(1.25, 0.82)) / (at.z * 1.7) + f2(p * 2.1, 5) * 1.05 + f2(p * 6.0, 3) * 0.3;
    float rise_ = 1.0 - smoothstep(0.2, 1.4, dd);
    float stack = at.w * 0.82 * pow(max(rise_, 0.0), 1.15) * (0.8 + 0.55 * mountains(p * 1.9 + 4.0));
    stack = mix(stack, terrace(stack + f2(p * 2.0, 3) * 0.3, 0.37), 0.3) - 0.05 + (mountains(p * 3.1) - 0.5) * 0.2 * smoothstep(0.05, 0.5, stack);
    h = max(h, stack);
  }
  h += f2(p * 7.0, 4) * 0.014;
  fragColor = vec4(h, saturate(wall), f2(p * 2.4 + w, 6), rise);
}`;

const FS = `${HEAD}${NOISE}${VIEW}${SKY}
uniform sampler2D uHeight;
uniform vec3 uSun;
uniform vec3 uSun2;
uniform vec3 uSunA;
uniform vec3 uSunB;
uniform vec3 uRockA;
uniform vec3 uRockB;
uniform vec3 uDust;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uShade;
uniform vec4 uOrb;
uniform vec3 uOrbTint;
const float SIZE = ${SIZE.toFixed(1)};
const float TOPH = 3.9;

vec4 mapAt(vec2 p, float lod) { return textureLod(uHeight, p / SIZE + 0.5, lod); }
float detail(vec2 p, float foot) {
  float s = 0.0;
  float k = 1.0 - smoothstep(0.2, 0.6, foot * 9.0);
  if (k > 0.0) s += k * (0.5 - abs(noise(vec3(p * 9.0, 1.0)))) * 0.012;
  k = 1.0 - smoothstep(0.2, 0.6, foot * 31.0);
  if (k > 0.0) s += k * (0.5 - abs(noise(vec3(p * 31.0, 5.0)))) * 0.0065;
  k = 1.0 - smoothstep(0.2, 0.6, foot * 107.0);
  if (k > 0.0) s += k * noise(vec3(p * 107.0, 9.0)) * 0.0022;
  return s;
}
float heightAt(vec2 p, float foot) {
  float lod = max(log2(foot * 4096.0 / SIZE), 0.0);
  return mapAt(p, lod).r + detail(p, foot);
}
float march(vec3 o, vec3 d) {
  float t = 0.02;
  if (o.y > TOPH) { if (d.y >= 0.0) return -1.0; t = (TOPH - o.y) / d.y; }
  float prevT = t, prevH = 1.0;
  int steps = int(200.0 + 110.0 * uQuality);
  for (int i = 0; i < steps; i++) {
    vec3 p = o + d * t;
    float foot = uPix * t;
    float h = p.y - heightAt(p.xz, foot);
    if (h < foot * 0.5) {
      if (h < 0.0) t = mix(prevT, t, prevH / (prevH - h));
      return t;
    }
    if (p.y > TOPH && d.y > 0.0) return -1.0;
    prevT = t; prevH = h;
    t += max(h * 0.29, foot * 1.05 + 0.0015);
    if (t > 46.0) return -1.0;
  }
  return t;
}
float shadowRay(vec3 p, vec3 s) {
  float res = 1.0, t = 0.012 + 0.012 * jitterNoise();
  for (int i = 0; i < 44; i++) {
    vec3 q = p + s * t;
    if (q.y > TOPH) break;
    float h = q.y - heightAt(q.xz, 0.004 + t * 0.006);
    res = min(res, h / (t * 0.022));
    if (res < 0.0) return 0.0;
    t += max(h * 0.5, 0.014 + t * 0.06);
    if (t > 22.0) break;
  }
  return smoothstep(0.0, 1.0, res);
}
/* tight = 1 for the open sky; haze in front of ground has no sharp aureole */
vec3 skyBase(vec3 d, float tight) {
  float up = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uZenith, pow(saturate(up * 3.3), 0.5));
  col += uShade * 0.2 * smoothstep(0.03, 0.2, up) * (1.0 - smoothstep(0.2, 0.55, up));
  col = mix(col, uZenith * 0.3, smoothstep(0.14, 0.75, up));
  float a = saturate(dot(d, uSun)), b = saturate(dot(d, uSun2));
  float low = exp(-up * 7.0);
  col += uSunA * (pow(a, 6.0) * 0.14 * low + pow(a, 48.0) * mix(0.07, 0.2, tight) + pow(a, 600.0) * 0.55 * tight);
  col += uSunB * (pow(b, 24.0) * 0.035 + pow(b, 500.0) * 0.18 * tight);
  return col;
}
vec3 sky(vec3 d) {
  vec3 col = skyBase(d, 1.0);
  float thin = smoothstep(0.0, 0.45, d.y);
  col += (skyColor(d) * (0.2 + 0.8 * thin)) * smoothstep(-0.01, 0.08, d.y);
  /* the neighbouring world, vast and pale through the haze */
  vec3 c = uOrb.xyz;
  vec3 x = normalize(cross(c, vec3(0.0, 1.0, 0.0))), y = cross(x, c);
  vec2 q = vec2(dot(d, x), dot(d, y)) / uOrb.w;
  float r2 = dot(q, q);
  if (dot(d, c) > 0.0 && r2 < 1.0) {
    vec3 n = x * q.x + y * q.y - c * sqrt(1.0 - r2);
    vec3 m = vec3(n.x * 0.92 + n.y * 0.39, n.y * 0.92 - n.x * 0.39, n.z);
    float w = fbm(m * 3.0, 5);
    float band = fbm(vec3(m.y * 9.0 + w * 1.6, w, 2.0), 5);
    vec3 albedo = uOrbTint * (0.75 + band * 1.3 + fbm(m * 17.0 + w * 3.0, 4) * 0.45);
    vec3 toLight = normalize(uSun + x * 0.9 + c * 0.35);
    float lit = smoothstep(-0.06, 0.3, dot(n, toLight)) * max(dot(n, toLight) + 0.06, 0.0);
    float edge = 1.0 - smoothstep(1.0 - uPix / uOrb.w * 2.0, 1.0, sqrt(r2));
    vec3 body = albedo * uSunA * lit * 0.46 * (0.5 + 0.5 * sqrt(1.0 - r2));
    body += uZenith * 0.25 * pow(r2, 4.0);
    float veil = 0.18 + 0.72 * thin * thin;
    col = mix(col, skyBase(d, 1.0) * 0.88 + body * veil, edge);
  }
  /* high ice streaks catching the first light */
  if (d.y > 0.0) {
    vec2 uv = d.xz / (d.y + 0.07);
    float warp = fbm(vec3(uv * 0.35, 3.0), 4);
    float cl = fbm(vec3(uv.x * 0.28 + warp * 1.4, uv.y * 1.9 + warp * 2.5, 9.0), 6);
    cl = smoothstep(0.08, 0.5, cl + warp * 0.3) * smoothstep(0.012, 0.09, d.y) * (1.0 - smoothstep(0.28, 0.55, d.y));
    vec3 lit = uSunA * (0.04 + 0.55 * pow(saturate(dot(d, uSun)), 5.0)) + uSunB * 0.025;
    col = mix(col, lit, cl * 0.55);
  }
  float angA = atan(length(cross(d, uSun)), dot(d, uSun));
  float angB = atan(length(cross(d, uSun2)), dot(d, uSun2));
  col += uSunA * ((1.0 - smoothstep(0.0125 - uPix, 0.0125 + uPix, angA)) * 46.0 * (0.7 + 0.3 * sqrt(saturate(1.0 - angA * angA / 0.000156))) + 0.45 * exp(-angA / 0.02));
  col += uSunB * ((1.0 - smoothstep(0.0042 - uPix, 0.0042 + uPix, angB)) * 150.0 + 0.5 * exp(-angB / 0.009));
  return col;
}
void main() {
  vec3 o = uCamPos;
  vec3 d = viewRay();
  float t = march(o, d);
  vec3 col;
  float depth = FAR;
  if (t < 0.0) col = sky(d);
  else {
    vec3 p = o + d * t;
    float foot = uPix * t;
    float e = max(foot * 0.9, 0.0016);
    float h = heightAt(p.xz, foot);
    vec3 n = normalize(vec3(h - heightAt(p.xz + vec2(e, 0.0), foot), e, h - heightAt(p.xz + vec2(0.0, e), foot)));
    vec4 m = mapAt(p.xz, max(log2(foot * 4096.0 / SIZE), 0.0));
    vec3 grain = noise3(p * 53.0) * (1.0 - smoothstep(0.2, 0.6, foot * 53.0)) * 0.22
      + noise3(p * 211.0) * (1.0 - smoothstep(0.2, 0.6, foot * 211.0)) * 0.2;
    float flatness = smoothstep(0.78, 0.97, n.y);
    float steep = 1.0 - smoothstep(0.25, 0.75, n.y);
    /* cliffs get their own three-dimensional ledges, which a height map cannot stretch */
    float ledge = noise(vec3(p.x * 7.0, p.y * 38.0, p.z * 7.0)) * (1.0 - smoothstep(0.2, 0.6, foot * 38.0));
    vec3 crack = noise3(p * 19.0 + 7.0) * (1.0 - smoothstep(0.2, 0.6, foot * 19.0));
    n = normalize(n + grain * (1.0 - flatness * 0.7 + steep * 0.8) + (crack * 0.55 + vec3(0.0, ledge * 0.9, 0.0)) * steep);
    float layer = p.y * 15.0 + m.b * 3.4 + noise(p * 2.1) * 0.8;
    float stripes = fbm(vec3(layer, 0.5, m.b * 0.6), 4);
    vec3 rock = mix(uRockA, uRockB, smoothstep(-0.22, 0.26, stripes));
    rock *= 0.72 + 0.65 * saturate(0.5 + m.b * 1.3 + fbm(p * 14.0, 3) * 0.7);
    float dust = flatness * smoothstep(-0.2, 0.15, m.b + fbm(p * 5.0, 3) * 0.4 + 0.1);
    float pebble = saturate(1.0 - worley(p * 31.0 + noise3(p * 17.0) * 0.5) * 2.4) * (1.0 - smoothstep(0.2, 0.6, foot * 31.0));
    dust *= 1.0 - pebble * 0.7;
    vec3 albedo = mix(rock, uDust, dust);
    float ripple = noise(vec3(p.x * 38.0 + fbm(p * 2.6, 3) * 22.0, p.z * 7.0, 1.0));
    albedo *= 1.0 + ripple * 0.17 * dust * (1.0 - smoothstep(0.2, 0.6, foot * 38.0));
    float s1 = max(dot(n, uSun), 0.0), s2 = max(dot(n, uSun2), 0.0);
    float v1 = s1 > 0.0 ? shadowRay(p + n * 0.004, uSun) : 0.0;
    float v2 = s2 > 0.0 ? shadowRay(p + n * 0.004, uSun2) : 0.0;
    float ao = saturate(0.35 + (h - mapAt(p.xz, 6.0).r) * 2.4 + 0.35);
    col = albedo * (uSunA * s1 * v1 * 3.3 + uSunB * s2 * v2 * 2.0);
    /* shadows are lit by the cold dome overhead, only sun-facing rock by the warm horizon */
    col += albedo * (uShade * (0.45 + 0.55 * n.y) + uHorizon * saturate(dot(n.xz, normalize(uSun.xz))) * 0.28) * ao;
    col += uShade * 0.016 * ao;
    col += albedo * uDust * uSunA * saturate(-n.y * 0.5 + 0.5) * 0.12 * ao;
    depth = t;
    /* air: thin everywhere, with mist pooled in the canyon */
    vec3 airCol = skyBase(normalize(vec3(d.x, max(d.y, 0.012), d.z)), 0.0);
    airCol = mix(airCol, uShade * 0.42, (1.0 - pow(saturate(dot(d, uSun)), 3.0)) * 0.72);
    float thin = 1.0 - exp(-t * 0.024);
    float k = 6.5;
    float dy = abs(d.y) < 1e-3 ? 1e-3 : d.y;
    float mist = 0.85 * exp(-k * max(o.y, 0.0)) * (1.0 - exp(-k * dy * t)) / (k * dy);
    mist *= 0.6 + 0.8 * saturate(0.5 + noise(vec3((o.xz + d.xz * min(t, 9.0) * 0.7) * 0.8, uTime * 0.03)));
    float fog = saturate(1.0 - (1.0 - thin) * exp(-max(mist, 0.0)));
    col = mix(col, airCol * 0.93, fog);
  }
  fragColor = vec4(col, depth);
}`;

const LOOKS = [
  { rockA: [0.12, 0.052, 0.032], rockB: [0.33, 0.17, 0.09], dust: [0.36, 0.2, 0.11], zenith: [0.0045, 0.013, 0.042], shade: [0.048, 0.07, 0.135], horizon: [0.2, 0.095, 0.075], sunA: [1.6, 0.72, 0.3], sunB: [0.8, 0.9, 1.15], orb: [0.5, 0.42, 0.4] },
  { rockA: [0.04, 0.042, 0.06], rockB: [0.17, 0.15, 0.17], dust: [0.2, 0.17, 0.17], zenith: [0.003, 0.012, 0.034], shade: [0.04, 0.085, 0.12], horizon: [0.06, 0.12, 0.15], sunA: [1.5, 0.85, 0.52], sunB: [0.55, 0.75, 1.35], orb: [0.32, 0.46, 0.55] },
  { rockA: [0.09, 0.075, 0.05], rockB: [0.27, 0.22, 0.13], dust: [0.33, 0.27, 0.17], zenith: [0.008, 0.015, 0.04], shade: [0.055, 0.075, 0.12], horizon: [0.2, 0.14, 0.07], sunA: [1.65, 1.0, 0.42], sunB: [1.2, 0.55, 0.4], orb: [0.55, 0.45, 0.3] },
  { rockA: [0.08, 0.035, 0.04], rockB: [0.2, 0.1, 0.1], dust: [0.25, 0.13, 0.11], zenith: [0.007, 0.006, 0.032], shade: [0.06, 0.055, 0.14], horizon: [0.14, 0.05, 0.1], sunA: [1.55, 0.5, 0.35], sunB: [0.75, 0.85, 1.25], orb: [0.45, 0.35, 0.55] },
];

const pathX = (z) => 1.7 * Math.sin(z * 0.21) + 0.75 * Math.sin(z * 0.53 + 1.0);

export class Surface extends Scene {
  constructor(engine, seed) {
    super(engine, seed);
    this.main = engine.program('surface', FS);
    this.heightProgram = engine.program('surfaceheight', HEIGHT_FS);
    const r = rng(seed + 311);
    this.look = LOOKS[seed % 4];
    this.mirror = seed === 0 ? 1 : r() < 0.5 ? -1 : 1;
  }

  *bake() {
    const e = this.e;
    const n = 4096;
    this.height = this.own(yield* bake2D(e, this.heightProgram, n, n, { uSeed: 2.5 + (this.seed % 13) * 1.31 }, { tile: 256, wrap: 'mirror' }));
    this.skyTex = yield* this.sky({ pole: normalize([0.62, 0.6, -0.5]), core: normalize([-0.5, 0.75, -0.43]), seed: 51 + this.seed });
  }

  view(u) {
    const m = this.mirror;
    const g = glide(u, 0.75);
    const z = mix(8.5, -0.5, g);
    const y = mix(0.78, 2.5, glide(u, 0.15));
    const x = pathX(z) * mix(0.96, 0.8, g);
    const pos = [x, y, z];
    const az = 180 + m * mix(-13, 5, g);
    const el = mix(4.5, -6.5, glide(u, 0.3));
    return {
      pos,
      look: add(pos, dirFrom(az, el)),
      roll: m * mix(-0.03, 0.012, g),
      fov: 50,
      sun: dirFrom(180 - m * 17, mix(1.2, 8.2, g)),
      sun2: dirFrom(180 - m * 4, mix(7.0, 15.5, g)),
      exposure: mix(1.35, 1.0, smooth(0.0, 0.6, u)),
      bloom: 0.06,
      float: 0.001,
    };
  }

  uniforms(f) {
    const v = f.shot.view;
    const m = this.mirror;
    const l = this.look;
    const orb = dirFrom(180 + m * 28, 15);
    return {
      uHeight: this.height,
      uSun: v.sun,
      uSun2: v.sun2,
      uSunA: l.sunA,
      uSunB: l.sunB,
      uRockA: l.rockA,
      uRockB: l.rockB,
      uDust: l.dust,
      uZenith: l.zenith,
      uHorizon: l.horizon,
      uShade: l.shade,
      uOrb: [orb[0], orb[1], orb[2], 0.2],
      uOrbTint: l.orb,
      uSky: this.skyTex,
      uSkyGain: 0.9,
      uStarGain: 0.8,
    };
  }
}
