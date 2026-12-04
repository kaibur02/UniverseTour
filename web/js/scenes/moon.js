/** The frozen moon: fractured ice, polar geysers, and a giant waiting behind. */
import { HEAD, NOISE, GNOISE, CUBE_DIR, VIEW, SKY } from '../engine/glsl.js';
import { bakeCube } from '../engine/bake.js';
import { Scene } from './base.js';
import { GAS_GLSL, bakeFlow, bandTexture, gasLook, ringProfile, ringTexture, RING_IN, RING_OUT } from './gas.js';
import { dirFrom, scale, add, normalize, cross, glide, logMix, mix, smooth, rng } from '../engine/math.js';

const SURF_FS = `${HEAD}${GNOISE}${CUBE_DIR}
uniform float uSeed;
float craters(vec3 p, float chance, out float fresh) {
  vec3 i = floor(p), f = p - i;
  float h = 0.0; fresh = 0.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 o = vec3(x, y, z), c = i + o;
    vec3 k = hash33(c + uSeed);
    if (k.x > chance) continue;
    vec3 q = hash33(c.yzx + uSeed * 1.7);
    float r = 0.12 + 0.42 * k.y * k.y;
    float d = length(o + q - f) / r;
    if (d > 2.2) continue;
    float bowl = d < 1.0 ? (d * d - 1.0) * 0.75 : 0.0;
    float rim = 0.34 * exp(-pow((d - 1.02) * 4.2, 2.0));
    float peak = r > 0.36 ? 0.2 * exp(-d * d * 30.0) : 0.0;
    h += (bowl + rim + peak) * r;
    if (k.z > 0.82) fresh = max(fresh, exp(-d * 1.4));
  }
  return h;
}
void main() {
  vec3 n = faceDir();
  vec3 warp = vec3(gfbm(n * 2.2 + uSeed, 5), gfbm(n * 2.2 + 17.0, 5), gfbm(n * 2.2 + 43.0, 5));
  float h = gfbm(n * 3.0 + warp, 6) * 0.018;
  float fresh = 0.0, f1;
  float young = smoothstep(-0.15, 0.2, gfbm(n * 1.6 + 9.0, 4));
  h += craters(n * 3.1 + warp * 0.2, 0.35, f1) / 3.1 * 0.16; fresh = max(fresh, f1);
  h += craters(n * 8.0 + warp * 0.3, 0.5, f1) / 8.0 * 0.2 * young; fresh = max(fresh, f1 * 0.7);
  h += craters(n * 21.0, 0.55, f1) / 21.0 * 0.22 * young; fresh = max(fresh, f1 * 0.4);
  h += craters(n * 55.0, 0.6, f1) / 55.0 * 0.24;
  h += craters(n * 140.0, 0.6, f1) / 140.0 * 0.22;
  /* double-ridged fractures, densest toward the southern vents */
  float south = smoothstep(0.1, -0.75, n.y);
  float stain = 0.0;
  for (int i = 0; i < 4; i++) {
    float fq = 1.8 + float(i) * 2.3;
    /* long, nearly parallel troughs: stretched along one axis, bent only gently */
    vec3 s = n * fq * vec3(0.38, 1.0, 1.9) + warp * (0.7 + 0.3 * float(i)) + float(i) * 13.7;
    float v = abs(gnoise(s) + gnoise(s * 2.7) * 0.12);
    float w = 0.013 + 0.007 * float(i);
    float gate = smoothstep(-0.2, 0.15, gnoise(n * 2.0 + float(i) * 5.0)) * (0.55 + south);
    float line = (1.0 - smoothstep(0.0, w * 2.4, v)) * saturate(gate);
    float crest = exp(-pow((v - w) / (w * 0.55), 2.0));
    h += (crest * 0.45 - (1.0 - smoothstep(0.0, w * 0.7, v)) * 0.75) * saturate(gate) * 0.0024 / (1.0 + 0.8 * float(i));
    stain = max(stain, line * (1.0 - 0.18 * float(i)));
  }
  h += gfbm(n * 46.0 + warp * 6.0, 6) * 0.0024;
  float albedo = gfbm(n * 4.0 + warp * 2.5, 6);
  fragColor = vec4(h, stain, albedo, fresh);
}`;

