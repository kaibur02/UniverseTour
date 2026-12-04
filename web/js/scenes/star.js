/**
 * The furnace: a swollen giant star feeding its small blue companion. Its face
 * and its prominences are the Sun's, photographed in extreme ultraviolet by
 * NASA's Solar Dynamics Observatory.
 */
import { HEAD, NOISE, VIEW, SKY } from '../engine/glsl.js';
import { Scene } from './base.js';
import { dirFrom, add, scale, normalize, cross, glide, logMix, mix, smooth, rng } from '../engine/math.js';

/* where the solar disc sits in the photograph */
const DISC = [0.4994, 0.5005, 0.3902];

const FS = `${HEAD}${NOISE}${VIEW}${SKY}
uniform vec3 uHot;
uniform vec3 uMid;
uniform vec3 uCool;
uniform vec4 uB;
uniform vec3 uBColor;
uniform sampler2D uSun304;
uniform mat3 uFace;
uniform float uRoll;
uniform vec3 uArchN[2];
uniform vec3 uArchT[2];
const vec3 DISC = vec3(${DISC.join(', ')});

float cells(vec3 p, float foot) {
  float k = 1.0 - smoothstep(0.25, 0.7, foot);
  return k > 0.0 ? mix(0.5, worley(p), k) : 0.5;
}
/* the photograph's brightness at (x, y), measured in disc radii, turned by a roll angle */
vec3 plate(vec2 q, float roll, float lod) {
  float c = cos(roll), s = sin(roll);
  vec2 r = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  return textureLod(uSun304, DISC.xy + vec2(r.x, -r.y) * DISC.z, lod).rgb;
}
float heatOf(vec3 c) { return c.r * 0.5 + c.g * 1.7 + c.b * 2.0; }
/*
 * One photograph covers half a sphere. Six copies, each turned differently, face
 * six ways, and are blended so that contrast survives where they meet.
 */
float surfaceHeat(vec3 n, float foot) {
  vec3 q = transpose(uFace) * n;
  float sum = 0.0, sq = 0.0, total = 0.0;
  for (int i = 0; i < 6; i++) {
    int axis = i / 2;
    float side = (i % 2 == 0) ? 1.0 : -1.0;
    float f = (axis == 0 ? q.z : axis == 1 ? q.x : q.y) * side;
    if (f < 0.25) continue;
    vec2 uv = axis == 0 ? vec2(q.x * side, q.y) : axis == 1 ? vec2(-q.z * side, q.y) : vec2(q.x, -q.z * side);
    float w = pow((f - 0.25) / 0.75, 5.0);
    float roll = i == 0 ? uRoll : float(i) * 2.399;
    /* keep clear of the photograph's own limb */
    float lod = max(log2(foot * DISC.z * 4096.0 / max(f, 0.45)), 0.0);
    float h = heatOf(plate(uv * 0.92, roll, lod));
    sum += w * (h - 0.2);
    sq += w * w;
    total += w;
  }
  return max(0.2 + sum / max(mix(total, sqrt(sq), 0.65), 1e-4), 0.0);
}
/* the giant is drawn out toward its companion, as gravity shapes a star that is
   being robbed: a blunt point on the near side, a slight swell opposite */
float starRadius(vec3 u) {
  float toward = dot(u, normalize(uB.xyz));
  return 1.0 + 0.055 * pow(max(toward, 0.0), 3.0) + 0.15 * pow(max(toward, 0.0), 16.0) + 0.018 * pow(max(-toward, 0.0), 3.0);
}
float starHit(vec3 o, vec3 d) {
  vec2 around = sphereHit(o, d, 1.21);
  if (around.y <= 0.0) return -1.0;
  float t = max(around.x, 0.0);
  for (int i = 0; i < 40; i++) {
    vec3 p = o + d * t;
    float r = length(p);
    float gap = r - starRadius(p / r);
    if (gap < 0.00015 * t) return t;
    t += max(gap * 0.72, 0.00012 * t);
    if (t > around.y) return -1.0;
  }
  vec3 p = o + d * t;
  return length(p) - starRadius(normalize(p)) < 0.0007 * t ? t : -1.0;
}
vec3 photosphere(vec3 p, vec3 d, float t) {
  vec3 n = normalize(p);
  float mu = max(dot(n, -d), 0.0);
  float foot = uPix * t / max(mu, 0.2);
  float time = uTime * 0.012;
  /* the plasma creeps: slow swirling displacement of what the camera saw */
  vec3 flow = noise3(n * 11.0 + time * 1.6) * 0.0062 + noise3(n * 34.0 - time * 4.0) * 0.0022;
  vec3 m = normalize(n + flow);
  float heat = surfaceHeat(m, foot);
  /* grain finer than the photograph resolves */
  vec3 q = m + noise3(m * 60.0 + time * 5.0) * 0.006;
  float g2 = cells(q * 120.0 + vec3(time * 9.0, 0.0, 0.0), foot * 120.0);
  float g3 = cells(q * 330.0 + g2 * 0.6 + time * 21.0, foot * 330.0);
  float fil = fbmLod(q * 70.0 + g2, foot * 70.0, 4, 0.65);
  heat *= max(1.0 + (0.5 - g2) * 0.34 + (0.5 - g3) * 0.3 + fil * 0.5, 0.2);
  float big = fbm(n * 2.1 + time, 4);
  heat *= 1.0 + big * 0.4;
  heat = pow(heat, 0.86) * 1.3;
  vec3 col = mix(uCool, uMid, smoothstep(0.0, 0.5, heat));
  col = mix(col, uHot, smoothstep(0.46, 1.25, heat));
  col *= 0.24 + 0.95 * heat + 0.35 * heat * heat;
  float limb = 0.42 + 0.58 * pow(mu, 0.55);
  col *= limb;
  col = mix(col, col * vec3(1.0, 0.68, 0.52), pow(1.0 - mu, 2.0));
  /* the thin bright skin seen edge on */
  col += uMid * pow(1.0 - mu, 3.0) * 0.05 * (0.55 + fil + heat * 0.5);
  /* where the companion's pull is strongest the surface is lifting away, and runs hot */
  vec3 lobe = normalize(vec3(uB.x, 0.0, uB.z));
  float pulled = pow(saturate(dot(n, lobe)), 90.0);
  col += mix(uMid, uHot, 0.6) * pulled * 1.5 * saturate(0.5 + fil * 2.2 + (heat - 0.6));
  /* the companion lights one flank */
  vec3 toB = normalize(uB.xyz - p);
  col += uBColor * pow(saturate(dot(n, toB)), 5.0) * 0.09;
  /* no hard edge: seen aslant, the disc dissolves into the same glowing air as the corona */
  float edge = pow(1.0 - mu, 4.0);
  col = mix(col, uMid * (0.34 + 0.5 * saturate(0.5 + fil * 2.0)), edge * 0.7);
  return col * 1.72;
}
/* what stands beyond the limb, taken from beyond the limb of the photograph */
vec3 offLimb(vec3 c, float over) {
  vec3 q = transpose(uFace) * c;
  vec2 dir = normalize(q.xy + 1e-5);
  float ang = atan(dir.y, dir.x);
  vec3 sum = vec3(0.0);
  for (int k = 0; k < 3; k++) {
    /* the second and third copies are taller and fainter, from other parts of the rim */
    float roll = uRoll + float(k) * 1.93;
    float tall = k == 0 ? 1.15 : k == 1 ? 0.9 : 2.0;
    float wave = noise(vec3(ang * 38.0, over * 55.0 - uTime * 0.14, float(k) * 7.0));
    float lift = max(over / tall + wave * 0.0035 * smoothstep(0.0, 0.05, over), 0.0);
    if (lift > 0.27) continue;
    float a = ang + noise(vec3(ang * 14.0, over * 19.0 - uTime * 0.05, 3.0)) * 0.012;
    vec3 s = plate(vec2(cos(a), sin(a)) * (1.004 + lift), roll, max(log2(uPix * length(c) * 700.0), 0.0) + 0.8 + lift * 6.0);
    float h = max(heatOf(s) - 0.055, 0.0);
    sum += h * (k == 0 ? 0.72 : 0.45) * mix(uMid * 1.7, uHot, saturate(h * 1.4)) * (1.0 - smoothstep(0.2, 0.27, lift));
  }
  return sum * smoothstep(0.0, 0.006, over) * 3.6;
}
/*
 * A prominence: plasma held along an arch of magnetic field, marched as a volume
 * so it keeps its shape as the view turns. N stands on the surface, T runs along it.
 */
vec3 arch(vec3 o, vec3 d, float limit, vec3 N, vec3 T, float R, float seed) {
  vec3 C = N * 0.985;
  vec2 hit = sphereHit(o - C, d, R * 1.5);
  if (hit.y <= 0.0) return vec3(0.0);
  float a = max(hit.x, 0.0), b = min(hit.y, limit);
  if (b <= a) return vec3(0.0);
  vec3 B = cross(N, T);
  const int S = 56;
  float ds = (b - a) / float(S), j = jitterNoise();
  vec3 sum = vec3(0.0);
  for (int i = 0; i < S; i++) {
    vec3 p = o + d * (a + (float(i) + j) * ds);
    if (dot(p, p) < 1.0) continue;
    vec3 q = p - C;
    vec3 l = vec3(dot(q, T), dot(q, N), dot(q, B)) / R;
    l += noise3(l * 2.1 + seed) * 0.16 + noise3(l * 5.3 - seed - uTime * 0.025) * 0.065;
    float th = atan(l.y, l.x);
    float rho = length(vec2(l.x * 1.12, l.y));
    float off = rho - 1.0;
    float wide = 0.15 + 0.1 * noise(vec3(th * 2.3, seed, 5.0)) + 0.13 * (1.0 - smoothstep(0.0, 0.5, l.y));
    float tube = exp(-(off * off) / (wide * wide) - l.z * l.z / (wide * wide * 0.55));
    /* looser veils sag inside the arch */
    float veil = exp(-l.z * l.z * 30.0) * smoothstep(1.0, 0.45, rho) * saturate(noise(vec3(l.x * 3.0, l.y * 5.5 + uTime * 0.04, seed)) * 1.8) * 0.16;
    if (tube + veil < 0.01) continue;
    /* threads run along the field */
    float n1 = noise(vec3(off * 17.0 + noise(vec3(th * 3.0, off * 4.0, seed)) * 2.0, th * 2.6 - uTime * 0.06, l.z * 14.0 + seed));
    float n2 = noise(vec3(off * 41.0 + n1 * 3.0, th * 7.0 - uTime * 0.12, l.z * 31.0));
    float thread = pow(saturate(0.52 + n1 * 0.85 + n2 * 0.55), 2.6) * 2.4;
    float foot = smoothstep(0.75, 0.05, l.y);
    float dens = (tube * thread + veil) * smoothstep(1.0, 1.012, length(p));
    sum += dens * ds / R * mix(uMid * 1.15, uHot, saturate(thread * 0.24 + foot * 0.55)) * (1.0 + foot * 1.3);
  }
  return sum * 5.2;
}
void main() {
  vec3 o = uCamPos;
  vec3 d = viewRay();
  float ts = starHit(o, d);
  vec3 col;
  float depth = FAR;
  float b = -dot(o, d);
  float rm = length(o + d * max(b, 0.0));
  if (ts > 0.0) {
    vec3 p = o + d * ts;
    /* the stretched gas is held less tightly and glows cooler and redder */
    float drawn = smoothstep(0.015, 0.19, length(p) - 1.0);
    col = photosphere(p, d, ts) * mix(vec3(1.0), vec3(0.82, 0.62, 0.5), drawn);
    depth = ts;
  }
  else {
    col = skyColor(d);
    /* corona: faint combed streamers, brightest at the limb */
    if (b > 0.0) {
      vec3 c = o + d * b;
      vec3 u = normalize(c);
      float over = max(rm - starRadius(u), 0.0);
      float stream = saturate(0.55 + 1.5 * fbm(u * 5.5 + noise3(u * 2.0 + over * 1.2) * 0.8 + vec3(0.0, uTime * 0.004, 0.0), 5));
      float rays = saturate(0.5 + 1.7 * fbm(u * 19.0 - over * 0.9 + uTime * 0.008, 4));
      col += uMid * (exp(-over / 0.012) * 0.42 + exp(-over / 0.11) * 0.075 * stream * rays * 2.0 + exp(-over / 0.5) * 0.022 * stream + 0.0018 / (0.15 + over * over));
      /* spicules: the ragged edge of the chromosphere */
      float sp = fbmLod(u * 70.0 + vec3(uTime * 0.07, 0.0, over * 22.0), uPix * b * 70.0, 3, 0.5);
      col += mix(uCool, uMid, 0.8) * exp(-over / max(0.008 + sp * 0.014, 0.003)) * 0.55;
      col += offLimb(c, over);
    }
  }
  float limit = ts > 0.0 ? ts : 1e5;
  col += arch(o, d, limit, uArchN[0], uArchT[0], 0.37, 3.7);
  col += arch(o, d, limit, uArchN[1], uArchT[1], 0.2, 11.2);
  /* the stream torn away toward the companion, and the disc it feeds */
  vec3 bp = uB.xyz;
  float t0 = 0.0, t1 = 14.0;
  if (abs(d.y) > 1e-4) {
    float p0 = (-0.2 - o.y) / d.y, p1 = (0.2 - o.y) / d.y;
    t0 = max(min(p0, p1), 0.0); t1 = min(max(p0, p1), 14.0);
  } else if (abs(o.y) > 0.2) t1 = 0.0;
  if (ts > 0.0) t1 = min(t1, ts);
  if (t1 > t0) {
    const int N = 64;
    float ds = (t1 - t0) / float(N), j = jitterNoise(), trans = 1.0;
    vec3 glow = vec3(0.0);
    float reach = length(bp.xz);
    float aB = atan(bp.z, bp.x);
    for (int i = 0; i < N; i++) {
      vec3 p = o + d * (t0 + (float(i) + j) * ds);
      float r = length(p.xz);
      if (r < 1.0 || r > reach + 0.8) continue;
      float k = saturate((r - 1.14) / (reach - 1.14));
      /* it leaves from the point and swings aside as the orbit carries it round */
      float want = aB - 0.3 * pow(sin(PI * min(k * 0.72, 0.5)), 1.4) * (1.0 - 0.25 * k) + 0.34 * k * k * 0.3;
      want += 0.03 * noise(vec3(k * 9.0 - uTime * 0.09, 2.0, 5.0)) * smoothstep(0.1, 0.5, k);
      float da = atan(sin(atan(p.z, p.x) - want), cos(atan(p.z, p.x) - want)) * r;
      float width = mix(0.05, 0.022, pow(k, 0.8)) + 0.07 * sin(PI * saturate(k * 1.25)) * (1.0 - 0.55 * k);
      width *= max(1.0 + 0.75 * noise(vec3(k * 13.0 - uTime * 0.14, da * 9.0, 1.0)), 0.35);
      float stream = exp(-(da * da) / (width * width) - p.y * p.y / (width * width * 0.12)) * step(r, reach);
      vec2 rel = p.xz - bp.xz;
      float rr = length(rel);
      if (stream < 0.002) continue;
      float fil = saturate(0.45 + 1.8 * fbm(vec3(r * 9.0 - uTime * 0.12, da / width * 1.6, p.y / width * 2.0), 4));
      float thread = saturate(0.5 + 2.2 * fbm(vec3(r * 17.0 - uTime * 0.3 + fil, da / width * 6.0, p.y / width * 7.0), 3));
      fil *= 0.35 + 1.5 * thread * thread;
      vec3 hot = mix(uMid * 1.2, uBColor * 1.6, smoothstep(0.35, 1.0, k));
      hot = mix(hot, uHot * 2.2, exp(-k * 7.0));
      glow += hot * stream * fil * (7.5 + 14.0 * exp(-k * 9.0)) * smoothstep(uB.w * 2.0, uB.w * 4.5, rr) * ds * trans;
      trans *= exp(-stream * fil * 1.4 * ds);
    }
    col = col * trans + glow;
  }
  /* the disc it feeds: tilted, spiralled, hotter inward, with a hot spot where the stream lands */
  vec3 axis = normalize(vec3(0.16, 0.93, 0.33));
  float den = dot(d, axis);
  float tdisc = abs(den) > 1e-4 ? dot(bp - o, axis) / den : -1.0;
  if (tdisc > 0.0 && (ts < 0.0 || tdisc < ts)) {
    vec3 rel = o + d * tdisc - bp;
    vec3 ex = normalize(cross(axis, vec3(0.0, 0.0, 1.0))), ey = cross(axis, ex);
    vec2 q = vec2(dot(rel, ex), dot(rel, ey));
    float rr = length(q);
    if (rr < 0.84 && rr > uB.w * 1.2) {
      float an = atan(q.y, q.x);
      float swirl = an + 4.2 / sqrt(rr + 0.05) - uTime * 0.35;
      float foot = uPix * tdisc / max(abs(den), 0.15);
      float tex = fbmLod(vec3(cos(swirl) * 2.2, sin(swirl) * 2.2, rr * 11.0), foot * 13.0, 5, 0.65);
      float fine = fbmLod(vec3(cos(swirl) * 7.0, sin(swirl) * 7.0, rr * 38.0) + tex * 3.0, foot * 45.0, 4, 0.65);
      float body = smoothstep(0.84, 0.22, rr + tex * 0.2) * smoothstep(uB.w * 1.2, uB.w * 2.1, rr);
      float spot = exp(-pow(rr - 0.45, 2.0) * 260.0) * exp(-pow(atan(sin(an - 0.5), cos(an - 0.5)), 2.0) * 7.0);
      float temp = pow(uB.w * 1.6 / rr, 1.1);
      vec3 hue = mix(uMid, mix(uHot, uBColor * 1.2, smoothstep(0.4, 0.95, temp)), smoothstep(0.12, 0.5, temp));
      float density = saturate(body * (0.72 + tex * 0.85 + fine * 0.75));
      col = col * (1.0 - density * 0.45) + hue * density * (0.55 + 8.0 * temp * temp) * max(1.0 + fine * 1.6 + tex * 0.7, 0.12) + uHot * spot * 7.0 * body;
    }
  }
  /* the companion itself */
  vec2 hb = sphereHit(o - bp, d, uB.w);
  vec3 toB = bp - o;
  float along = dot(toB, d);
  if (along > 0.0 && (ts < 0.0 || along < ts)) {
    float miss = length(toB - d * along);
    if (hb.x > 0.0) {
      vec3 n = normalize(o + d * hb.x - bp);
      float mu = max(dot(n, -d), 0.0);
      float grain = fbm(n * 6.0 + uTime * 0.03, 4) * 0.9 + fbm(n * 21.0 - uTime * 0.05, 3) * 0.6;
      col = uBColor * (3.5 + 9.0 * pow(mu, 1.6)) * max(1.0 + grain * 0.6, 0.35);
      depth = min(depth, hb.x);
    }
    float ang = miss / along;
    col += uBColor * (3.2 * exp(-ang / 0.008) + 0.3 * exp(-ang / 0.035) + 0.022 * exp(-ang / 0.17));
    vec2 sd = (transpose(uCamRot) * (d - toB / length(toB))).xy;
    float spikes = 0.0;
    for (int k = 0; k < 3; k++) {
      float a = 0.52 + float(k) * 1.0472;
      vec2 q = vec2(sd.x * cos(a) + sd.y * sin(a), -sd.x * sin(a) + sd.y * cos(a));
      spikes += exp(-abs(q.y) / (uPix * 1.1)) * exp(-abs(q.x) / 0.05);
    }
    col += uBColor * spikes * 0.06 * smoothstep(uB.w * 0.9 / along, uB.w * 1.8 / along, ang);
  }
  fragColor = vec4(col, depth);
}`;

