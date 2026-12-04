/** The furnace: a swollen giant star feeding its small blue companion. */
import { HEAD, NOISE, VIEW, SKY } from '../engine/glsl.js';
import { drawFullscreen } from '../engine/gl.js';
import { RockField } from '../engine/rocks.js';
import { Scene } from './base.js';
import { dirFrom, add, sub, scale, normalize, cross, glide, logMix, mix, smooth, length, rng } from '../engine/math.js';

const FS = `${HEAD}${NOISE}${VIEW}${SKY}
uniform vec3 uHot;
uniform vec3 uMid;
uniform vec3 uCool;
uniform vec4 uB;
uniform vec3 uBColor;
uniform vec4 uLoopA[7];
uniform vec4 uLoopT[7];

float cells(vec3 p, float foot) {
  float k = 1.0 - smoothstep(0.25, 0.7, foot);
  return k > 0.0 ? mix(0.5, worley(p), k) : 0.5;
}
vec3 photosphere(vec3 p, vec3 d, float t) {
  vec3 n = normalize(p);
  float mu = max(dot(n, -d), 0.0);
  float foot = uPix * t / max(mu, 0.2);
  float time = uTime * 0.012;
  vec3 w = noise3(n * 3.1 + time * 0.7) * 0.13 + noise3(n * 9.0 - time) * 0.05;
  vec3 q = n + w;
  /* giant convection cells, then ever finer granulation riding on them */
  float big = fbm(q * 2.6 + time, 5);
  float mid = fbmLod(q * 8.0 - time * 1.4, foot * 8.0, 5, 0.62);
  vec3 q2 = q + noise3(q * 23.0 + time * 3.0) * 0.016;
  float g1 = cells(q2 * 27.0 + vec3(0.0, time * 3.0, 0.0), foot * 27.0);
  vec3 q3 = q2 + noise3(q2 * 75.0 - time * 7.0) * 0.0055;
  float g2 = cells(q3 * 82.0 + vec3(time * 9.0, 0.0, 0.0), foot * 82.0);
  float g3 = cells(q3 * 240.0 + g2 * 0.6 + time * 21.0, foot * 240.0);
  float fil = fbmLod(q3 * 45.0 + mid * 4.0, foot * 45.0, 5, 0.65);
  float region = smoothstep(-0.12, 0.26, fbm(q * 1.7 + 47.0, 4));
  float fine = (fil * 0.34 + (0.52 - g1) * 0.4 + (0.52 - g2) * 0.46 + (0.52 - g3) * 0.34) * (0.16 + 0.98 * region * region);
  float heat = 0.52 + big * 0.5 + mid * (0.22 + 0.36 * region) + fine + (region - 0.5) * 0.13;
  /* starspots with ragged penumbrae */
  float s = fbm(q * 3.9 + 21.0, 5) + fbmLod(q * 30.0, foot * 30.0, 3, 0.6) * 0.13;
  float spot = smoothstep(0.29, 0.4, s);
  float pen = smoothstep(0.2, 0.3, s) * (1.0 - spot);
  heat *= 1.0 - spot * 0.74;
  heat *= 1.0 - pen * (0.38 + 0.5 * noise(q * vec3(190.0) + s * 40.0) * (1.0 - smoothstep(0.2, 0.6, foot * 190.0)));
  float active_ = smoothstep(0.06, 0.2, s) * (1.0 - smoothstep(0.2, 0.28, s));
  heat += active_ * pow(saturate(1.0 - abs(noise(q * 52.0 + time * 6.0)) * 3.0), 3.0) * 0.9;
  heat = max(heat, 0.0);
  vec3 col = mix(uCool, uMid, smoothstep(0.05, 0.62, heat));
  col = mix(col, uHot, smoothstep(0.55, 1.2, heat));
  col *= 0.34 + 0.8 * heat * heat;
  col *= 0.9 + 0.22 * fbmLod(q3 * 150.0, foot * 150.0, 3, 0.6) * 2.0;
  float limb = 0.13 + 0.87 * pow(mu, 0.72);
  col = mix(uMid * 0.8, col, smoothstep(0.0, 0.16, mu + noise(n * 90.0) * 0.07));
  col *= limb;
  col = mix(col, col * vec3(1.0, 0.62, 0.45), pow(1.0 - mu, 2.0));
  /* the companion lights one flank */
  vec3 toB = normalize(uB.xyz - p);
  col += uBColor * pow(saturate(dot(n, toB)), 5.0) * 0.09;
  return col * 2.35;
}
float loops(vec3 p) {
  float sum = 0.0;
  vec3 warp = noise3(p * 7.0 + vec3(0.0, uTime * 0.028, 0.0)) * 0.034 + noise3(p * 21.0 - uTime * 0.05) * 0.012;
  vec3 q = p + warp;
  for (int i = 0; i < 7; i++) {
    vec3 c = uLoopA[i].xyz;
    float R = uLoopA[i].w;
    vec3 rel = q - c * 0.985;
    if (dot(rel, rel) > R * R * 4.2) continue;
    vec3 tg = uLoopT[i].xyz;
    vec3 nr = cross(c, tg);
    float x = dot(rel, tg), y = dot(rel, c) / uLoopT[i].w, z = dot(rel, nr);
    float ang = atan(y, x);
    float ring = length(vec2(x, y)) - R;
    float spread = R * (0.045 + 0.075 * pow(saturate(sin(ang)), 2.0));
    float tube = exp(-(ring * ring + z * z * 0.55) / (spread * spread));
    if (tube < 0.004) continue;
    float strand = noise(vec3(ang * 2.6 - uTime * 0.09 * (1.0 + float(i) * 0.1), ring / R * 21.0, z / R * 14.0 + float(i) * 9.0));
    strand = pow(saturate(1.0 - abs(strand) * 2.6), 3.0) * 1.8 + 0.08;
    float clump = saturate(0.55 + 1.6 * noise(vec3(ang * 5.5 + uTime * 0.07, float(i) * 4.0, ring / R * 6.0)));
    float main_ = i == 0 ? 1.7 : 1.0;
    float core = exp(-(ring * ring + z * z) / (spread * spread * 0.09)) * saturate(0.5 + 1.7 * noise(vec3(ang * 9.0 - uTime * 0.2, z / R * 5.0, 3.0)));
    sum += (tube * strand * clump + core * 0.55) * main_ * smoothstep(-0.2, 0.25, ang) * smoothstep(3.34, 2.9, ang) * (0.0075 / spread);
  }
  return sum * smoothstep(0.998, 1.012, length(p));
}
void main() {
  vec3 o = uCamPos;
  vec3 d = viewRay();
  vec2 h = sphereHit(o, d, 1.0);
  float ts = h.x > 0.0 ? h.x : -1.0;
  vec3 col;
  float depth = FAR;
  float b = -dot(o, d);
  float rm = length(o + d * max(b, 0.0));
  if (ts > 0.0) { col = photosphere(o + d * ts, d, ts); depth = ts; }
  else {
    col = skyColor(d);
    /* corona: faint combed streamers, brightest at the limb */
    if (b > 0.0) {
      vec3 c = normalize(o + d * b);
      float over = rm - 1.0;
      float stream = saturate(0.55 + 1.5 * fbm(c * 5.5 + noise3(c * 2.0 + over * 1.2) * 0.8 + vec3(0.0, uTime * 0.004, 0.0), 5));
      float rays = saturate(0.5 + 1.7 * fbm(c * 19.0 - over * 0.9 + uTime * 0.008, 4));
      col += uMid * (exp(-over / 0.016) * 0.75 + exp(-over / 0.11) * 0.11 * stream * rays * 2.0 + exp(-over / 0.5) * 0.026 * stream + 0.0022 / (0.15 + over * over));
      /* spicules: the ragged edge of the chromosphere */
      float sp = fbmLod(c * 120.0 + vec3(uTime * 0.12, 0.0, over * 30.0), uPix * b * 120.0, 3, 0.6);
      float tuft = fbmLod(c * 42.0 - vec3(0.0, uTime * 0.05, over * 14.0), uPix * b * 42.0, 3, 0.65);
      col += mix(uCool, uMid, 0.6) * ((1.0 - smoothstep(0.0, max(0.012 + sp * 0.038, 0.003), over)) * 1.0 + (1.0 - smoothstep(0.0, max(0.03 + tuft * 0.09, 0.003), over)) * saturate(tuft * 3.0) * 0.55);
    }
  }
  /* prominences */
  vec2 shell = sphereHit(o, d, 1.66);
  if (shell.y > 0.0) {
    float a = max(shell.x, 0.0), e = ts > 0.0 ? ts : shell.y;
    const int N = 96;
    float j = jitterNoise();
    float t = a, sum = 0.0;
    float base = (e - a) / float(N);
    for (int i = 0; i < N; i++) {
      float ds = base;
      vec3 p = o + d * (t + ds * j);
      sum += loops(p) * ds;
      t += ds;
    }
    col += mix(uMid, uHot, saturate(sum * 0.5)) * sum * 38.0;
  }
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
      float k = saturate((r - 1.0) / (reach - 1.0));
      float want = aB - 0.98 * pow(1.0 - k, 1.7) + 0.05;
      float da = atan(sin(atan(p.z, p.x) - want), cos(atan(p.z, p.x) - want)) * r;
      float width = mix(0.2, 0.035, pow(k, 0.7));
      float stream = exp(-(da * da) / (width * width) - p.y * p.y / (width * width * 0.12)) * step(r, reach);
      vec2 rel = p.xz - bp.xz;
      float rr = length(rel);
      if (stream < 0.002) continue;
      float fil = saturate(0.45 + 1.8 * fbm(vec3(r * 9.0 - uTime * 0.12, da / width * 1.6, p.y / width * 2.0), 4));
      vec3 hot = mix(uMid * 1.2, uBColor * 1.6, smoothstep(0.35, 1.0, k));
      glow += hot * stream * fil * 3.4 * smoothstep(uB.w * 2.0, uB.w * 4.5, rr) * ds * trans;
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
    if (rr < 0.66 && rr > uB.w * 1.2) {
      float an = atan(q.y, q.x);
      float swirl = an + 4.2 / sqrt(rr + 0.05) - uTime * 0.35;
      float foot = uPix * tdisc / max(abs(den), 0.15);
      float tex = fbmLod(vec3(cos(swirl) * 2.2, sin(swirl) * 2.2, rr * 17.0), foot * 20.0, 5, 0.65);
      float body = smoothstep(0.66, 0.24, rr + tex * 0.12) * smoothstep(uB.w * 1.2, uB.w * 2.1, rr);
      float spot = exp(-pow(rr - 0.45, 2.0) * 260.0) * exp(-pow(atan(sin(an - 0.5), cos(an - 0.5)), 2.0) * 7.0);
      float temp = pow(uB.w * 1.6 / rr, 1.1);
      vec3 hue = mix(uMid, mix(uHot, uBColor * 1.2, smoothstep(0.4, 0.95, temp)), smoothstep(0.12, 0.5, temp));
      float density = saturate(body * (0.5 + tex * 1.7));
      col = col * (1.0 - density * 0.75) + hue * density * (0.35 + 5.0 * temp * temp) + uHot * spot * 3.0 * body;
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
      col = uBColor * (30.0 + 22.0 * dot(n, -d)) * (1.0 + 0.25 * fbm(n * 9.0 + uTime * 0.05, 4));
      depth = min(depth, hb.x);
    }
    float ang = miss / along;
    col += uBColor * (1.5 * exp(-ang / 0.008) + 0.1 * exp(-ang / 0.04) + 0.008 * exp(-ang / 0.2));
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
    this.mirror = seed === 0 ? 1 : r() < 0.5 ? -1 : 1;
    const m = this.mirror;
    this.loopA = new Float32Array(28);
    this.loopT = new Float32Array(28);
    /* the first loops stand on the limb the opening camera faces */
    const places = [[-58, 27], [-61, -19], [-44, 40], [58, 8], [14, 66], [-110, -6], [75, -34]];
    places.forEach(([az, el], i) => {
      const c = dirFrom(m * (az + (r() - 0.5) * 8), el + (r() - 0.5) * 8);
      const view = dirFrom(m * 2, 5);
      let t = normalize(cross(view, c));
      t = normalize(add(t, scale(normalize(cross(c, t)), (r() - 0.5) * 1.1)));
      const size = [0.34, 0.12, 0.07, 0.18, 0.13, 0.2, 0.09][i] * (0.9 + r() * 0.2);
      this.loopA.set([...c, size], i * 4);
      this.loopT.set([...t, i === 0 ? 1.25 : 0.8 + r() * 0.65], i * 4);
    });
  }

  *bake() {
    const e = this.e;
    this.skyTex = yield* this.sky({ pole: normalize([0.25, 0.9, 0.35]), core: normalize([-0.8, 0.05, -0.6]), seed: 61 + this.seed });
    this.rocks = yield* RockField.build(e, { seed: this.seed + 19, shards: 4 });
  }

  view(u) {
    const m = this.mirror;
    const g = glide(u, 0.35);
    const dist = logMix(1.68, 5.0, glide(u, 0.2));
    const pos = scale(dirFrom(m * mix(-2, 15, g), mix(4.5, 13.5, g)), dist);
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
    return [p[0], 0.0, p[2], 0.072];
  }

  uniforms(f) {
    return {
      uHot: this.look.hot,
      uMid: this.look.mid,
      uCool: this.look.cool,
      uB: this.companion(f.time),
      uBColor: this.look.companion,
      uLoopA: this.loopA,
      uLoopT: this.loopT,
      uSky: this.skyTex,
      uSkyGain: 0.4,
      uStarGain: 0.55,
    };
  }

  render(f) {
    f.target.bind(f.iw, f.ih);
    this.main.use({ ...f.uniforms, ...this.uniforms(f) });
    drawFullscreen(this.e.gl);
  }

  late(f) {
    const v = f.shot.view;
    const dist = length(v.pos);
    const presence = smooth(2.7, 4.2, dist);
    if (presence <= 0) return;
    const toStar = normalize(scale(v.pos, -1));
    const belt = v.pos[1] - 0.62;
    const toB = normalize(sub(this.companion(f.time).slice(0, 3), v.pos));
    const look = this.look;
    this.rocks.draw(
      f,
      {
        uSun: toStar,
        uSunColor: look.hot,
        uSunI: 7.5,
        uAlbedo: [0.1, 0.065, 0.045],
        uAlbedo2: [0.28, 0.2, 0.15],
        uIce: 0.07,
        uBounceDir: toB,
        uBounce: scale(look.companion, 0.09),
        uFill: scale(look.mid, 0.05),
        uSlab: 0,
        uHaze: [look.mid[0] * 0.01, look.mid[1] * 0.01, look.mid[2] * 0.01, 0.07],
        uSky: this.skyTex,
      },
      [
        { cell: 0.3, grid: 15, size: [0.008, 0.075], thick: 0.14, chance: 0.28 * presence, seed: 11, clear: 0.2, drift: [f.time * 0.006, belt, 0] },
        { cell: 0.085, grid: 44, size: [0.0022, 0.017], thick: 0.1, chance: 0.45 * presence, seed: 12, clear: 0.06, drift: [f.time * 0.008, belt + 0.03, 0] },
        { cell: 0.032, grid: 90, size: [0.0008, 0.0046], thick: 0.075, chance: 0.5 * presence, seed: 13, clear: 0.025, drift: [f.time * 0.01, belt + 0.05, 0] },
      ],
      { shadowReach: 0.9 },
    );
  }

  dispose() {
    super.dispose();
    this.rocks?.dispose();
  }
}