const FS = `${HEAD}${NOISE}${VIEW}${SKY}${GAS_GLSL}
uniform samplerCube uSurf;
uniform float uSurfSize;
uniform vec3 uSun;
uniform vec3 uSunColor;
uniform vec4 uGiant;
uniform sampler2D uRing;
uniform vec3 uRingNormal;
uniform vec3 uStain;
uniform float uSunVis;

float heightAt(vec3 n, float lod, float foot) {
  return textureLod(uSurf, n, lod).r + fbmLod(n * 190.0, foot * 190.0, 4, 0.55) * 0.0016;
}
vec3 iceSurface(vec3 p, vec3 d, float t) {
  vec3 n = normalize(p);
  float mu = max(dot(n, -d), 0.001);
  float foot = uPix * t / max(mu, 0.2);
  float lod = max(log2(foot * uSurfSize / 1.571), 0.0);
  vec4 s = textureLod(uSurf, n, lod);
  float step_ = max(foot, 0.0009);
  vec3 t1 = normalize(cross(n, vec3(0.2, 0.9, 0.35))), t2 = cross(n, t1);
  float h0 = heightAt(n, lod, foot);
  float hx = heightAt(normalize(n + t1 * step_), lod, foot);
  float hy = heightAt(normalize(n + t2 * step_), lod, foot);
  vec3 grain = noise3(n * 700.0) * 0.18 * (1.0 - smoothstep(0.1, 0.5, foot * 700.0));
  vec3 m = normalize(n - (t1 * (hx - h0) + t2 * (hy - h0)) / step_ * 1.05 + grain * 0.7);
  float mu0 = dot(n, uSun);
  float shadow = 1.0;
  if (mu0 < 0.5 && mu0 > -0.12) {
    vec3 flat_ = uSun - n * mu0;
    vec3 toSun = flat_ / max(length(flat_), 1e-4);
    float rise = mu0 / max(length(flat_), 0.05);
    float s_ = max(0.0016, foot);
    float j = 0.7 + 0.6 * jitterNoise();
    for (int i = 0; i < 12; i++) {
      float at = s_ * j;
      float hs = heightAt(normalize(n + toSun * at), max(log2(at * 0.2 * uSurfSize), lod), foot);
      float ray = h0 + at * rise + at * at * 0.5;
      shadow = min(shadow, saturate(1.0 - (hs - ray) / (at * 0.05 + 1e-4)));
      s_ *= 1.42;
    }
  }
  vec3 ice = vec3(0.78, 0.82, 0.87) * (0.82 + 0.42 * s.b);
  ice = mix(ice, uStain, s.g * 0.5);
  ice = mix(ice, vec3(0.9, 0.93, 0.96), saturate(s.a * 0.9));
  float diff = max(dot(m, uSun), 0.0);
  float ls = diff / (diff + max(dot(m, -d), 0.04));
  float lit = mix(diff, ls * 1.2, 0.45) * shadow * smoothstep(-0.07, 0.08, mu0);
  vec3 col = ice * uSunColor * lit * 1.75;
  /* the giant's own light fills the night side */
  vec3 gdir = normalize(uGiant.xyz - p);
  float gphase = saturate(0.62 - 0.55 * dot(gdir, uSun));
  col += ice * vec3(0.52, 0.66, 0.9) * saturate(dot(m, gdir) * 0.82 + 0.18) * 0.34 * gphase;
  col += ice * vec3(0.06, 0.1, 0.19) * 0.05 * saturate(0.5 + 0.5 * dot(m, -uSun));
  col += ice * vec3(0.05, 0.08, 0.14) * 0.011;
  return col;
}

float jets(vec3 p) {
  float sum = 0.0;
  for (int k = 0; k < 11; k++) {
    float fk = float(k);
    vec3 h = hash33(vec3(fk, 3.0, 11.0));
    float along_ = (fk - 5.0) * 0.07 + (h.x - 0.5) * 0.085;
    vec3 base = normalize(vec3(along_, -1.0, along_ * 0.42 + (h.y - 0.5) * 0.12));
    vec3 g = hash33(vec3(fk, 29.0, 4.0));
    float vigour = 0.18 + 1.9 * g.x * g.x;
    vec3 axis = normalize(base + (h - 0.5) * vec3(0.34, 0.1, 0.34));
    vec3 r = p - base;
    float along = dot(r, axis);
    if (along < -0.02) continue;
    vec3 side = r - axis * along;
    float width = 0.0028 + max(along, 0.0) * (0.08 + 0.34 * g.y);
    float q = dot(side, side) / (width * width);
    if (q > 38.0) continue;
    float pulse = 0.65 + 0.35 * noise(vec3(along * 26.0 - uTime * 0.55, fk * 7.0, 1.0));
    float fil = saturate(0.6 + 1.5 * noise((p - axis * uTime * 0.012) * vec3(75.0, 20.0, 75.0) + fk));
    float fall = exp(-along * (2.6 + h.z * 3.0 + 4.0 * (1.0 - g.x))) + 4.8 * exp(-max(along, 0.0) * 75.0);
    sum += exp(-dot(r, r) / 0.000045) * vigour * 2.4;
    sum += exp(-q) * fall / (width * 24.0 + 0.12) * pulse * mix(1.0, fil, smoothstep(0.0, 0.05, along)) * vigour * 0.72;
    /* the broad faint fan each jet feeds */
    sum += exp(-q * 0.17) * exp(-along * 7.0) * 0.032 / (width * 14.0 + 0.3) * vigour;
  }
  return sum;
}

void main() {
  vec3 o = uCamPos;
  vec3 d = viewRay();
  float ang = atan(length(cross(d, uSun)), dot(d, uSun));
  vec3 col = skyColor(d);
  col += uSunColor * (1.0 - smoothstep(0.0035 - uPix, 0.0035 + uPix, ang)) * 600.0;
  float depth = FAR;

  /* the giant and its thin rings, far behind */
  vec3 go = (o - uGiant.xyz) / uGiant.w;
  vec2 gh = sphereHit(go, d, 1.0);
  if (gh.x > 0.0) {
    vec3 p = go + d * gh.x;
    float mu = max(dot(p, -d), 0.001), mu0 = dot(p, uSun);
    float relief;
    vec3 tilted = normalize(vec3(p.x * 0.97 + p.y * 0.22, p.y * 0.97 - p.x * 0.22, p.z));
    vec3 albedo = gasAlbedo(tilted, uPix * gh.x * uGiant.w * 0.0 + uPix * gh.x / max(mu, 0.2), relief);
    float day = smoothstep(-0.08, 0.3, mu0) * max(mu0 + 0.06, 0.0);
    col = albedo * uSunColor * day * (0.4 + 0.6 * pow(mu, 0.4)) * 0.95;
    col += albedo * 0.0011;
    float rim = pow(1.0 - mu, 4.0) * smoothstep(-0.3, 0.35, mu0);
    col += vec3(0.55, 0.62, 0.8) * rim * (0.35 + 2.4 * pow(saturate(dot(d, uSun)), 6.0)) * 0.55;
  } else {
    float miss = length(go - d * dot(go, d)) - 1.0;
    if (miss < 0.05 && dot(go, d) < 0.0) {
      vec3 closest = normalize(go - d * dot(go, d));
      float lit = smoothstep(-0.3, 0.35, dot(closest, uSun));
      col += vec3(0.5, 0.6, 0.85) * exp(-miss / 0.0075) * lit * (0.12 + 1.2 * pow(saturate(dot(d, uSun)), 8.0));
    }
  }
  float den = dot(d, uRingNormal);
  if (abs(den) > 1e-5) {
    float t = -dot(go, uRingNormal) / den;
    if (t > 0.0 && (gh.x < 0.0 || t < gh.x)) {
      vec3 p = go + d * t;
      float r = length(p) * 1.0;
      float x = (r - ${RING_IN.toFixed(3)}) / ${(RING_OUT - RING_IN).toFixed(3)};
      if (x > 0.0 && x < 1.0) {
        float foot = uPix * t / max(abs(den), 0.08);
        vec4 k = textureLod(uRing, vec2(x, 0.5), max(log2(foot * 3200.0), 0.0));
        float alpha = 1.0 - exp(-k.a / max(abs(den), 0.03));
        float b = dot(p, uSun);
        float shade = b < 0.0 ? smoothstep(0.98, 1.02, length(p - uSun * b)) : 1.0;
        float glow = 0.2 + 2.2 * pow(saturate(dot(d, uSun)), 5.0) * exp(-k.a);
        col = mix(col, k.rgb * uSunColor * shade * glow * 0.8, alpha);
      }
    }
  }

  vec2 mh = sphereHit(o, d, 1.0);
  if (mh.x > 0.0) { col = iceSurface(o + d * mh.x, d, mh.x); depth = mh.x; }

  /* geysers: ice grains that blaze when the sun is behind them */
  vec2 cap = sphereHit(o - vec3(0.0, -1.3, 0.0), d, 0.82);
  if (cap.y > 0.0) {
    float a = max(cap.x, 0.0), b = cap.y;
    if (mh.x > 0.0) b = min(b, mh.x);
    if (b > a) {
      const int N = 56;
      float ds = (b - a) / float(N), j = jitterNoise(), sum = 0.0, glowSum = 0.0;
      for (int i = 0; i < N; i++) {
        vec3 p = o + d * (a + (float(i) + j) * ds);
        float rr = dot(p, p);
        if (rr < 1.0) continue;
        float dens = jets(p) * smoothstep(0.82, 0.46, length(p - vec3(0.0, -1.3, 0.0)));
        if (dens <= 0.0) continue;
        float bs = dot(p, uSun);
        float vis = bs < 0.0 ? smoothstep(0.995, 1.012, sqrt(max(rr - bs * bs, 0.0))) : 1.0;
        sum += dens * vis * ds;
        glowSum += dens * ds;
      }
      float c = dot(d, uSun);
      float phase = 0.08 + hg(c, 0.78) * 1.1 + hg(c, 0.3) * 0.5;
      col += vec3(0.78, 0.87, 1.0) * uSunColor * sum * phase * 32.0;
      col += vec3(0.5, 0.42, 0.34) * glowSum * 0.012;
      if (sum > 0.02) depth = min(depth, a + (b - a) * 0.5);
    }
  }
  float glare = 0.7 * exp(-ang / 0.005) + 0.07 * exp(-ang / 0.03) + 0.008 * exp(-ang / 0.15) + 0.001 * exp(-ang / 0.6);
  col += uSunColor * 6.0 * glare * uSunVis;
  fragColor = vec4(col, depth);
}`;