const LOOKS = [
  { hot: [1.0, 0.66, 0.27], mid: [0.82, 0.2, 0.032], cool: [0.2, 0.017, 0.004], companion: [0.5, 0.68, 1.0] },
  { hot: [1.0, 0.82, 0.46], mid: [0.92, 0.36, 0.05], cool: [0.28, 0.045, 0.006], companion: [0.55, 0.75, 1.0] },
  { hot: [1.0, 0.45, 0.24], mid: [0.55, 0.07, 0.035], cool: [0.12, 0.006, 0.008], companion: [0.8, 0.86, 1.0] },
  { hot: [0.78, 0.86, 1.0], mid: [0.18, 0.34, 0.85], cool: [0.02, 0.045, 0.2], companion: [1.0, 0.7, 0.4] },
];

export class Star extends Scene {
  constructor(engine, seed) {
    super(engine, seed);
    this.main = engine.program('star', FS);
    const r = rng(seed + 411);
    this.look = LOOKS[seed % 4];
    const m = (this.mirror = seed === 0 ? 1 : r() < 0.5 ? -1 : 1);
    /* the photograph faces the camera's path; turned so its great loops stand on the visible limb */
    const front = dirFrom(m * 7, 9);
    const right = normalize(cross([0, 1, 0], front));
    this.face = [...right, ...cross(front, right), ...front];
    this.roll = (m > 0 ? 3.02 : 0.12) + (seed === 0 ? 0 : (r() - 0.5) * 0.9);
    const arches = [[-81, 31], [-80, -33]].map(([az, el]) => {
      const n = dirFrom(m * az, el);
      /* broadside to the middle of the flight */
      return [n, normalize(cross(n, dirFrom(m * 12, 11)))];
    });
    this.archN = arches.flatMap((a) => a[0]);
    this.archT = arches.flatMap((a) => a[1]);
  }

