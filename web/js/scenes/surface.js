/** Two suns: a canyon world at the moment both of its stars come up. */
import { HEAD, NOISE, GNOISE, VIEW, SKY } from '../engine/glsl.js';
import { bake2D } from '../engine/bake.js';
import { Scene } from './base.js';
import { dirFrom, add, cross, normalize, glide, mix, smooth, rng } from '../engine/math.js';
import { drawFullscreen } from '../engine/gl.js';
import { Formations, SHADOW_EXTENT, DEPTH_NEAR } from './formations.js';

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
float terrace(float h, float st) {
  /* beds of unequal thickness */
  float bend = st * (0.23 * sin(h / st * 2.1) + 0.14 * sin(h / st * 4.7 + 2.0));
  float q = (h + bend) / st; float f = fract(q);
  return (floor(q) + smoothstep(0.55, 0.95, f)) * st - bend;
}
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
  h += f2(p * 7.0, 4) * 0.014;
  fragColor = vec4(h, saturate(wall), f2(p * 2.4 + w, 6), rise);
}`;

/* lighting, air and terrain code shared by the ground and the standing rock */
const COMMON = `${HEAD}${NOISE}${VIEW}
precision highp sampler2DShadow;
uniform sampler2D uHeight;
uniform sampler2DShadow uForm;
uniform mat3 uLight;
uniform vec3 uCenter;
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
const float EXTENT = ${SHADOW_EXTENT.toFixed(1)};
const float DEPTH_NEAR = ${DEPTH_NEAR};
const float SIZE = ${SIZE.toFixed(1)};
const float TOPH = 3.9;

vec4 mapAt(vec2 p, float lod) { return textureLod(uHeight, p / SIZE + 0.5, lod); }
float sheltered(vec2 p);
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
  return mapAt(p, lod).r + detail(p, foot) * (1.0 - 0.75 * sheltered(p));
}
/*
 * Sedimentary rock does not weather evenly: every bed juts or recedes by its own
 * amount, and joints split it into blocks. Shifting the ground sideways by
 * height turns smooth, stretched slopes into stepped, broken cliffs.
 */
