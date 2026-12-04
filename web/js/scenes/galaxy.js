/**
 * Galaxies. One baked structure map (stars, dust, young light, nurseries) is
 * integrated through a thin disc; hundreds of thousands of points give it grain.
 *   Insignificance: from one star system out to the whole spiral.
 *   Between: a few islands of light in intergalactic night.
 */
import { HEAD, NOISE, GNOISE, VIEW, SKY } from '../engine/glsl.js';
import { bake2D } from '../engine/bake.js';
import { Program, drawFullscreen } from '../engine/gl.js';
import { Scene } from './base.js';
import { dirFrom, add, sub, scale, normalize, cross, dot, mix, mix3, logMix, glide, smooth, clamp, rng } from '../engine/math.js';

const WIND = 3.1;

const MAP_FS = `${HEAD}${GNOISE}
uniform vec2 uSize2;
uniform float uSeed;
uniform float uWind;
void main() {
  vec2 p = (gl_FragCoord.xy / uSize2 - 0.5) * 2.4;
  vec3 s = vec3(p, uSeed);
  vec2 w = vec2(gfbm(s * 3.0, 5), gfbm(s * 3.0 + 17.0, 5));
  vec2 pw = p + w * 0.085;
  float r = length(pw);
  float th = atan(pw.y, pw.x);
  float ph = th - uWind * log(r + 0.03) + gfbm(s * 1.9 + 5.0, 4) * 0.75;
  /* noise laid out along the spiral: fast across the arms, slow along them */
  vec3 along = vec3(cos(ph) * 7.0, sin(ph) * 7.0, log(r + 0.03) * 5.4 + uSeed);
  float lane = gfbm(along + w.x * 1.8, 6);
  float fine = gfbm(along * 3.1 + vec3(w * 3.0, 4.0), 6);
  float mott = gfbm(s * 13.0 + vec3(w * 4.0, 0.0), 6);
  float grit = gfbm(s * 47.0 + vec3(w * 9.0, 0.0), 5);

  float two = 0.5 + 0.5 * cos(2.0 * ph + lane * 1.6);
  float extra = 0.5 + 0.5 * cos(3.0 * ph + 1.7 + mott * 3.0 + log(r + 0.03) * 2.2);
  float arm = pow(two, 2.6) + 0.42 * pow(extra, 4.0) * smoothstep(0.22, 0.55, r);
  arm *= smoothstep(0.06, 0.2, r);
  float disk = exp(-r * 2.7) * smoothstep(1.2, 0.5, r + w.y * 0.24);

  float stars = disk * (0.13 + 1.34 * arm) * max(0.78 + 0.75 * mott + 0.55 * grit + 0.25 * fine, 0.1);

  float inner = pow(0.5 + 0.5 * cos(2.0 * ph + lane * 1.6 - 1.15), 5.0);
  float thread = pow(saturate(1.0 - abs(fine) * 2.7), 3.0);
  float spur = pow(saturate(1.0 - abs(gfbm(vec3(cos(th * 1.0 - log(r + 0.03) * 7.0) * 9.0, sin(th - log(r + 0.03) * 7.0) * 9.0, r * 11.0), 5)) * 3.0), 3.0);
  float dust = inner * (0.5 + 1.3 * thread) * saturate(0.75 + 1.4 * mott);
  dust += thread * (0.2 + 0.7 * arm) * 0.5 + spur * arm * 0.55;
  dust += saturate(grit * 2.2 - 0.12) * arm * 0.6;
  vec3 along2 = vec3(cos(ph) * 15.0, sin(ph) * 15.0, log(r + 0.03) * 9.0);
  float hair = pow(saturate(1.0 - abs(gfbm(along2 + vec3(w * 6.0, 2.0), 6)) * 3.3), 4.0);
  dust += hair * (0.25 + 0.8 * arm) * saturate(0.6 + 1.8 * gfbm(s * 9.0 + 4.0, 4));
  dust *= smoothstep(0.025, 0.13, r) * smoothstep(1.08, 0.6, r) * (0.65 + 0.55 * exp(-r)) * 1.2;

  float crest = pow(0.5 + 0.5 * cos(2.0 * ph + lane * 1.6 + 0.12), 5.0) + 0.5 * pow(extra, 7.0);
  float knots = pow(saturate(0.35 + 2.3 * gfbm(s * 37.0 + vec3(w * 2.0, 3.0), 5)), 3.2);
  float young = crest * knots * smoothstep(0.12, 0.32, r) * smoothstep(1.08, 0.5, r) * (0.7 + 0.6 * saturate(grit * 2.0 + 0.4));

  float nurse = 0.0;
  vec2 g = (p + w * 0.03) * 150.0;
  vec2 id = floor(g);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = id + vec2(x, y);
    vec3 k = hash33(vec3(c, uSeed + 3.0));
    float d = length(g - c - k.xy) / (0.09 + 0.55 * pow(k.z, 5.0));
    nurse = max(nurse, exp(-d * d) * step(0.55, k.z));
  }
  nurse *= saturate(young * 3.0 + crest * 0.18 * smoothstep(0.2, 0.35, r) * smoothstep(1.0, 0.6, r));
  fragColor = vec4(stars, dust, young, nurse);
}`;