  *bake() {
    const e = this.e;
    this.photo = this.own(yield* e.assets.upload('sun304.jpg'));
    yield;
    this.skyTex = yield* this.sky({ pole: normalize([0.25, 0.9, 0.35]), core: normalize([-0.8, 0.05, -0.6]), seed: 61 + this.seed });
  }

  view(u) {
    const m = this.mirror;
    const g = glide(u, 0.35);
    const dist = logMix(1.68, 5.0, glide(u, 0.2));
    const pos = scale(dirFrom(m * mix(-2, 15, g), mix(8.5, 21, g)), dist);
    const f = normalize(scale(pos, -1));
    const right = normalize(cross(f, [0, 1, 0]));
    const up = cross(right, f);
    const k = smooth(0.0, 0.75, u);
    const look = add(scale(right, m * mix(-0.95, -1.12, k)), scale(up, mix(0.12, -0.02, k)));
    return {
      pos,
      look,
      roll: m * mix(-0.12, 0.04, g),
      fov: mix(47, 40, g),
      exposure: mix(0.78, 1.0, g),
      bloom: 0.075,
      saturation: 1.02,
      float: 0.0008,
    };
  }

  companion(t) {
    const m = this.mirror;
    const p = scale(dirFrom(m * (-76 - t * 0.04), 0), 2.75);
    return [p[0], 0.0, p[2], 0.055];
  }

  uniforms(f) {
    return {
      uHot: this.look.hot,
      uMid: this.look.mid,
      uCool: this.look.cool,
      uB: this.companion(f.time),
      uBColor: this.look.companion,
      uSun304: this.photo,
      uFace: this.face,
      uRoll: this.roll,
      uArchN: this.archN,
      uArchT: this.archT,
      uSky: this.skyTex,
      uSkyGain: 0.4,
      uStarGain: 0.55,
    };
  }
}