/* hollows where blown sand has settled and buried the broken rock */
float sheltered(vec2 p) { return smoothstep(0.04, 0.34, noise(vec3(p * 0.85, 71.0)) + noise(vec3(p * 2.1, 13.0)) * 0.35); }
vec2 bedding(vec3 p) {
  float layer = p.y * 14.0 + noise(vec3(p.xz * 1.3, 3.0)) * 0.9 + noise(vec3(p.y * 4.3, 8.0, 1.0)) * 2.6;
  float bed = floor(layer), f = layer - bed;
  float hold = smoothstep(0.0, 0.16, f) * (1.0 - smoothstep(0.84, 1.0, f));
  vec2 shift = noise3(vec3(p.xz * 2.7, bed * 5.3)).xy;
  vec2 joint = noise3(vec3(p.xz * 8.5, bed * 0.37 + 11.0)).xy;
  joint = sign(joint) * sqrt(abs(joint));
  return (shift * hold * 0.105 + joint * (0.014 + 0.012 * hold)) * (1.0 - 0.88 * sheltered(p.xz));
}
/* signed height above the broken ground */
float above(vec3 p, float foot) {
  /* well clear of the ground the baked height alone is enough, and far cheaper */
  float base = p.y - mapAt(p.xz, max(log2(foot * 4096.0 / SIZE), 0.0)).r;
  if (base > 0.3) return base - 0.12;
  float h = p.y - heightAt(p.xz, foot);
  float near = 1.0 - smoothstep(0.008, 0.026, foot);
  if (near <= 0.0) return h;
  return p.y - heightAt(p.xz + bedding(p) * near, foot);
}
vec3 strata(vec3 p, float vary, float foot) {
  float layer = p.y * 14.0 + noise(vec3(p.xz * 1.3, 3.0)) * 0.9;
  float bed = floor(layer);
  float tone = hash13(vec3(bed, 7.0, 3.0));
  float fine = fbm(vec3(layer * 1.9 + vary * 2.0, 0.5, vary), 4);
  vec3 rock = mix(uRockA, uRockB, saturate(tone * 0.9 - 0.05 + fine * 1.5));
  rock = mix(rock, rock * vec3(1.35, 1.25, 1.12), step(0.84, tone));
  rock *= 0.72 + 0.62 * saturate(0.5 + vary * 1.3 + fbm(p * 14.0, 3) * 0.75);
  /* the dark seam where one bed ends and the next begins */
  float f = layer - bed;
  rock *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.1 + foot * 14.0, f)) * (1.0 - smoothstep(0.02, 0.06, foot));
  return rock;
}
/* the hardware depth the rasterised rock will compare against */
float depthOf(vec3 d, float t) { return saturate(1.0 - DEPTH_NEAR / max(-dot(uCamRot[2], d) * t, DEPTH_NEAR)); }
float formTap(vec3 p) {
  vec3 q = transpose(uLight) * (p - uCenter);
  vec3 c = vec3(q.xy / EXTENT, -q.z / (EXTENT * 3.0)) * 0.5 + 0.5;
  if (any(lessThan(c.xy, vec2(0.002))) || any(greaterThan(c.xy, vec2(0.998)))) return 1.0;
  return texture(uForm, vec3(c.xy, c.z - 0.00035));
}
/* sunlight left after the standing rock */
float formShadow(vec3 p) {
  vec3 q = transpose(uLight) * (p - uCenter);
  vec3 c = vec3(q.xy / EXTENT, -q.z / (EXTENT * 3.0)) * 0.5 + 0.5;
  if (any(lessThan(c.xy, vec2(0.002))) || any(greaterThan(c.xy, vec2(0.998)))) return 1.0;
  vec2 tx = vec2(1.2 / float(textureSize(uForm, 0).x));
  float z = c.z - 0.00035;
  return (texture(uForm, vec3(c.xy + tx * vec2(1.0, 0.4), z)) + texture(uForm, vec3(c.xy + tx * vec2(-0.4, 1.0), z))
    + texture(uForm, vec3(c.xy + tx * vec2(-1.0, -0.4), z)) + texture(uForm, vec3(c.xy + tx * vec2(0.4, -1.0), z))) * 0.25;
}
float shadowSteps(vec3 p, vec3 s, int count, float growth) {
  float res = 1.0, t = 0.012 + 0.012 * jitterNoise();
  for (int i = 0; i < count; i++) {
    vec3 q = p + s * t;
    if (q.y > TOPH) break;
    /* fine grain only matters to shadows close to what casts them */
    float h = q.y - (t < 0.22 ? heightAt(q.xz, 0.004 + t * 0.006) : mapAt(q.xz, log2((0.004 + t * 0.006) * 4096.0 / SIZE)).r);
    res = min(res, h / (t * 0.022));
    if (res < 0.0) return 0.0;
    t += max(h * 0.5, 0.014 + t * growth);
    if (t > 22.0) break;
  }
  return smoothstep(0.0, 1.0, res);
}
float shadowRay(vec3 p, vec3 s) { return shadowSteps(p, s, 30, 0.095); }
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
/* air: thin everywhere, with mist pooled in the canyon and the low sun raking through it */
vec3 airFog(vec3 col, vec3 o, vec3 d, float t) {
  vec3 airCol = skyBase(normalize(vec3(d.x, max(d.y, 0.012), d.z)), 0.0);
  airCol = mix(airCol, uShade * 0.42, (1.0 - pow(saturate(dot(d, uSun)), 3.0)) * 0.72);
  float thin = 1.0 - exp(-t * 0.024);
  float k = 6.5;
  float dy = abs(d.y) < 1e-3 ? 1e-3 : d.y;
  float mist = 0.85 * exp(-k * max(o.y, 0.0)) * (1.0 - exp(-k * dy * t)) / (k * dy);
  mist *= 0.6 + 0.8 * saturate(0.5 + noise(vec3((o.xz + d.xz * min(t, 9.0) * 0.7) * 0.8, uTime * 0.012)));
  float fog = saturate(1.0 - (1.0 - thin) * exp(-max(mist, 0.0)));
  col = mix(col, airCol * 0.93, fog);
  float reach = min(t, 11.0);
  const int N = 6;
  float j = jitterNoise();
  float shaft = 0.0;
  for (int i = 0; i < N; i++) {
    float f = (float(i) + j) / float(N);
    float s = reach * f * f;
    vec3 q = o + d * s;
    float dens = exp(-max(q.y - 0.1, 0.0) * 2.6) * 0.16 + exp(-max(q.y, 0.0) * 0.7) * 0.012;
    float lit = formTap(q);
    float w = 0.3;
    for (int m = 0; m < 2; m++) {
      vec3 r = q + uSun * w;
      lit *= smoothstep(-0.03, 0.05, r.y - mapAt(r.xz, 2.0).r);
      w *= 4.2;
    }
    shaft += lit * dens * reach * 2.0 * f / float(N);
  }
  float g = dot(d, uSun);
  col += uSunA * shaft * (0.045 + 0.5 * pow(saturate(g), 7.0)) * 0.62;
  return col;
}
`;

const FS = `${COMMON}${SKY}
uniform vec4 uOrb;
uniform vec3 uOrbTint;
float march(vec3 o, vec3 d) {
  float t = 0.02;
  if (o.y > TOPH) { if (d.y >= 0.0) return -1.0; t = (TOPH - o.y) / d.y; }
  float prevT = t, prevH = 1.0;
  int steps = int(210.0 + 150.0 * uQuality);
  for (int i = 0; i < steps; i++) {
    vec3 p = o + d * t;
    float foot = uPix * t;
    float h = above(p, foot);
    if (h < foot * 0.5) {
      if (h < 0.0) t = mix(prevT, t, prevH / (prevH - h));
      return t;
    }
    if (p.y > TOPH && d.y > 0.0) return -1.0;
    prevT = t; prevH = h;
    /* strides lengthen with distance, where the beds are too small to overhang visibly */
    t += max(h * mix(0.27, 0.17, smoothstep(5.0, 16.0, t) * smoothstep(-0.02, 0.03, d.y)), foot * 1.0 + 0.0016);
    if (t > 46.0) return -1.0;
  }
  return t;
}
vec3 sky(vec3 d) {
  vec3 col = skyBase(d, 1.0);
  float thin = smoothstep(0.0, 0.45, d.y);
  /* a lit atmosphere drowns the stars near the ground */
  float nearSun = max(exp(-acos(clamp(dot(d, uSun), -1.0, 1.0)) / 0.3), exp(-acos(clamp(dot(d, uSun2), -1.0, 1.0)) / 0.24));
  col += skyColor(d) * thin * thin * 0.7 * (1.0 - 0.93 * nearSun);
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
    /* lit by the suns that stand low beyond it, so it shows a crescent turned their way */
    vec3 toLight = normalize(uSun - c * dot(uSun, c) * 0.55 + c * 0.16);
    float lit = smoothstep(-0.06, 0.3, dot(n, toLight)) * max(dot(n, toLight) + 0.06, 0.0);
    float edge = 1.0 - smoothstep(1.0 - uPix / uOrb.w * 2.0, 1.0, sqrt(r2));
    vec3 body = albedo * uSunA * lit * 0.78 * (0.5 + 0.5 * sqrt(1.0 - r2));
    body += uZenith * 0.25 * pow(r2, 4.0);
    float veil = 0.42 + 0.55 * thin;
    /* the thin bright rim of its own air */
    body += uSunA * pow(saturate(r2), 18.0) * smoothstep(-0.15, 0.5, dot(n, toLight)) * 0.13;
    col = mix(col, skyBase(d, 1.0) + body * veil, edge);
  }
  /* high ice streaks catching the first light */
  if (d.y > 0.0) {
    vec2 uv = d.xz / (d.y + 0.07);
    float warp = fbm(vec3(uv * 0.35, 3.0), 4);
    float cl = fbm(vec3(uv.x * 0.28 + warp * 1.4, uv.y * 1.9 + warp * 2.5, 9.0), 6);
    float tear = fbm(vec3(uv * 2.3 + warp * 3.0, 4.0), 5);
    cl = smoothstep(0.08, 0.62, cl + warp * 0.3 + tear * 0.42) * smoothstep(0.035, 0.15, d.y) * (1.0 - smoothstep(0.28, 0.55, d.y));
    vec3 lit = uSunA * (0.04 + 0.55 * pow(saturate(dot(d, uSun)), 5.0)) + uSunB * 0.025;
    col = mix(col, lit, cl * 0.42);
  }
  float angA = atan(length(cross(d, uSun)), dot(d, uSun));
  float angB = atan(length(cross(d, uSun2)), dot(d, uSun2));
  /* low suns: darker at the rim, reddened toward their lower edge, wrapped in haze */
  float low = saturate(0.5 + (dot(d, vec3(0.0, 1.0, 0.0)) - uSun.y) / 0.022);
  float limbA = pow(saturate(1.0 - angA * angA / 0.000156), 0.32);
  col += uSunA * mix(vec3(1.0, 0.72, 0.5), vec3(1.0), low) * (1.0 - smoothstep(0.0125 - uPix * 1.6, 0.0125 + uPix * 1.6, angA)) * 30.0 * (0.35 + 0.65 * limbA);
  col += uSunA * (0.7 * exp(-angA / 0.019) + 0.1 * exp(-angA / 0.075));
  col += uSunB * ((1.0 - smoothstep(0.0042 - uPix * 1.4, 0.0042 + uPix * 1.4, angB)) * 90.0 + 0.8 * exp(-angB / 0.009) + 0.05 * exp(-angB / 0.05));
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
    float h = above(p, foot);
    vec3 n = normalize(vec3(above(p + vec3(e, 0.0, 0.0), foot) - h, above(p + vec3(0.0, e, 0.0), foot) - h, above(p + vec3(0.0, 0.0, e), foot) - h));
    h = p.y;
    vec4 m = mapAt(p.xz, max(log2(foot * 4096.0 / SIZE), 0.0));
    vec3 grain = noise3(p * 53.0) * (1.0 - smoothstep(0.2, 0.6, foot * 53.0)) * 0.22
      + noise3(p * 211.0) * (1.0 - smoothstep(0.2, 0.6, foot * 211.0)) * 0.2;
    float flatness = smoothstep(0.78, 0.97, n.y);
    float steep = 1.0 - smoothstep(0.25, 0.75, n.y);
    /* cliffs get their own three-dimensional ledges, which a height map cannot stretch */
    float ledge = noise(vec3(p.x * 7.0, p.y * 38.0, p.z * 7.0)) * (1.0 - smoothstep(0.2, 0.6, foot * 38.0));
    vec3 crack = noise3(p * 19.0 + 7.0) * (1.0 - smoothstep(0.2, 0.6, foot * 19.0));
    n = normalize(n + grain * (1.0 - flatness * 0.7 + steep * 0.8) + (crack * 0.55 + vec3(0.0, ledge * 0.9, 0.0)) * steep);
    vec3 rock = strata(p, m.b, foot);
    float dust = flatness * smoothstep(-0.2, 0.15, m.b + fbm(p * 5.0, 3) * 0.4 + 0.1);
    float pebble = saturate(1.0 - worley(p * 31.0 + noise3(p * 17.0) * 0.5) * 2.4) * (1.0 - smoothstep(0.2, 0.6, foot * 31.0));
    dust *= 1.0 - pebble * 0.7;
    dust = max(dust, sheltered(p.xz) * smoothstep(0.62, 0.92, n.y));
    vec3 albedo = mix(rock, uDust, dust);
    float ripple = noise(vec3(p.x * 38.0 + fbm(p * 2.6, 3) * 22.0, p.z * 7.0, 1.0));
    albedo *= 1.0 + ripple * 0.17 * dust * (1.0 - smoothstep(0.2, 0.6, foot * 38.0));
    float s1 = max(dot(n, uSun), 0.0), s2 = max(dot(n, uSun2), 0.0);
    float v1 = s1 > 0.0 ? shadowRay(p + n * 0.004, uSun) * formShadow(p + n * 0.006) : 0.0;
    float v2 = s2 > 0.0 ? shadowSteps(p + n * 0.004, uSun2, 20, 0.16) : 0.0;
    float ao = saturate(0.35 + (h - mapAt(p.xz, 6.0).r) * 2.4 + 0.35);
    col = albedo * (uSunA * s1 * v1 * 3.3 + uSunB * s2 * v2 * 2.0);
    /* shadows are lit by the cold dome overhead, only sun-facing rock by the warm horizon */
    col += albedo * (uShade * (0.45 + 0.55 * n.y) + uHorizon * saturate(dot(n.xz, normalize(uSun.xz))) * 0.28) * ao;
    col += uShade * 0.016 * ao;
    col += albedo * uDust * uSunA * saturate(-n.y * 0.5 + 0.5) * 0.12 * ao;
    depth = t;
    col = airFog(col, o, d, t);
  }
  fragColor = vec4(col, depth);
  gl_FragDepth = t < 0.0 ? 1.0 : depthOf(d, t);
}`;

const LOOKS = [
  { rockA: [0.12, 0.052, 0.032], rockB: [0.33, 0.17, 0.09], dust: [0.36, 0.2, 0.11], zenith: [0.0045, 0.013, 0.042], shade: [0.0586, 0.0854, 0.1647], horizon: [0.2, 0.095, 0.075], sunA: [1.55, 0.8, 0.42], sunB: [0.8, 0.9, 1.15], orb: [0.5, 0.42, 0.4] },
  { rockA: [0.04, 0.042, 0.06], rockB: [0.17, 0.15, 0.17], dust: [0.2, 0.17, 0.17], zenith: [0.003, 0.012, 0.034], shade: [0.0488, 0.1037, 0.1464], horizon: [0.06, 0.12, 0.15], sunA: [1.5, 0.85, 0.52], sunB: [0.55, 0.75, 1.35], orb: [0.32, 0.46, 0.55] },
  { rockA: [0.09, 0.075, 0.05], rockB: [0.27, 0.22, 0.13], dust: [0.33, 0.27, 0.17], zenith: [0.008, 0.015, 0.04], shade: [0.0671, 0.0915, 0.1464], horizon: [0.2, 0.14, 0.07], sunA: [1.65, 1.0, 0.42], sunB: [1.2, 0.55, 0.4], orb: [0.55, 0.45, 0.3] },
  { rockA: [0.08, 0.035, 0.04], rockB: [0.2, 0.1, 0.1], dust: [0.25, 0.13, 0.11], zenith: [0.007, 0.006, 0.032], shade: [0.0732, 0.0671, 0.1708], horizon: [0.14, 0.05, 0.1], sunA: [1.55, 0.5, 0.35], sunB: [0.75, 0.85, 1.25], orb: [0.45, 0.35, 0.55] },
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
    const ground = yield* this.heights(2);
    yield;
    /* [offset from the canyon's course, z, footprint radius, foot, summit] */
    const list = [
      [-1.86, 5.55, 0.34, 0.05, 2.3],
      [-1.02, 4.45, 0.13, 0.0, 1.38],
      [1.85, 2.0, 0.46, 0.0, 2.18],
      [-2.35, -2.5, 0.68, 0.0, 2.75],
      [4.4, -6.4, 1.15, 0.3, 2.7],
      [-5.6, -8.5, 1.5, 0.3, 3.15],
      [2.5, -11.5, 0.75, 0.2, 2.45],
    ].map(([off, z, radius, base, top]) => ({ x: pathX(z) + off, z, radius, base, top }));
    this.rock = yield* Formations.build(e, { seed: this.seed + 5, common: COMMON, list, ground });
  }

  /** The baked height field read back, so loose boulders can rest on it. */
  *heights(level) {
    const { gl } = this.e;
    const n = 4096 >> level;
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.height.tex, level);
    const px = new Float32Array(n * n * 4);
    /* copy through a buffer and wait a few frames, so the card is never stalled */
    const pack = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, px.byteLength, gl.STREAM_READ);
    gl.readPixels(0, 0, n, n, gl.RGBA, gl.FLOAT, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.deleteFramebuffer(fbo);
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    for (let i = 0; i < 40 && gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED; i++) yield;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, px);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.deleteBuffer(pack);
    gl.deleteSync(sync);
    return (x, z) => {
      const i = Math.min(n - 1, Math.max(0, Math.floor((x / SIZE + 0.5) * n)));
      const j = Math.min(n - 1, Math.max(0, Math.floor((z / SIZE + 0.5) * n)));
      return px[(j * n + i) * 4];
    };
  }

  render(f) {
    const { gl } = this.e;
    const base = this.uniforms(f);
    const sun = base.uSun;
    const right = normalize(cross(sun, [0, 1, 0]));
    const light = [...right, ...cross(right, sun), ...sun];
    const center = [0, 1, 0];
    this.rock.castShadows(light, center);
    const all = { ...f.uniforms, ...base, uLight: this.rock.last, uCenter: center, uForm: this.rock.map };
    f.target.bind(f.iw, f.ih);
    /* the ground writes its distance, so the standing rock can be set into it */
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.depthFunc(gl.ALWAYS);
    this.main.use(all);
    drawFullscreen(gl);
    gl.depthFunc(gl.LESS);
    this.rock.draw(all);
    gl.disable(gl.DEPTH_TEST);
  }

  dispose() {
    super.dispose();
    this.rock?.dispose();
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
      sun: dirFrom(180 - m * 17, mix(3.2, 10.0, g)),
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
