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
import { Backdrop } from './between.js';
import { dirFrom, add, sub, scale, normalize, cross, dot, mix, mix3, logMix, glide, smooth, clamp, rng } from '../engine/math.js';

const WIND = 3.1;

/* The structure map is read out of Hubble's M51: where the old stars, the dust, the young blue
   clusters and the pink star-forming gas are, so the volume, the stars and the
   dust all follow the real galaxy. */
const MAP_FS = `${HEAD}
uniform sampler2D uImg;
uniform vec2 uSize2;
vec3 lin(vec2 uv, float lod) { return textureLod(uImg, uv, lod).rgb; }
void main() {
  vec2 uv = gl_FragCoord.xy / uSize2;
  vec3 c = lin(uv, 0.0);
  vec3 near = lin(uv, 2.5);
  vec3 wide = lin(uv, 4.5);
  float l = dot(c, vec3(0.3, 0.55, 0.15)), ln = dot(near, vec3(0.3, 0.55, 0.15)), lw = dot(wide, vec3(0.3, 0.55, 0.15));
  float r2 = length(uv - 0.5) * 2.0;
  float blue = max(c.b - c.r * 0.9 - c.g * 0.12, 0.0) * 4.0;
  float pink = max(c.r - c.g * 1.25 - c.b * 0.25, 0.0) * 5.5;
  /* lanes are where the picture is darker and browner than its surroundings */
  float lane = saturate((ln - l) / max(ln, 0.015) * 1.6 + (c.r - c.b) * 0.6 - 0.1) * smoothstep(0.015, 0.09, ln);
  float old = pow(max(ln, 0.0), 0.8) * 1.3 * (1.0 - 0.6 * saturate(blue + pink));
  fragColor = vec4(old, lane * 2.2, saturate(blue * smoothstep(0.02, 0.12, ln)), saturate(pink));
}`;