/** Needs VIEW. Emission and transmittance of one galaxy, in its own units. */
const GALAXY_GLSL = `
uniform sampler2D uMap;
uniform vec3 uCore;
uniform vec3 uDisk;
uniform vec3 uYoung;
uniform float uDiskGain;
uniform float uClumps;
/* x: handedness, y: disturbance, z: disc light, w: disc thickness */
vec4 gMorph = vec4(1.0, 0.0, 1.0, 1.0);
/*
 * Seen from outside, the young stars, gas and dust are a sheet far thinner than a
 * pixel's depth of view, so they are met exactly where the ray pierces it, with
 * structure far finer than the baked map: feathers of dust, clouds of stars and
 * knots of newborn clusters.
 */
void sheet(vec3 p, float t, float slant, float pixel, float dustAmount, out vec3 e, out vec3 T) {
  e = vec3(0.0); T = vec3(1.0);
  float r = length(p.xz);
  if (r > 1.3) return;
  vec2 at = vec2(p.x, p.z * gMorph.x);
  if (gMorph.y > 0.0) at += vec2(sin(at.y * 4.1 + at.x * 2.0), cos(at.x * 3.3 - at.y * 1.7)) * gMorph.y * 0.22;
  float foot = pixel * t / mix(slant, 1.0, 0.55);
  vec4 m = textureLod(uMap, at / 2.4 + 0.5, max(log2(foot * 1700.0), 0.0));
  float lr = log(r + 0.03);
  float ph = atan(at.y, at.x) - 3.1 * lr;
  vec3 bend = noise3(vec3(at * 13.0, 5.0));
  float f1 = fbmLod(vec3(cos(ph) * 19.0, sin(ph) * 19.0, lr * 37.0) + bend * 2.4, foot * 40.0 / max(r, 0.12), 5, 0.62);
  float f2 = fbmLod(vec3(at * 78.0, 3.0) + bend * 2.6 + f1 * 2.4, foot * 78.0, 5, 0.66);
  float f3 = fbmLod(vec3(at * 340.0, 7.0) + f2 * 1.5, foot * 340.0, 3, 0.66);
  float feather = pow(saturate(1.0 - abs(f1 + f2 * 0.85) * 2.9), 3.0);
  float body = smoothstep(0.03, 0.14, r) * smoothstep(1.12, 0.62, r);
  float dust = m.g * max(0.3 + 1.45 * feather + f2 * 1.5 + f3 * 0.8, 0.0) + feather * body * (0.05 + m.r * 0.5) * saturate(0.5 + f2 * 2.0);
  T = exp(-vec3(0.68, 1.0, 1.45) * dust * dustAmount * 1.95 / pow(slant, 0.7));
  float clouds = max(1.0 + f2 * 1.7 + f3 * 1.9, 0.07);
  clouds *= 1.0 + 1.6 * pow(saturate(0.45 + noise(vec3(at * 38.0 + f2 * 2.0, 13.0)) * 1.2), 4.0);
  vec3 old = mix(uCore, uDisk, smoothstep(0.08, 0.5, r));
  /* clusters: a few bright, many faint, strung where stars are being born */
  float keep1 = 1.0 - smoothstep(0.3, 0.75, foot * 150.0), keep2 = 1.0 - smoothstep(0.3, 0.75, foot * 420.0);
  vec3 warp = noise3(vec3(at * 70.0, 9.0));
  float k1 = pow(saturate(1.0 - worley(vec3(at * 150.0 + warp.xy * 1.3, 1.5)) * 2.3), 3.0) * saturate(0.4 + noise(vec3(at * 41.0, 2.0)) * 1.9);
  float k2 = pow(saturate(1.0 - worley(vec3(at * 420.0 + warp.yz * 1.9, 6.5)) * 2.4), 3.0) * saturate(0.45 + noise(vec3(at * 110.0, 8.0)) * 1.9);
  float young = m.b * (mix(1.0, 0.2 + k1 * 11.0, keep1) + (k2 * 13.0 - 0.3) * keep2 * 0.55);
  float born = m.a * mix(0.8, k2 * 7.0 + k1 * 3.0 + 0.12, keep2);
  /* great nurseries beaded along the inner lanes, large enough to read from far off */
  float beads = pow(saturate(1.0 - worley(vec3(at * 62.0 + warp.xy * 0.8, 4.5)) * 2.1), 2.0) * saturate(0.2 + noise(vec3(at * 19.0, 6.0)) * 2.4);
  born += beads * saturate(m.b * 2.2 + m.a) * 2.6;
  e = old * m.r * clouds * 0.42 + (uYoung * young * 0.8 + vec3(1.0, 0.24, 0.36) * born * 0.78) * uClumps;
  e *= gMorph.z * uDiskGain / pow(slant, 0.72);
}
void galaxy(vec3 o, vec3 d, float pixel, float bulgeSize, float dustAmount, out vec3 light, out vec3 trans, out float pierce) {
  light = vec3(0.0); trans = vec3(1.0); pierce = -1.0;
  vec2 bound = sphereHit(o, d, 1.3);
  const float H = 0.075;
  float t0 = 0.0, t1 = max(bound.y, 0.0);
  if (bound.y > 0.0) t0 = max(bound.x, 0.0);
  if (abs(d.y) > 1e-5) {
    float a = (-H - o.y) / d.y, b = (H - o.y) / d.y;
    t0 = max(t0, min(a, b)); t1 = min(t1, max(a, b));
  } else if (abs(o.y) > H) t1 = t0;
  float planeT = abs(d.y) > 1e-5 ? -o.y / d.y : -1.0;
  vec3 throughAll = vec3(1.0), atPlane = vec3(1.0);
  vec3 sum = vec3(0.0), T = vec3(1.0);
  /* from within the disc it is a volume; from outside, a sharp sheet in a soft glow */
  float outside = smoothstep(0.012, 0.085, abs(o.y)) * (gMorph.w < 1.8 ? 1.0 : 0.25);
  if (t1 > t0 && outside > 0.0) {
    vec3 se = vec3(0.0), sT = vec3(1.0);
    bool meets = planeT > t0 - 0.01 && planeT < t1 + 0.01 && length((o + d * planeT).xz) < 1.3;
    if (meets) { sheet(o + d * planeT, planeT, max(abs(d.y), 0.13), pixel, dustAmount, se, sT); pierce = planeT; }
    vec3 glow = vec3(0.0);
    const int M = 22;
    float jj = jitterNoise();
    float ds = (t1 - t0) / float(M);
    for (int i = 0; i < M; i++) {
      float t = t0 + (float(i) + jj) * ds;
      vec3 p = o + d * t;
      float r = length(p.xz);
      vec2 at = vec2(p.x, p.z * gMorph.x);
      vec4 m = textureLod(uMap, at / 2.4 + 0.5, max(log2(max(pixel * t, 0.012) * 1700.0), 0.0));
      float flare = 1.0 + r * 0.8;
      float ys = exp(-abs(p.y / gMorph.w) / (0.016 * flare)) * 31.0 / flare;
      vec3 e = gMorph.z * mix(uCore, uDisk, smoothstep(0.08, 0.5, r)) * m.r * ys * 0.4 * uDiskGain;
      glow += e * ds * (meets && t > planeT ? sT : mix(vec3(1.0), sT, 0.12));
    }
    sum = glow + se * mix(vec3(1.0), sT, 0.45);
    T = sT;
    if (meets) atPlane = sT;
  }
  if (outside < 1.0 && t1 > t0) {
    vec3 insideSum = vec3(0.0), insideT = vec3(1.0);
    int N = int(56.0 + 48.0 * uQuality);
    float j = jitterNoise();
    bool inside = abs(o.y) < H && length(o.xz) < 1.3;
    float prev = t0;
    float mid = planeT > t0 && planeT < t1 ? planeT : -1.0;
    for (int i = 0; i < N; i++) {
      float f = (float(i) + 1.0) / float(N);
      float next;
      if (inside) next = mix(t0, t1, f * f);
      else if (mid > 0.0) {
        /* crowd the samples where the thin dust layer is */
        float s = (mid - t0) / (t1 - t0);
        if (f < s) { float k = 1.0 - f / max(s, 1e-5); next = mid - (mid - t0) * k * k; }
        else { float k = (f - s) / max(1.0 - s, 1e-5); next = mid + (t1 - mid) * k * k; }
      } else next = mix(t0, t1, f);
      float ds = next - prev;
      float t = prev + ds * j;
      prev = next;
      vec3 p = o + d * t;
      vec3 at = vec3(p.x, p.y / gMorph.w, p.z * gMorph.x);
      if (gMorph.y > 0.0) at.xz += vec2(sin(at.z * 4.1 + at.x * 2.0), cos(at.x * 3.3 - at.z * 1.7)) * gMorph.y * 0.22;
      float foot = max(max(pixel * t, ds * 0.03), pixel * t * 0.14 / max(abs(d.y), 0.035));
      vec4 m = textureLod(uMap, at.xz / 2.4 + 0.5, max(log2(foot * 1700.0), 0.0));
      float r = length(p.xz);
      float flare = 1.0 + r * 0.8;
      float ys = exp(-abs(at.y) / (0.016 * flare)) * 31.0 / flare;
      /* the gas and newborn stars lie in a far thinner sheet than the old ones */
      float yd = exp(-at.y * at.y / (0.000012 * flare)) * 163.0;
      float yy = exp(-at.y * at.y / 0.000016) * 140.0;
      vec3 old = mix(uCore, uDisk, smoothstep(0.08, 0.5, r));
      vec3 e = gMorph.z * (old * m.r * ys * 0.82 + (uYoung * m.b * yy * 0.72 + vec3(1.0, 0.24, 0.32) * m.a * yy * 0.95) * uClumps) * uDiskGain;
      vec3 sig = vec3(0.7, 1.0, 1.42) * m.g * yd * dustAmount * 1.55;
      vec3 a = exp(-sig * ds);
      insideSum += insideT * e * mix(vec3(ds), (1.0 - a) / max(sig, 1e-4), step(1e-3, sig));
      insideT *= a;
      if (mid > 0.0 && t < mid) atPlane = insideT;
    }
    sum = mix(insideSum, sum, outside);
    T = mix(insideT, T, outside);
  }
  /* central bulge: split into the part in front of the dust and the part behind */
  vec3 so = vec3(o.x, o.y * 1.75, o.z), sd = vec3(d.x, d.y * 1.75, d.z);
  float len = length(sd);
  sd /= len;
  float along = -dot(so, sd);
  float b = length(so + sd * max(along, 0.0));
  float k = b / bulgeSize;
  float core = (2.1 * exp(-k * k * 5.5) + 0.5 * exp(-k * 1.9) + 0.05 * exp(-k * 0.62) + 0.006 * exp(-k * 0.16)) * (0.25 + 0.75 * uDiskGain);
  float front = 1.0;
  if (planeT > 0.0) front = smoothstep(-1.6, 1.6, (planeT * len - along) / (bulgeSize * (1.0 + k)));
  else if (t1 > t0) front = 0.5;
  vec3 seen = mix(T, vec3(1.0), front);
  /* from beside the disc, feather the line between rays that meet it and rays that pass over */
  if (t1 > t0) seen = mix(seen, vec3(1.0), smoothstep(-0.075, 0.012, d.y * sign(o.y)) * (1.0 - outside));
  light = sum + uCore * core * seen * smoothstep(-0.12, 0.1, along);
  trans = T;
}
`;

