/**
 * The maw: light paths integrated around a Schwarzschild hole (radius 1),
 * so the far side of the disc really does fold up and over the shadow.
 */
import { HEAD, NOISE, VIEW, SKY } from '../engine/glsl.js';
import { Scene } from './base.js';
import { dirFrom, add, scale, normalize, cross, glide, logMix, mix, smooth, rng } from '../engine/math.js';

const FS = `${HEAD}${NOISE}${VIEW}${SKY}
uniform vec3 uHot;
uniform vec3 uWarm;
uniform vec3 uDeep;
uniform float uSpin;
const float R_IN = 2.55;
const float R_OUT = 15.0;

float streaks(float r, float a, float t, float foot, out float knots) {
  float w = a + log(r) * 4.2 - t * 0.9 * pow(r / 3.0, -1.5);
  /* the finer the structure, the less it has had time to be wound into a thread */
  /* (differential rotation, not the spiral term, is what winds hardest) */
  float w2 = a + log(r) * 1.1 - t * 0.9 * (0.3 + 0.16 * pow(r / 3.0, -1.5));
  vec3 tq = vec3(cos(w) * 5.5, sin(w) * 5.5, r * 1.3);
  /* turbulence: eddies fold the strands over one another, at several sizes */
  vec3 e = noise3(vec3(cos(w) * 3.1, sin(w) * 3.1, r * 0.85 + 4.0));
  vec3 f = noise3(vec3(cos(w) * 8.0 + e.x * 1.4, sin(w) * 8.0 + e.y * 1.4, r * 2.1 + 13.0));
  r += noise(tq) * 0.34 + noise(tq * 2.3 + 9.0) * 0.14 + e.z * 0.46 + f.z * 0.19;
  w += e.x * 0.22 + f.x * 0.07;
  /* knots and tears: gas gathered into clouds with holes between them */
  knots = noise(vec3(cos(w) * 4.2, sin(w) * 4.2, r * 1.25 + f.y)) * 0.62
    + noise(vec3(cos(w2) * 13.0 + f.x, sin(w2) * 13.0 + f.y, r * 2.3)) * 0.42 * saturate(1.5 - foot * 40.0)
    + noise(vec3(cos(w2) * 31.0, sin(w2) * 31.0, r * 5.5 + e.y * 2.0)) * 0.32 * saturate(1.5 - foot * 95.0);
  float uneven = noise(vec3(cos(w) * 0.7, sin(w) * 0.7, r * 0.6));
  vec3 p = vec3(cos(w) * 2.3, sin(w) * 2.3, r * 0.74 + uneven * 1.5 + noise(vec3(r * 0.45, 3.0, 1.0)) * 1.6);
  float n = noise(p) * 0.55;
  n += noise(p * vec3(2.1, 2.1, 2.6) + 7.0) * 0.4;
  n += noise(p * vec3(3.9, 3.9, 4.6) + 17.0) * 0.32 * saturate(1.5 - foot * 18.0);
  vec3 p2 = vec3(cos(w2) * 2.3, sin(w2) * 2.3, p.z + f.x * 0.3);
  n += noise(p2 * vec3(7.0, 7.0, 4.4) + 29.0) * 0.24 * saturate(1.5 - foot * 45.0);
  n += noise(p2 * vec3(15.0, 15.0, 9.0) + 43.0) * 0.17 * saturate(1.5 - foot * 110.0);
  return n;
}
/* premultiplied light and opacity of the disc where a ray pierces it */
vec4 disc(vec3 q, vec3 v, float travelled) {
  float r = length(q.xz);
  if (r < R_IN || r > R_OUT) return vec4(0.0);
  float a = atan(q.z, q.x) * uSpin;
  float foot = uPix * travelled;
  /* two staggered flows hide the endless winding of differential rotation */
  const float PERIOD = 17.0;
  float f1 = fract(uTime / PERIOD), f2 = fract(uTime / PERIOD + 0.5);
  float w1 = 1.0 - abs(2.0 * f1 - 1.0);
  float k1, k2;
  float n = streaks(r, a, f1 * PERIOD, foot, k1) * w1 + streaks(r, a + 2.4, f2 * PERIOD, foot, k2) * (1.0 - w1);
  float knots = (k1 * w1 + k2 * (1.0 - w1)) * (1.0 + 0.4 * (1.0 - abs(2.0 * w1 - 1.0)));
  n *= 1.0 + 0.4 * (1.0 - abs(2.0 * w1 - 1.0));
  float clump = noise(vec3(cos(a - uTime * 0.05) * 3.0, sin(a - uTime * 0.05) * 3.0, r * 0.55));
  float lanes = smoothstep(-0.5, 0.45, noise(vec3(r * 2.3, a * 1.6, 3.0)) * 0.16 + knots * 1.18 + n * 0.45);
  float body = smoothstep(R_IN, R_IN + 0.5, r) * smoothstep(R_OUT, 7.0, r);
  float dens = saturate((0.5 + n * 0.95 + knots * 0.62 + clump * 0.28) * (0.35 + 0.65 * lanes)) * body;
  float temp = pow(R_IN / r, 1.18);
  float beta = sqrt(0.5 / max(r - 1.0, 0.6));
  vec3 flow = normalize(vec3(-q.z, 0.0, q.x)) * uSpin;
  float mu = dot(flow, -normalize(v));
  float g = sqrt(1.0 - beta * beta) / (1.0 - beta * mu) * sqrt(max(1.0 - 1.0 / r, 0.0));
  float boost = pow(g * 1.2, 4.1);
  float t = temp * mix(1.0, g * 1.2, 0.85);
  vec3 col = mix(uDeep, uWarm, smoothstep(0.14, 0.52, t));
  col = mix(col, uHot, smoothstep(0.42, 0.95, t));
  col = mix(col, vec3(0.9, 0.95, 1.08), smoothstep(0.95, 1.35, t));
  float strands = 0.66 + 0.78 * pow(saturate(0.5 + n * 0.85), 2.0);
  /* clouds of hotter gas riding in the flow */
  vec3 cp = vec3(cos(a - uTime * 0.09 * pow(4.0 / r, 1.5)) * 4.5, sin(a - uTime * 0.09 * pow(4.0 / r, 1.5)) * 4.5, r * 0.9);
  strands *= 0.62 + 1.1 * pow(saturate(0.5 + fbm(cp, 4) * 1.25), 2.2);
  strands *= 0.18 + 2.2 * pow(saturate(0.5 + knots * 1.35), 2.2);
  /* torn dust crossing in front of the glow */
  float soot = smoothstep(0.08, 0.5, -knots + noise(vec3(r * 1.1, a * 2.0, 8.0)) * 0.25) * smoothstep(3.2, 6.0, r);
  strands *= 1.0 - 0.75 * soot;
  float power = (0.12 + 5.6 * pow(temp, 2.3)) * boost * strands;
  float inner = exp(-pow((r - R_IN - 0.35) * 2.6, 2.0));
  col = col * power * dens + uHot * inner * boost * 1.7 * (0.6 + n);
  float alpha = saturate(dens * 1.65 + inner * 0.5);
  return vec4(col * min(alpha * 1.3, 1.0), alpha * 0.93);
}

void main() {
  vec3 p = uCamPos;
  vec3 v = viewRay();
  vec3 h = cross(p, v);
  float h2 = dot(h, h);
  vec3 col = vec3(0.0), later = vec3(0.0);
  float trans = 1.0, travelled = 0.0, depth = FAR;
  bool captured = false;
  /* every pass through the disc's plane, lit or not */
  int crossings = 0;
  int steps = int(170.0 + 150.0 * uQuality);
  /* leap straight to the neighbourhood of the hole */
  float far = length(p);
  if (far > 34.0) {
    vec2 s = sphereHit(p, v, 34.0);
    if (s.x > 0.0) { p += v * s.x; travelled = s.x; }
  }
  vec3 ahead = v;
  float grain = jitterNoise();
  float jitter = 0.9 + 0.2 * grain;
  for (int i = 0; i < steps; i++) {
    float r2 = dot(p, p);
    float r = sqrt(r2);
    if (r < 1.02) { captured = true; break; }
    if (r > 40.0 && dot(p, v) > 0.0) break;
    float dt = clamp((r - 0.9) * 0.085, 0.018, 2.4);
    dt = min(dt, 0.05 + abs(p.y) * 0.55 + max(r - R_OUT - 1.0, 0.0));
    if (i == 0) dt *= jitter;
    /* midpoint integration of the photon's bending */
    vec3 a1 = -1.5 * h2 * p / (r2 * r2 * r);
    vec3 pm = p + v * dt * 0.5;
    float m2 = dot(pm, pm);
    vec3 a2 = -1.5 * h2 * pm / (m2 * m2 * sqrt(m2));
    vec3 next = p + (v + a1 * dt * 0.5) * dt;
    vec3 nv = v + a2 * dt;
    if (p.y * next.y < 0.0) {
      float f = p.y / (p.y - next.y);
      vec3 q = mix(p, next, f);
      vec4 d = disc(q, v, travelled + dt * f);
      /* the third and later images are razor thin; let them whisper */
      crossings++;
      /* light that has already swung most of the way round the hole is one of those too */
      if (crossings == 1 && r > 1.95 && dot(normalize(v), ahead) > -0.42) col += trans * d.rgb;
      else later += trans * d.rgb * (crossings > 2 ? 0.05 : 1.0);
      if (d.a > 0.5 && depth >= FAR) depth = travelled + dt * f;
      trans *= 1.0 - d.a;
    }
    /* hot haze lifting off the disc, sampled at a shifting point of each stride so
       that long grazing strides leave no layers behind */
    vec3 at = mix(p, next, fract(grain + float(i) * 0.618));
    float rc = length(at.xz);
    if (rc > R_IN && rc < R_OUT) {
      float thick = 0.05 + rc * 0.022;
      float haze = exp(-abs(at.y) / thick) * pow(R_IN / rc, 2.6);
      float side = saturate(0.5 + 0.5 * dot(normalize(vec3(-at.z, 0.0, at.x)) * uSpin, -normalize(nv)));
      float churn = 0.35 + 1.3 * saturate(0.5 + noise(vec3(at.x * 0.8, at.z * 0.8, at.y * 3.0)));
      col += trans * mix(mix(uDeep, uWarm, 0.7), uHot, pow(R_IN / rc, 2.0)) * haze * dt * (0.08 + 0.42 * side * side) * churn;
    }
    /* the disc has body: ragged clouds of gas standing above and below its plane,
       lit from within and hiding what lies behind them */
    float tall = 0.05 + rc * 0.02;
    if (rc > R_IN && rc < R_OUT && abs(at.y) < tall * 3.2) {
      float a = atan(at.z, at.x) * uSpin;
      float w = a + log(rc) * 3.4 - uTime * 0.11;
      float y = at.y / tall;
      float c = noise(vec3(cos(w) * 4.4, sin(w) * 4.4, rc * 1.15 + y * 0.8 + 21.0));
      c += noise(vec3(cos(w) * 10.5 + c, sin(w) * 10.5, rc * 2.7 + y * 1.9)) * 0.6;
      c += noise(vec3(cos(w) * 23.0, sin(w) * 23.0 + c * 2.0, rc * 6.0 + y * 3.6)) * 0.34;
      float puff = pow(saturate(c * 0.95 + 0.12), 2.0) * exp(-y * y * 0.55) * smoothstep(R_IN, R_IN + 0.7, rc) * smoothstep(R_OUT, 7.5, rc);
      float near_ = pow(R_IN / rc, 1.5);
      float side = saturate(0.5 + 0.5 * dot(normalize(vec3(-at.z, 0.0, at.x)) * uSpin, -normalize(nv)));
      vec3 glow = mix(mix(uDeep, uWarm, smoothstep(0.15, 0.55, near_)), uHot, smoothstep(0.5, 1.0, near_));
      col += trans * glow * puff * dt * near_ * (0.65 + 8.5 * side * side * side);
      trans *= exp(-puff * dt * 2.6);
    }
    p = next; v = nv; travelled += dt;
    if (trans < 0.01) break;
  }
  /* the late images pile into the photon ring at the true edge of the shadow, a
     hairline kept soft so it reads as light and not as a drawn circle */
  col += later * mix(0.004, 0.34, smoothstep(6.72, 6.9, h2));
  if (!captured) {
    vec3 dir = normalize(v);
    /* light bent hard is also spread thin: strongly lensed stars fade instead of
       drawing rings of dashes around the shadow */
    float bent = 1.0 - dot(dir, viewRay());
    col += trans * skyColor(dir) * mix(1.0, 0.22, smoothstep(0.002, 0.07, bent));
  }
  fragColor = vec4(col, depth);
}`;