export class Moon extends Scene {
  constructor(engine, seed) {
    super(engine, seed);
    this.main = engine.program('moon', FS);
    this.surfProgram = engine.program('moonsurf', SURF_FS);
    const r = rng(seed + 211);
    this.mirror = seed === 0 ? 1 : r() < 0.5 ? -1 : 1;
    this.palette = ['saturn', 'dusk', 'tempest', 'glacier'][seed % 4];
    this.stain = [[0.45, 0.4, 0.36], [0.5, 0.31, 0.2], [0.3, 0.42, 0.5], [0.52, 0.44, 0.32]][seed % 4];
  }

  *bake() {
    const e = this.e;
    this.surfSize = 2048;
    this.surf = this.own(yield* bakeCube(e, this.surfProgram, this.surfSize, { uSeed: this.seed + 7 }, { tile: 128 }));
    this.flowSize = 1024;
    this.flow = this.own(yield* bakeFlow(e, this.palette, this.seed + 3, this.flowSize));
    this.bands = this.own(bandTexture(e.gl, this.palette, this.seed + 3));
    this.ring = this.own(ringTexture(e.gl, ringProfile(this.seed + 9)));
    this.skyTex = yield* this.sky({ pole: normalize([-0.4, 0.78, 0.48]), core: normalize([0.55, -0.1, -0.83]), seed: 41 + this.seed });
  }