const HERO_FS = `${HEAD}${NOISE}${VIEW}${SKY}${GALAXY_GLSL}
uniform vec3 uHome;
uniform vec3 uStarColor;
uniform vec4 uPlanets[4];
uniform vec3 uOrbitN;
uniform float uSystem;
void main() {
  vec3 d = viewRay();
  vec3 rel = uCamPos;
  vec3 o = uHome + rel;
  vec3 light, trans;
  float pierce;
  galaxy(o, d, uPix, 0.062, 1.0, light, trans, pierce);
  vec3 col = skyColor(d) * trans + light;
  /* a faint bridge of stripped stars and dust reaching to the companion */
  if (abs(d.y) > 1e-4) {
    float tb = (0.035 - o.y) / d.y;
    if (tb > 0.0) {
      vec2 q = (o + d * tb).xz;
      vec2 a = vec2(-0.66, 0.1), b = vec2(-1.16, 0.5);
      float h = clamp(dot(q - a, b - a) / dot(b - a, b - a), 0.0, 1.0);
      vec2 bow = vec2(-0.05, -0.1) * sin(h * PI);
      float off = length(q - mix(a, b, h) - bow);
      float strand = saturate(0.55 + fbm(vec3(q * 23.0, 3.0), 4) * 1.7);
      float w = mix(0.07, 0.03, h);
      col += mix(uDisk, vec3(0.75, 0.7, 0.68), 0.5) * exp(-off * off / (w * w)) * strand * strand * 0.0085 / max(abs(d.y), 0.3) * smoothstep(0.25, 0.8, length(rel)) * smoothstep(0.0, 0.25, h) * trans;
    }
  }
  /* a small companion swept up at the end of one arm */
  vec3 cc = vec3(-1.16, 0.07, 0.5) - o;
  float ca = dot(cc, d);
  if (ca > 0.0) {
    vec3 miss = cc - d * ca;
    miss.y *= 1.5;
    float cr = length(miss);
    float mott = 0.8 + 0.5 * fbm((o + d * ca) * 22.0, 4);
    col += vec3(1.0, 0.8, 0.6) * (0.55 * exp(-cr * cr * 900.0) + 0.12 * exp(-cr * 24.0) * mott + 0.012 * exp(-cr * 8.0)) * smoothstep(0.1, 0.6, length(rel)) * mix(vec3(1.0), trans, 0.5);
  }
  /* the disc keeps its true distance, so it stays sharp as the camera flies out */
  float depth = pierce > 0.0 && abs(o.y) > 0.03 ? pierce : FAR;
  /* the home system: a sun, four worlds and a thin veil of orbiting dust */
  float dist = length(rel);
  vec3 toStar = -rel / dist;
  float ang = atan(length(cross(d, toStar)), dot(d, toStar));
  const float RS = 8.0e-7;
  float disc = RS / dist;
  float flux = min(pow(7.0e-4 / dist, 0.72), 6.0);
  if (uSystem > 0.0) {
    float den = dot(d, uOrbitN);
    if (abs(den) > 1e-5) {
      float t = -dot(rel, uOrbitN) / den;
      if (t > 0.0) {
        vec3 q = rel + d * t;
        float r = length(q) / 3.2e-5;
        if (r < 2.6 && r > 0.08) {
          float lanes = 0.85 + 0.3 * noise(vec3(r * 7.0, 0.5, 2.0)) + 0.2 * noise(vec3(q * 2.6e5));
          float gap = 1.0 - 0.4 * (exp(-pow((r - 0.9) * 9.0, 2.0)) + exp(-pow((r - 1.45) * 7.0, 2.0)));
          float dens = smoothstep(0.08, 0.22, r) * smoothstep(2.6, 1.2, r) * max(lanes, 0.0) * gap;
          float fwd = 0.35 + 2.4 * pow(saturate(dot(d, toStar)), 12.0);
          col += uStarColor * dens * fwd * 0.0019 / (0.25 + r * r) / max(abs(den), 0.3) * uSystem;
        }
      }
    }
    for (int i = 0; i < 3; i++) {
      vec3 c = uPlanets[i].xyz - rel;
      float along = dot(c, d);
      if (along <= 0.0) continue;
      float miss = length(c - d * along) / along;
      float size = uPlanets[i].w / length(c);
      vec3 n = (d * along - c) / uPlanets[i].w;
      vec3 sunDir = normalize(-uPlanets[i].xyz);
      if (miss < size) {
        float h = sqrt(saturate(1.0 - dot(n, n)));
        vec3 nn = normalize(n - d * h);
        col = uStarColor * max(dot(nn, sunDir), 0.0) * vec3(0.5, 0.44, 0.38) * 1.5 + vec3(0.0005);
        depth = along;
      } else {
        float phase = saturate(0.55 - 0.45 * dot(sunDir, d));
        col += uStarColor * exp(-pow(miss / max(uPix * 0.8, size), 2.0)) * phase * min(size / uPix + 0.15, 1.0) * 0.7;
      }
    }
  }
  float core = 1.0 - smoothstep(disc - uPix, disc + uPix, ang);
  float pt = exp(-ang * ang / (uPix * uPix * 1.4));
  col += uStarColor * (core * 40.0 * step(uPix, disc) + pt * flux * 2.4 * step(disc, uPix));
  col += uStarColor * flux * (0.5 * exp(-ang / max(disc * 0.8, 0.0022)) + 0.035 * exp(-ang / max(disc * 4.0, 0.018)) + 0.0012 * exp(-ang / 0.15));
  fragColor = vec4(col, depth);
}`;