const LOOKS = [
  { hot: [1.0, 0.8, 0.56], warm: [0.98, 0.4, 0.1], deep: [0.34, 0.052, 0.008] },
  { hot: [1.0, 0.86, 0.68], warm: [1.0, 0.52, 0.18], deep: [0.38, 0.09, 0.016] },
  { hot: [0.8, 0.88, 1.0], warm: [0.3, 0.5, 0.95], deep: [0.05, 0.07, 0.28] },
  { hot: [1.0, 0.74, 0.58], warm: [0.92, 0.24, 0.12], deep: [0.28, 0.018, 0.026] },
];

export class BlackHole extends Scene {
  constructor(engine, seed) {
    super(engine, seed);
    this.main = engine.program('blackhole', FS);
    const r = rng(seed + 611);
    this.look = LOOKS[seed % 4];
    this.mirror = seed === 0 ? 1 : r() < 0.5 ? -1 : 1;
  }

  *bake() {
    this.skyTex = yield* this.sky({
      pole: normalize([-0.46, 0.86, 0.22]),
      core: normalize([0.2 * this.mirror, -0.03, -0.98]),
      tint: [0.62, 0.68, 0.9],
      seed: 81 + this.seed,
    });
  }

  view(u) {
    const m = this.mirror;
    const g = glide(u, 0.3);
    const dist = logMix(38, 11.8, glide(u, 0.32));
    const pos = scale(dirFrom(m * mix(-16, 20, g), mix(8.6, 3.9, smooth(0, 0.8, u)) + smooth(0.75, 1, u) * 3.2), dist);
    const f = normalize(scale(pos, -1));
    const right = normalize(cross(f, [0, 1, 0]));
    const up = cross(right, f);
    const k = smooth(0.0, 0.7, u);
    const look = add(scale(right, m * mix(-5.5, 0.9, k)), scale(up, mix(0.9, -0.15, k)));
    return {
      pos,
      look,
      roll: m * mix(-0.22, -0.065, g),
      fov: mix(40, 52, smooth(0.4, 1.0, u)),
      exposure: mix(1.0, 0.82, g),
      bloom: 0.11,
      spread: 0.95,
      saturation: 1.0,
      vignette: 0.34,
      float: 0.0008,
    };
  }

  uniforms() {
    return {
      uHot: this.look.hot,
      uWarm: this.look.warm,
      uDeep: this.look.deep,
      uSpin: this.mirror,
      uSky: this.skyTex,
      uSkyGain: 0.19,
      uStarGain: 1.5,
    };
  }
}