  view(u) {
    const m = this.mirror;
    const g = glide(u, 0.55);
    const dist = logMix(1.86, 3.05, glide(u, 0.25));
    const pos = scale(dirFrom(m * mix(-15, 19, g), mix(-13, 2.5, g)), dist);
    const f = normalize(scale(pos, -1));
    const up = [m * 0.12, -1, 0];
    const right = normalize(cross(f, up));
    const screenUp = cross(right, f);
    const look = add(scale([0, -1, 0], mix(0.96, 0.7, g)), add(scale(right, m * mix(0.3, 0.42, g)), scale(screenUp, mix(0.0, 0.04, g))));
    return {
      pos,
      look,
      up,
      roll: m * mix(0.07, -0.02, g),
      fov: mix(40, 36, g),
      sun: dirFrom(180 + m * mix(58, 43, g), mix(-9, -1, g)),
      exposure: 1.05,
      bloom: 0.085,
      saturation: 0.95,
      float: 0.001,
    };
  }

  uniforms(f) {
    const v = f.shot.view;
    const m = this.mirror;
    const giant = scale(dirFrom(180 - m * 24, 7), 52);
    return {
      uSun: v.sun,
      uSunColor: [1.0, 0.95, 0.89],
      uSunVis: 1,
      uGiant: [giant[0], giant[1], giant[2], 11],
      uRingNormal: normalize([m * 0.22, 0.975, 0.03]),
      uSurf: this.surf,
      uSurfSize: this.surfSize,
      uStain: this.stain,
      uFlow: this.flow,
      uBands: this.bands,
      uFlowSize: this.flowSize,
      uCyclone: [0, 0, 1, 0],
      ...gasLook(this.palette),
      uRing: this.ring,
      uSky: this.skyTex,
      uSkyGain: 0.55,
      uStarGain: 0.65,
    };
  }
}