const VOID_FS = `${HEAD}${NOISE}${VIEW}${GALAXY_GLSL}
uniform vec4 uAt[7];
uniform vec4 uAxis[7];
uniform vec4 uStyle[7];
uniform vec4 uMorph[7];
uniform float uRich;
/* the deep field: faint, tiny, tilted galaxies of many colours */
vec3 field(vec3 d, float cells, float chance, float flux, float seed) {
  vec3 a = abs(d);
  vec2 uv; float face;
  if (a.x >= a.y && a.x >= a.z) { uv = d.yz / a.x; face = d.x > 0.0 ? 0.0 : 1.0; }
  else if (a.y >= a.z) { uv = d.xz / a.y; face = d.y > 0.0 ? 2.0 : 3.0; }
  else { uv = d.xy / a.z; face = d.z > 0.0 ? 4.0 : 5.0; }
  vec2 g = uv * cells, id = floor(g);
  vec3 h = hash33(vec3(id, face * 13.0 + seed));
  if (h.z > chance) return vec3(0.0);
  vec3 k = hash33(vec3(id.yx + 5.0, face * 29.0 + seed));
  vec2 q = (g - id - 0.25 - 0.5 * h.xy) / cells;
  float an = k.x * 6.283;
  q = mat2(cos(an), -sin(an), sin(an), cos(an)) * q;
  float size = max(uPix * (0.55 + 2.4 * pow(k.y, 6.0)), 1e-6);
  float squash = 0.22 + 0.78 * k.z;
  float r = length(q / vec2(size, max(size * squash, uPix * 0.55)));
  if (r > 5.0) return vec3(0.0);
  float hue = fract(k.x * 7.13 + h.x);
  vec3 col = hue < 0.45 ? vec3(1.0, 0.76, 0.52) : hue < 0.65 ? vec3(1.0, 0.5, 0.3) : hue < 0.85 ? vec3(0.9, 0.92, 1.0) : vec3(0.55, 0.7, 1.0);
  return col * (exp(-r * r) + 0.1 * exp(-r)) * flux * min(pow(max(fract(h.x * 91.7), 0.02), -0.7), 12.0) * 0.2;
}
/* resolved neighbours of the deep field: little tilted discs with cores, some with arms */
vec3 islets(vec3 d, float cells, float chance, float flux, float seed) {
  vec3 a = abs(d);
  vec2 uv; float face;
  if (a.x >= a.y && a.x >= a.z) { uv = d.yz / a.x; face = d.x > 0.0 ? 0.0 : 1.0; }
  else if (a.y >= a.z) { uv = d.xz / a.y; face = d.y > 0.0 ? 2.0 : 3.0; }
  else { uv = d.xy / a.z; face = d.z > 0.0 ? 4.0 : 5.0; }
  vec2 g = uv * cells, id = floor(g);
  vec3 h = hash33(vec3(id, face * 41.0 + seed));
  if (h.z > chance) return vec3(0.0);
  vec3 k = hash33(vec3(id.yx + 9.0, face * 23.0 + seed));
  float size = (0.025 + 0.15 * pow(k.y, 3.0)) / cells;
  vec2 q = (g - id - 0.3 - 0.4 * h.xy) / cells;
  float an = k.x * 6.283;
  q = mat2(cos(an), -sin(an), sin(an), cos(an)) * q;
  float squash = 0.12 + 0.88 * pow(k.z, 0.8);
  vec2 e = q / vec2(size, size * squash);
  float r = length(e);
  if (r > 3.6) return vec3(0.0);
  float kind = fract(h.x * 13.7 + k.x);
  float th = atan(e.y, e.x);
  float core = exp(-r * r * 9.0) * 1.6 + exp(-r * 3.2) * 0.35;
  float disc = exp(-r * r * 1.1);
  vec3 col;
  if (kind < 0.34) col = vec3(1.0, 0.72, 0.46) * (core + 0.25 * disc);
  else if (kind < 0.5) col = vec3(1.0, 0.42, 0.24) * (core * 0.6 + 0.3 * disc);
  else if (kind < 0.8) {
    float arm = pow(0.5 + 0.5 * cos(2.0 * th - log(r + 0.08) * 6.5), 2.0);
    col = vec3(1.0, 0.82, 0.6) * core + vec3(0.55, 0.66, 1.0) * disc * (0.12 + 0.8 * arm) * smoothstep(0.15, 0.5, r);
  } else col = vec3(0.6, 0.72, 1.0) * disc * saturate(noise(vec3(e * 1.1, h.x * 40.0)) * 0.9 + 0.55) * 0.5;
  float lane = squash < 0.35 ? 1.0 - 0.7 * exp(-pow(e.y * 5.0 - 0.6, 2.0)) : 1.0;
  float soft = saturate(size / (uPix * 1.6));
  return col * lane * soft * flux * (0.25 + 1.5 * pow(k.y, 2.0) + 0.5 * fract(h.y * 31.0));
}
void main() {
  vec3 d = viewRay();
  /* a richer patch of the field, which the drifting camera slowly finds */
  float rich = 0.55 + 1.5 * smoothstep(0.55, 0.99, dot(d, normalize(vec3(uRich, 0.16, -1.0))));
  vec3 col = islets(d, 13.0, 0.3 * rich, 0.095, 11.0) + islets(d, 31.0, 0.29 * rich, 0.065, 12.0) + islets(d, 68.0, 0.22 * rich, 0.042, 13.0);
  col += field(d, 46.0, 0.34, 0.13, 1.0) + field(d, 130.0, 0.4, 0.042, 2.0) + field(d, 330.0, 0.44, 0.014, 3.0) * rich;
  /* barely-there filaments of the cosmic web */
  vec3 w = vec3(fbm(d * 4.0, 4), fbm(d * 4.0 + 9.0, 4), fbm(d * 4.0 + 21.0, 4));
  col += vec3(0.1, 0.14, 0.26) * pow(saturate(1.0 - abs(fbm(d * 3.0 + w * 2.0, 5)) * 3.2), 5.0) * 0.0016;
  col += vec3(0.00009, 0.00011, 0.0002);
  float depth = FAR;
  /* galaxies, nearest composited last (the array is sorted far to near) */
  for (int i = 0; i < 7; i++) {
    float size = uAt[i].w;
    if (size <= 0.0) continue;
    vec3 c = uAt[i].xyz;
    vec3 n = uAxis[i].xyz;
    vec3 x = normalize(cross(n, vec3(0.31, 0.2, 0.93)));
    vec3 z = cross(x, n);
    float spin = uAxis[i].w;
    vec3 xr = x * cos(spin) + z * sin(spin), zr = z * cos(spin) - x * sin(spin);
    vec3 rel = (uCamPos - c) / size;
    vec3 o = vec3(dot(rel, xr), dot(rel, n), dot(rel, zr));
    vec3 ld = vec3(dot(d, xr), dot(d, n), dot(d, zr));
    float miss = length(o - ld * dot(o, ld));
    if (miss > 2.2 || dot(o, ld) > 1.3) continue;
    vec3 light, trans;
    gMorph = uMorph[i];
    float pierce;
    galaxy(o, ld, uPix, uStyle[i].x, uStyle[i].y, light, trans, pierce);
    if (pierce > 0.0 && dot(light, vec3(1.0)) > 0.004) depth = pierce * size;
    col = col * trans + light * uStyle[i].z * mix(vec3(1.0), vec3(1.0, 0.82, 0.64), uStyle[i].w);
  }
  fragColor = vec4(col, depth);
}`;