/** Needs VIEW. Emission and transmittance of one galaxy, in its own units. */
const GALAXY_GLSL = `
uniform sampler2D uMap;
uniform sampler2D uImg;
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
  float foot = pixel * t / mix(slant, 1.0, 0.55 * smoothstep(0.1, 0.5, slant));
  vec4 m = textureLod(uMap, at / 2.4 + 0.5, max(log2(foot * 850.0), 0.0));
  float lr = log(r + 0.03);
  float ph = atan(at.y, at.x) - 3.1 * lr;
  vec3 bend = noise3(vec3(at * 13.0, 5.0));
  float f1 = fbmLod(vec3(cos(ph) * 19.0, sin(ph) * 19.0, lr * 37.0) + bend * 2.4, foot * 40.0 / max(r, 0.12), 5, 0.62);
  float f2 = fbmLod(vec3(at * 78.0, 3.0) + bend * 2.6 + f1 * 2.4, foot * 78.0, 5, 0.66);
  float f3 = fbmLod(vec3(at * 340.0, 7.0) + f2 * 1.5, foot * 340.0, 3, 0.66);
  float feather = pow(saturate(1.0 - abs(f1 + f2 * 0.85) * 2.9), 3.0);
  float body = smoothstep(0.03, 0.14, r) * smoothstep(1.12, 0.62, r);
  float dust = m.g * max(0.3 + 1.45 * feather + f2 * 1.5 + f3 * 0.8, 0.0) + feather * body * (0.05 + m.r * 0.5) * saturate(0.5 + f2 * 2.0);
  T = exp(-vec3(0.68, 1.0, 1.45) * (m.g * 0.9 + dust * 0.25) * dustAmount * 1.1 / pow(slant, 0.7));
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
  vec3 real = textureLod(uImg, at / 2.4 + 0.5, max(log2(foot * 1700.0), 0.0)).rgb;
  /* the real colours, with grain and cluster detail finer than the picture resolves */
  float grain = max(1.0 + (f2 * 0.8 + f3 * 1.1) * 0.55, 0.1);
  float spark = (k2 * 5.0 + k1 * 2.0) * keep2 * saturate(m.b * 2.0 + m.a * 1.2);
  e = real * grain * 1.0 + (uYoung * spark * 0.4 + vec3(1.0, 0.3, 0.4) * m.a * spark * 0.5) * uClumps;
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
  float outside = smoothstep(0.012, 0.05, abs(o.y)) * (gMorph.w < 1.8 ? 1.0 : 0.25);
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
      vec4 m = textureLod(uMap, at / 2.4 + 0.5, max(log2(max(pixel * t, 0.012) * 850.0), 0.0));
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
      vec4 m = textureLod(uMap, at.xz / 2.4 + 0.5, max(log2(foot * 850.0), 0.0));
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
uniform sampler2D uCompanion;
uniform vec3 uStarColor;
uniform vec4 uPlanets[4];
uniform vec3 uOrbitN;
uniform float uSystem;
uniform float uPresence;
/* one world close to home, passed on the way out: xyz place, w radius */
uniform vec4 uWorld;
void main() {
  vec3 d = viewRay();
  vec3 rel = uCamPos;
  vec3 o = uHome + rel;
  vec3 light, trans;
  float pierce;
  galaxy(o, d, uPix, 0.062, 1.0, light, trans, pierce);
  /* from inside, the real Milky Way is the sky; the whole galaxy takes over as we rise out of it */
  light *= uPresence;
  trans = mix(vec3(1.0), trans, uPresence);
  vec3 col = skyColor(d) * trans + light;
  /* NGC 5195, the real companion, where Hubble photographed it: a little way off one arm */
  {
    const vec3 AT = vec3(1.075, -0.04, -0.277);
    /* the bridge: the arm that reaches across to it, a ragged stream of stars crossed by dust */
    float tb = abs(d.y) > 1e-4 ? (AT.y * 0.5 - o.y) / d.y : -1.0;
    if (tb > 0.0 && abs(o.y) > 0.03) {
      vec2 q = (o + d * tb).xz;
      vec2 a = vec2(0.46, -0.49), bow = vec2(0.82, -0.52), z = AT.xz + vec2(-0.04, -0.04);
      float best = 9.0, along = 0.0;
      for (int i = 0; i <= 12; i++) {
        float s = float(i) / 12.0;
        vec2 on = mix(mix(a, bow, s), mix(bow, z, s), s);
        float dd = length(q - on);
        if (dd < best) { best = dd; along = s; }
      }
      float ragged = fbm(vec3(q * 17.0, 3.0), 5);
      float wide = 0.07 + 0.04 * ragged + 0.025 * along;
      float stream = exp(-pow(best / wide, 2.0)) * smoothstep(0.0, 0.3, along);
      float lane = saturate(1.0 - abs(fbm(vec3(q * 19.0 + ragged * 2.0, 8.0), 3) * 0.7 + (best - 0.018) * 14.0) * 1.8);
      float stars_ = max(0.55 + ragged * 1.7 + 0.9 * noise(vec3(q * 130.0, 1.0)), 0.0);
      float thick = 1.0 / max(abs(d.y), 0.35);
      col = col * (1.0 - 0.3 * stream * lane) + vec3(0.42, 0.37, 0.33) * stream * stars_ * (1.0 - 0.85 * lane) * 0.13 * thick * uPresence;
    }
    vec3 cc = AT - o;
    float ca = dot(cc, d);
    if (ca > 0.0) {
      /* turned with the disc, so its dust lane still points back along the arm */
      vec3 ex = normalize(vec3(1.0, 0.0, 0.0) - d * d.x);
      vec3 ey = vec3(0.0, 0.0, -1.0) + d * d.z;
      ey = normalize(ey - ex * dot(ey, ex));
      vec3 q = o + d * ca - AT;
      float shown = smoothstep(0.15, 0.7, length(rel)) * uPresence;
      /* a wide, faint envelope of stars torn loose by the encounter */
      col += vec3(0.5, 0.42, 0.33) * (0.016 * exp(-dot(q, q) / 0.045) + 0.0035 * exp(-dot(q, q) / 0.2)) * shown;
      vec2 uv = vec2(dot(q, ex), dot(q, ey)) / 1.02 + 0.5;
      /* its outline is broken by what the encounter has pulled out of it */
      uv += noise3(vec3(uv * 9.0, 4.0)).xy * 0.035 * smoothstep(0.12, 0.38, length(uv - 0.5));
      if (all(greaterThan(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0)))) {
        vec3 c = textureLod(uCompanion, vec2(uv.x, 1.0 - uv.y), max(log2(uPix * ca * 1100.0), 0.0)).rgb;
        /* the picture's black is not quite black, and its square must never show */
        c = max(c - 0.0022, 0.0) * smoothstep(0.5, 0.3, length(uv - 0.5));
        col += c * 1.08 * shown * mix(vec3(1.0), trans, 0.55);
      }
    }
  }
  /* the disc keeps its true distance, so it stays sharp as the camera flies out */
  float depth = pierce > 0.0 && abs(o.y) > 0.03 && uPresence > 0.35 ? pierce : FAR;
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
        float rim = pow(1.0 - h, 3.0) * saturate(0.35 - 0.65 * dot(sunDir, d));
        col = col * 0.1 + uStarColor * (max(dot(nn, sunDir), 0.0) * vec3(0.5, 0.44, 0.38) * 1.5 + vec3(0.55, 0.62, 0.75) * rim * 0.5);
        depth = along;
      } else {
        float phase = saturate(0.55 - 0.45 * dot(sunDir, d));
        col += uStarColor * exp(-pow(miss / max(uPix * 0.8, size), 2.0)) * phase * min(size / uPix + 0.15, 1.0) * 0.7;
      }
    }
  }
  {
    vec3 c = uWorld.xyz - rel;
    float along = dot(c, d);
    if (along > 0.0 && uSystem > 0.0) {
      float miss = length(c - d * along);
      float R = uWorld.w;
      float edge = uPix * along;
      vec3 sunDir = normalize(-uWorld.xyz);
      float forward = saturate(0.5 - 0.5 * dot(sunDir, d) * -1.0);
      if (miss < R + edge) {
        vec3 nn = normalize((d * along - c) / R - d * sqrt(max(1.0 - miss * miss / (R * R), 0.0)));
        float mu = dot(nn, sunDir);
        float lat = dot(nn, uOrbitN);
        float band = 0.78 + 0.3 * noise(vec3(lat * 26.0, 3.0, 1.0)) + 0.16 * noise(nn * 17.0 + vec3(0.0, lat * 40.0, 0.0));
        vec3 ground = uStarColor * vec3(0.62, 0.5, 0.4) * band * max(mu + 0.05, 0.0) * 2.6;
        float rim = pow(saturate(miss / R), 12.0) * smoothstep(-0.35, 0.3, mu);
        vec3 world = ground + vec3(0.58, 0.68, 0.95) * rim * (0.2 + 1.05 * forward) + vec3(0.004, 0.0046, 0.006) * band;
        col = mix(col, world, saturate((R + edge - miss) / (2.0 * edge)));
        depth = min(depth, along);
      }
      vec3 nn = normalize(d * along - c);
      col += vec3(0.45, 0.6, 1.0) * exp(-max(miss - R, 0.0) / (R * 0.045)) * step(R, miss) * smoothstep(-0.2, 0.75, dot(nn, sunDir)) * (0.06 + 0.55 * forward);
    }
  }
  float core = 1.0 - smoothstep(disc - uPix, disc + uPix, ang);
  float pt = exp(-ang * ang / (uPix * uPix * 1.4));
  col += uStarColor * (core * 40.0 * step(uPix, disc) + pt * flux * 2.4 * step(disc, uPix));
  /* the camera's own diffraction, as a long lens gives a bright star */
  vec2 s = (transpose(uCamRot) * (d - toStar)).xy;
  float spikes = 0.0;
  for (int k = 0; k < 3; k++) {
    float a = 0.52 + float(k) * 1.0472;
    vec2 q = vec2(s.x * cos(a) + s.y * sin(a), -s.x * sin(a) + s.y * cos(a));
    spikes += exp(-abs(q.y) / (uPix * 0.9)) * exp(-abs(q.x) / 0.028);
  }
  col += uStarColor * flux * spikes * 0.05 * step(0.0, -dot(rel, d));
  col += uStarColor * flux * (0.5 * exp(-ang / max(disc * 0.8, 0.0022)) + 0.035 * exp(-ang / max(disc * 4.0, 0.018)) + 0.0012 * exp(-ang / 0.15));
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
uniform sampler2D uImg;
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
    vec3 seen = textureLod(uImg, p / 2.4 + 0.5, 2.0).rgb;
    color = mix(color, normalize(seen + 0.015) * 1.25, 0.55);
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
    this.image = this.own(yield* e.assets.upload('m51.jpg'));
    yield;
    if (this.wantsCompanion) {
      this.companion = this.own(e.assets.texture('m51_companion.jpg'));
      this.deep = this.own(e.assets.texture('deepfield_sprites.jpg'));
      this.backdrop = new Backdrop(e, rng(97 + this.seed), { count: 900, radius: 30, size: [0.09, 0.7], gain: 1.1 });
    }
    yield;
    const n = 2048;
    this.map = this.own(yield* bake2D(e, this.mapProgram, n, n, { uImg: this.image }, { tile: 512 }));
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
      uImg: this.image,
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
    this.wantsCompanion = true;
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
      look: add(target, add(scale(right, -m * offset), scale(up, offset * (0.05 + 0.2 * smooth(0.1, 0.5, u))))),
      roll: m * mix(0.12, -0.2, glide(u)),
      fov: 46,
      exposure: 1.06 - 0.08 * smooth(0.4, 0.9, u),
      bloom: 0.075,
      saturation: 1.04,
      float: 0.0006,
      distance: dist,
    };
  }

  /** Set just beside the line from the early viewpoint to the sun, so it is seen as a crescent. */
  nearWorld() {
    if (!this.worldAt) {
      const v = this.view(0.15);
      const toStar = normalize(scale(v.pos, -1));
      const right = normalize(cross(toStar, [0, 1, 0]));
      const up = cross(right, toStar);
      const d = Math.hypot(...v.pos);
      const aside = add(scale(right, this.mirror * 0.17), scale(up, -0.095));
      const at = add(v.pos, scale(normalize(add(toStar, aside)), d * 0.55));
      this.worldAt = [...at, d * 0.55 * 0.036];
    }
    return this.worldAt;
  }

  uniforms(f) {
    const l = this.look;
    const v = f.shot.view;
    /* how far we have risen out of the disc: 0 among the neighbours, 1 looking down on it */
    const risen = smooth(Math.log(0.026), Math.log(0.15), Math.log(v.pos[1] + this.home[1]));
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
      uImg: this.image,
      uCompanion: this.companion,
      uHome: this.home,
      uCore: l.core,
      uDisk: l.disk,
      uYoung: l.young,
      uStarColor: [1.0, 0.9, 0.76],
      uPlanets: planets,
      uWorld: this.nearWorld(),
      uOrbitN: n,
      uSystem: 1 - smooth(6e-4, 4e-3, v.distance),
      uPresence: risen,
      uDiskGain: 0.55 + 0.45 * smooth(0.1, 0.9, v.distance),
      uClumps: 0.4 + 0.6 * smooth(0.012, 0.2, v.distance),
      uSky: this.skyTex,
      uSkyGain: (1.28 + 0.42 * (1 - smooth(0.00025, 0.012, v.distance))) * (1 - risen) + 0.02,
      uStarGain: 0.7 * (1 - smooth(0.05, 0.9, v.distance)) + 0.46,
    };
  }

  render(f) {
    f.target.bind(f.iw, f.ih);
    const u = this.uniforms(f);
    this.main.use({ ...f.uniforms, ...u });
    drawFullscreen(this.e.gl);
  }

  dispose() {
    super.dispose();
    this.backdrop?.dispose();
  }

  late(f) {
    const d = f.shot.view.distance;
    this.backdrop.draw(f, this.deep, smooth(0.25, 1.4, d));
    /* from within the disc its stars would collapse into a hard line, so they wait */
    const clear = 0.22 + 0.78 * smooth(0.006, 0.045, d);
    this.drawStars(f, { uHome: this.home, uGain: (0.025 + 0.055 * smooth(0.02, 0.12, d) + 0.17 * smooth(0.14, 1.1, d)) * clear }, 950000);
    this.drawStars(f, { uHome: this.home, uMode: 1, uGain: 1 }, 26000);
  }
}