/* ---- the stars themselves, as points ---- */
const STAR_VS = `#version 300 es
precision highp float;
precision highp int;
uniform vec3 uCamPos;
uniform mat3 uCamRot;
uniform float uTanHalf;
uniform vec2 uRes;
uniform vec2 uJitter;
uniform sampler2D uMap;
uniform vec3 uHome;
uniform int uMode;
uniform float uCount;
uniform float uScale;
uniform float uGain;
uniform mat3 uFrame3;
uniform vec3 uCenter;
uniform vec3 uYoung;
uniform vec3 uCore;
out vec3 vColor;
uint pcg(uint v) { uint s = v * 747796405u + 2891336453u; uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
uint gSeed;
float rnd(uint k) { return float(pcg(gSeed * 8u + k)) / 4294967295.0; }
void main() {
  vec3 world;
  vec3 color;
  float flux;
  /* two stars in five belong to a cluster, and share the draw that places it */
  bool clustered = uMode == 0 && gl_VertexID % 5 < 2;
  uint member = uint(gl_VertexID) / 5u;
  gSeed = clustered ? (member / 28u) * 7u + 3000001u : uint(gl_VertexID);
  if (uMode == 0) {
    /* place stars by rejection against the structure map */
    float best = -1.0; vec2 p = vec2(0.0); vec4 m = vec4(0.0);
    for (uint a = 0u; a < 4u; a++) {
      float r = -log(1.0 - rnd(a * 2u + 11u * a) * 0.955) * 0.34;
      float th = rnd(a * 2u + 1u + 11u * a) * 6.2831853;
      vec2 q = r * vec2(cos(th), sin(th));
      vec4 s = textureLod(uMap, q / 2.4 + 0.5, 1.0);
      float want = (clustered ? s.b * 3.0 + s.a * 2.0 + s.r * 0.12 : s.r + s.b * 1.6 + s.a) * exp(r * 2.5);
      float score = want / (rnd(20u + a) + 0.02);
      if (score > best) { best = score; p = q; m = s; }
    }
    float tight = 0.0015 + 0.006 * rnd(40u);
    float strength = 0.45 + 2.2 * pow(rnd(41u), 3.0);
    if (clustered) {
      gSeed = uint(gl_VertexID);
      float rr = sqrt(-2.0 * log(rnd(42u) + 1e-5)) * tight, aa = rnd(43u) * 6.2831853;
      p += rr * vec2(cos(aa), sin(aa));
    }
    float u1 = rnd(31u), u2 = rnd(32u);
    float gauss = sqrt(-2.0 * log(u1 + 1e-6)) * cos(6.2831853 * u2);
    float r = length(p);
    vec3 local = vec3(p.x, gauss * (clustered ? 0.0016 : 0.007 * (1.0 + r)), p.y);
    float blue = clamp(m.b / (m.r + m.b + 0.001) * 2.2, 0.0, 1.0);
    float pick = rnd(33u);
    color = mix(mix(uCore, vec3(1.0, 0.93, 0.86), smoothstep(0.05, 0.55, r)), uYoung * 1.25, step(pick, blue));
    if (pick > 0.985) color = vec3(1.0, 0.4, 0.45);
    flux = pow(max(rnd(34u), 0.004), -0.62) * 0.07;
    if (clustered) {
      color = mix(color, rnd(44u) < 0.24 ? vec3(1.1, 0.36, 0.46) : uYoung * 0.85 + 0.34, 0.78);
      flux *= strength * (0.2 + 1.15 * smoothstep(0.16, 0.34, r));
    }
    /* dust between this star and the eye */
    vec3 w = uCenter + uFrame3 * local * uScale;
    vec3 eye = transpose(uFrame3) * (uCamPos + uHome - uCenter) / uScale;
    float shade = 1.0;
    if (eye.y * local.y < 0.0) {
      float f = local.y / (local.y - eye.y);
      vec3 x = mix(local, eye, f);
      shade = exp(-textureLod(uMap, x.xz / 2.4 + 0.5, 2.0).g * 2.6);
    } else shade = exp(-m.g * 0.8);
    flux *= shade * smoothstep(1.2, 0.7, r);
    world = w - uHome;
  } else {
    /* neighbours of the home star, nested shells for parallax at every scale */
    int level = gl_VertexID % 5;
    float radius = 0.00022 * pow(7.0, float(level));
    vec3 h = vec3(rnd(1u), rnd(2u), rnd(3u)) * 2.0 - 1.0;
    world = h * radius * vec3(1.0, level > 2 ? 0.25 : 0.8, 1.0);
    float dist = distance(world, uCamPos);
    float cam = length(uCamPos);
    flux = pow(max(rnd(4u), 0.003), -0.66) * 0.06 * min(pow(radius * 0.55 / max(dist, 1e-7), 1.6), 5.0);
    flux *= 1.0 - smoothstep(radius * 2.5, radius * 9.0, cam);
    flux *= smoothstep(radius * 0.015, radius * 0.1, dist) * step(radius * 0.08, length(world));
    float t = rnd(5u);
    color = t < 0.2 ? vec3(0.62, 0.74, 1.0) : t < 0.6 ? vec3(0.95, 0.96, 1.0) : t < 0.82 ? vec3(1.0, 0.88, 0.7) : vec3(1.0, 0.65, 0.42);
  }
  vec3 v = transpose(uCamRot) * (world - uCamPos);
  float z = -v.z;
  vec2 clip = vec2(v.x * uRes.y / uRes.x, v.y) / uTanHalf - uJitter * 2.0 / uRes * z;
  gl_Position = z > 1e-7 ? vec4(clip, 0.0, z) : vec4(2.0, 2.0, 2.0, 1.0);
  float px = flux * uGain * (uRes.y / 1080.0);
  float size = clamp(1.7 + sqrt(max(px - 0.5, 0.0)) * 1.2, 1.7, 6.0);
  gl_PointSize = size;
  vColor = color * px * 2.6 / (size * size) * 1.9;
}`;

const STAR_FS = `#version 300 es
precision highp float;
in vec3 vColor;
out vec4 fragColor;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  fragColor = vec4(vColor * exp(-dot(q, q) * 3.2), 0.0);
}`;

const LOOKS = [
  { core: [1.0, 0.76, 0.5], disk: [0.62, 0.6, 0.66], young: [0.38, 0.55, 1.0] },
  { core: [1.0, 0.84, 0.62], disk: [0.55, 0.62, 0.75], young: [0.4, 0.68, 1.0] },
  { core: [1.0, 0.66, 0.42], disk: [0.72, 0.55, 0.52], young: [0.5, 0.52, 1.0] },
  { core: [0.96, 0.84, 0.72], disk: [0.5, 0.62, 0.66], young: [0.34, 0.74, 0.92] },
];

class GalaxyScene extends Scene {
  constructor(engine, seed) {
    super(engine, seed);
    this.mapProgram = engine.program('galaxymap', MAP_FS);
    let p = engine.programs.get('galaxystars');
    if (!p) {
      p = new Program(engine.gl, STAR_FS, STAR_VS, 'galaxystars');
      engine.programs.set('galaxystars', p);
    }
    this.points = p;
    this.look = LOOKS[seed % 4];
    this.random = rng(seed + 711);
    this.mirror = seed === 0 ? 1 : this.random() < 0.5 ? -1 : 1;
  }

  *bake() {
    const e = this.e;
    const n = 4096;
    this.map = this.own(yield* bake2D(e, this.mapProgram, n, n, { uSeed: 4.2 + (this.seed % 17) * 2.3, uWind: WIND }, { tile: 512 }));
  }

  /** Points are drawn after temporal reconstruction: exact, with nothing smeared. */
  drawStars(f, extra, count) {
    const { gl } = this.e;
    f.target.bind(f.iw, f.ih);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    this.points.use({
      ...f.uniforms,
      uMap: this.map,
      uHome: [0, 0, 0],
      uMode: 0,
      uScale: 1,
      uGain: 1,
      uCenter: [0, 0, 0],
      uFrame3: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      uYoung: this.look.young,
      uCore: this.look.core,
      ...extra,
    });
    gl.bindVertexArray(gl.emptyVAO);
    gl.drawArrays(gl.POINTS, 0, count);
    gl.disable(gl.BLEND);
  }
}

export class Insignificance extends GalaxyScene {
  constructor(engine, seed) {
    super(engine, seed);
    this.main = engine.program('galaxyhero', HERO_FS);
    const r = 0.56;
    const th = WIND * Math.log(r + 0.03) + (seed === 0 ? 0.14 : this.random() * 0.3);
    this.home = [r * Math.cos(th), 0.0025, r * Math.sin(th)];
    this.orbitN = normalize([0.28 * this.mirror, 0.93, 0.24]);
  }

  *bake() {
    yield* super.bake();
    this.skyTex = yield* this.sky({ pole: [0, 1, 0], core: normalize(scale(this.home, -1)), seed: 91 + this.seed });
  }

  /** Camera positions are measured from the home star to keep float precision. */
  view(u) {
    const m = this.mirror;
    const keys = [[0, 0], [0.14, 0.17], [0.3, 0.46], [0.46, 0.68], [0.64, 0.83], [0.84, 0.96], [1, 1]];
    const k = Math.max(1, keys.findIndex((p) => p[0] >= u));
    const hermite = (i) => (keys[Math.min(i + 1, keys.length - 1)][1] - keys[Math.max(i - 1, 0)][1]) / (keys[Math.min(i + 1, keys.length - 1)][0] - keys[Math.max(i - 1, 0)][0]);
    const [x0, y0] = keys[k - 1];
    const [x1, y1] = keys[k];
    const s = clamp((u - x0) / (x1 - x0));
    const h = x1 - x0;
    const travel = clamp((2 * s ** 3 - 3 * s ** 2 + 1) * y0 + (s ** 3 - 2 * s ** 2 + s) * h * hermite(k - 1) * 0.8 + (-2 * s ** 3 + 3 * s ** 2) * y1 + (s ** 3 - s ** 2) * h * hermite(k) * 0.8);
    const dist = logMix(9.5e-5, 2.5, travel);
    const out = Math.atan2(this.home[0], this.home[2]) * (180 / Math.PI);
    const az = out + m * mix(13, -26, glide(u, 0.5));
    const el = mix(3.6, 19, smooth(0.03, 0.22, u)) + smooth(0.14, 0.58, u) * 33;
    const dir = dirFrom(az, el);
    const toCentre = smooth(0.2, 0.68, travel);
    const target = scale(this.home, -toCentre);
    const pos = add(dir.map((v) => v * dist), scale(target, smooth(0.8, 1, travel) * 0.3));
    /* climb clear of the disc in the middle of the flight, so the arms open out below */
    pos[1] += 0.46 * smooth(0.27, 0.56, u) * (1 - smooth(0.68, 0.98, u));
    const f = normalize(sub(target, pos));
    const right = normalize(cross(f, [0, 1, 0]));
    const up = cross(right, f);
    const offset = Math.hypot(...sub(target, pos)) * mix(0.16, 0.13, toCentre);
    return {
      pos,
      look: add(target, add(scale(right, -m * offset), scale(up, -offset * 0.25))),
      roll: m * mix(0.12, -0.2, glide(u)),
      fov: 46,
      /* the eye opens wide inside the dim disc, and stops down as the whole galaxy appears */
      exposure: mix(1.0, 1.08, travel) + 1.1 * smooth(0.02, 0.14, travel) * (1 - smooth(0.2, 0.52, travel)) + 0.75 * smooth(0.45, 0.66, travel) * (1 - smooth(0.78, 0.95, travel)),
      bloom: 0.075,
      saturation: 1.04,
      float: 0.0006,
      distance: dist,
    };
  }

  uniforms(f) {
    const l = this.look;
    const v = f.shot.view;
    const n = this.orbitN;
    const a = normalize(cross(n, [0, 0, 1]));
    const b = cross(n, a);
    const planets = new Float32Array(16);
    [
      [0.52, 0.6, 3.4e-7],
      [0.9, 3.9, 4.6e-7],
      [1.45, 2.3, 5.5e-7],
      [2.3, 5.1, 7.2e-7],
    ].forEach(([r, phase, size], i) => {
      const t = phase + (f.time * 0.012) / Math.pow(r, 1.5);
      const p = add(scale(a, Math.cos(t) * r * 3.2e-5), scale(b, Math.sin(t) * r * 3.2e-5));
      planets.set([...p, size], i * 4);
    });
    return {
      uMap: this.map,
      uHome: this.home,
      uCore: l.core,
      uDisk: l.disk,
      uYoung: l.young,
      uStarColor: [1.0, 0.9, 0.76],
      uPlanets: planets,
      uOrbitN: n,
      uSystem: 1 - smooth(6e-4, 4e-3, v.distance),
      uDiskGain: 0.44 - 0.23 * smooth(0.0012, 0.012, v.distance) + 0.89 * smooth(0.03, 0.9, v.distance),
      uClumps: 0.4 + 0.6 * smooth(0.012, 0.2, v.distance),
      uSky: this.skyTex,
      uSkyGain: 0.8 * (1 - smooth(0.002, 0.07, v.distance)) + 1.7 * (1 - smooth(0.00025, 0.012, v.distance)) + 0.02,
      uStarGain: 0.95 * (1 - smooth(0.05, 0.9, v.distance)) + 0.12,
    };
  }

  render(f) {
    f.target.bind(f.iw, f.ih);
    const u = this.uniforms(f);
    this.main.use({ ...f.uniforms, ...u });
    drawFullscreen(this.e.gl);
  }

  late(f) {
    const d = f.shot.view.distance;
    /* from within the disc its stars would collapse into a hard line, so they wait */
    const clear = 0.22 + 0.78 * smooth(0.006, 0.045, d);
    this.drawStars(f, { uHome: this.home, uGain: (0.025 + 0.055 * smooth(0.02, 0.12, d) + 0.17 * smooth(0.14, 1.1, d)) * clear }, 950000);
    this.drawStars(f, { uHome: this.home, uMode: 1, uGain: 1 }, 26000);
  }
}

export class Between extends GalaxyScene {
  constructor(engine, seed) {
    super(engine, seed);
    this.main = engine.program('galaxyvoid', VOID_FS);
    const r = this.random;
    const m = this.mirror;
    /* [position, size, axis, spin, bulge, dust, brightness, warmth] */
    const list = [
      [[9 * m, 13, -70], 1.5, [0.2, 0.9, 0.4], 2.0, 0.06, 0.8, 0.75, 0.3],
      [[-33 * m, -12, -66], 1.3, [-0.5, 0.55, 0.65], 0.7, 0.2, 0.2, 0.55, 0.9],
      [[27 * m, -12, -52], 0.85, [0.7, 0.2, 0.68], 4.0, 0.05, 1.0, 0.55, 0.0],
      /* a close pair, caught mid-encounter */
      [[-11.6 * m, 4.3, -27], 0.92, [0.25 * m, 0.55, 0.8], 1.2, 0.07, 1.3, 0.55, 0.1],
      [[-9.2 * m, 5.5, -28.5], 0.62, [0.6, 0.35, 0.72], 4.4, 0.28, 0.2, 0.5, 0.85],
      /* the island we drift past: a great edge-on disc with its dust lane */
      [[6.6 * m, -1.25, -15.5], 3.5, [-0.2 * m, 0.975, 0.105], 0.4, 0.27, 2.9, 0.78, 0.5],
      [[-19 * m, -4.6, -31], 2.2, [0.34 * m, 0.7, 0.6], 3.4, 0.06, 1.5, 0.7, 0.12],
    ];
    /* no two alike: [handedness, disturbance, disc light, thickness] */
    const morph = [
      [-1, 0.2, 0.9, 1.0], [1, 0, 0.07, 3.0], [-1, 0.9, 1.25, 1.6], [1, 0.45, 1.1, 1.1], [1, 0, 0.1, 3.5], [1, 0, 0.85, 1.0], [-1, 0.12, 0.95, 1.0],
    ];
    this.morph = new Float32Array(morph.flat());
    this.at = new Float32Array(28);
    this.axis = new Float32Array(28);
    this.style = new Float32Array(28);
    this.list = list.map(([p, size, n, spin, bulge, dust, gain, warm], i) => {
      const jitter = seed === 0 ? [0, 0, 0] : [(r() - 0.5) * 5, (r() - 0.5) * 3, (r() - 0.5) * 6];
      const pos = add(p, jitter);
      const axis = normalize(n);
      const s = seed === 0 ? spin : spin + r() * 6;
      this.at.set([...pos, size], i * 4);
      this.axis.set([...axis, s], i * 4);
      this.style.set([bulge, dust, gain, warm], i * 4);
      return { pos, size, axis, spin: s };
    });
  }

  view(u) {
    const m = this.mirror;
    const g = glide(u, 0.8);
    return {
      pos: [m * mix(-3.2, 3.4, g), mix(0.9, -0.3, g), mix(8.5, 0.2, g)],
      look: [m * mix(5.4, -5.6, g), mix(-0.2, 1.1, g), -22],
      roll: m * mix(-0.09, 0.015, g),
      fov: 47,
      exposure: 1.1,
      bloom: 0.08,
      contrast: 0.08,
      vignette: 0.36,
      float: 0.0005,
    };
  }

  uniforms() {
    return {
      uMap: this.map,
      uDiskGain: 1,
      uClumps: 1,
      uRich: -0.42 * this.mirror,
      uCore: this.look.core,
      uDisk: this.look.disk,
      uYoung: this.look.young,
      uAt: this.at,
      uMorph: this.morph,
      uAxis: this.axis,
      uStyle: this.style,
    };
  }

  render(f) {
    f.target.bind(f.iw, f.ih);
    this.main.use({ ...f.uniforms, ...this.uniforms() });
    drawFullscreen(this.e.gl);
  }

  late(f) {
    /* grain for the nearest island */
    const g = this.list[5];
    const x = normalize(cross(g.axis, [0.31, 0.2, 0.93]));
    const z = cross(x, g.axis);
    const xr = add(scale(x, Math.cos(g.spin)), scale(z, Math.sin(g.spin)));
    const zr = sub(scale(z, Math.cos(g.spin)), scale(x, Math.sin(g.spin)));
    this.drawStars(f, { uCenter: g.pos, uScale: g.size, uFrame3: [...xr, ...g.axis, ...zr], uGain: 0.075 }, 160000);
  }
}
