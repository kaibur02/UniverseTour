/** Ringed giants: the opening dawn, and the pale giant rising out of darkness. */
import { HEAD, NOISE, VIEW, SKY } from '../engine/glsl.js';
import { Scene } from './base.js';
import { GAS_GLSL, bakeFlow, bandTexture, ringProfile, ringTexture, gasLook } from './gas.js';
import { RINGWORLD_GLSL, OBLATE, sunVisibility } from './ringworld.js';
import { dirFrom, scale, add, normalize, cross, glide, logMix, mix, smooth, rng } from '../engine/math.js';

const FS = `${HEAD}${NOISE}${VIEW}${SKY}${GAS_GLSL}${RINGWORLD_GLSL}
uniform vec4 uMoon;
uniform float uDazzle;
vec3 moonSurface(vec3 p, vec3 d) {
  vec3 n = normalize(p - uMoon.xyz);
  float craters = worley(n * 5.0 + 3.0) * 0.7 + worley(n * 14.0) * 0.45;
  vec3 bump = noise3(n * 9.0) * 0.5 + noise3(n * 27.0) * 0.3;
  vec3 m = normalize(n + bump * 0.35);
  vec3 albedo = vec3(0.21, 0.2, 0.19) * (0.55 + craters * 0.6 + fbm(n * 4.0, 4) * 0.7);
  float diff = max(dot(m, uSun), 0.0) * smoothstep(-0.04, 0.12, dot(n, uSun));
  vec3 toPlanet = normalize(-uMoon.xyz);
  float shine = max(dot(n, toPlanet), 0.0) * 0.006;
  return albedo * uSunColor * uSunI * (diff * 0.3 * planetShadow(p) + shine);
}

void main() {
  vec3 o = uCamPos;
  vec3 d = viewRay();
  vec3 sunV = cross(d, uSun);
  float ang = atan(length(sunV), dot(d, uSun));
  vec3 col = skyColor(d);
  float disk = 1.0 - smoothstep(uSunSize - uPix, uSunSize + uPix, ang);
  if (disk > 0.0) {
    float limb = sqrt(max(1.0 - pow(ang / uSunSize, 2.0), 0.0));
    col += disk * uSunColor * uSunI * 120.0 * (0.4 + 0.6 * limb);
  }
  float depth = FAR;

  vec3 o2 = vec3(o.x, o.y / uOblate, o.z);
  vec3 d2 = vec3(d.x, d.y / uOblate, d.z);
  float stretch = length(d2);
  vec2 ph = sphereHit(o2, d2 / stretch, 1.0);
  float tp = ph.x > 0.0 ? ph.x / stretch : -1.0;

  vec2 mh = sphereHit(o - uMoon.xyz, d, uMoon.w);
  if (mh.x > 0.0 && (tp < 0.0 || mh.x < tp)) { col = moonSurface(o + d * mh.x, d); depth = mh.x; }
  bool planet = tp > 0.0 && tp < depth;
  if (planet) { col = planetSurface(o + d * tp, d, tp); depth = tp; }

  float tr = abs(d.y) > 1e-5 ? -o.y / d.y : -1.0;
  vec4 ring = vec4(0.0);
  if (tr > 0.0 && tr < depth) ring = shadeRing(o + d * tr, d, tr);
  bool behind = tr > -dot(o, d);
  if (behind) col = ring.rgb + col * (1.0 - ring.a);

  if (!(mh.x > 0.0 && depth == mh.x && mh.x < -dot(o, d))) {
    vec3 light, trans;
    atmosphere(o, d, planet ? tp : -1.0, light, trans);
    /* the limb burns brightest where the sun stands behind it and fades round the globe */
    light *= mix(1.0, 0.3 + 1.7 * exp(-ang / 0.13), uDazzle);
    /* ring ice in front of the limb takes its share of that light away */
    if (!behind) light *= 1.0 - ring.a;
    col = col * trans + light;
  }
  if (!behind) col = ring.rgb + col * (1.0 - ring.a);
  if (ring.a > 0.25) depth = min(depth, tr);

  /* a vast, tenuous outer ring that only shows against the light */
  if (tr > 0.0 && (!planet || tr < tp)) {
    vec3 q = o + d * tr;
    float r = length(q.xz);
    float haze = 0.5 * exp(-pow((r - 3.1) / 0.75, 2.0)) + 0.3 * exp(-pow((r - 4.3) / 1.3, 2.0));
    float thick = min(0.012 / max(abs(d.y), 0.04), 1.0) * smoothstep(2.5, 2.9, r);
    float fwd = pow(saturate(dot(d, uSun)), 9.0);
    col += vec3(0.36, 0.36, 0.66) * haze * thick * (fwd + 0.12 * pow(saturate(dot(d, uSun)), 3.0)) * planetShadow(q) * (0.8 + 0.4 * noise(vec3(r * 11.0, 2.0, 5.0))) * 0.105;
  }
  /* glare belongs to the eye, so it sits over everything */
  float glare = 0.8 * exp(-ang / 0.0055) + 0.065 * exp(-ang / 0.028) + 0.005 * exp(-ang / 0.13) + 0.0005 * exp(-ang / 0.6);
  /* once bare sun reaches the lens it blazes: a broad veil and the aperture's six rays */
  if (uDazzle > 0.0) {
    vec3 sx = normalize(cross(uSun, vec3(0.0, 1.0, 0.0))), sy = cross(sx, uSun);
    float phi = atan(dot(d, sy), dot(d, sx));
    float ray = (pow(abs(cos(phi * 3.0 + 0.42)), 380.0) + 0.45 * pow(abs(cos(phi * 3.0 + 1.99)), 900.0)) * saturate(0.55 + 1.3 * noise(vec3(phi * 5.0, ang * 7.0, 4.0)));
    glare += uDazzle * (1.6 * exp(-ang / 0.0085) + 0.05 * exp(-ang / 0.05) + 0.0042 * exp(-ang / 0.24) + ray * (0.032 * exp(-ang / 0.036) + 0.0018 * exp(-ang / 0.11))) + uDazzle * 0.0009 * exp(-ang / 0.5);
  }
  col += uSunColor * uSunI * glare * uSunVis;
  fragColor = vec4(col, depth);
}`;

export class Ringed extends Scene {
  constructor(engine, seed, style = 'dawn') {
    super(engine, seed);
    this.style = style;
    this.main = engine.program('ringed', FS);
    const dawn = ['saturn', 'dusk', 'jupiter', 'glacier'];
    const pale = ['saturn', 'glacier', 'dusk', 'saturn'];
    this.palette = (style === 'dawn' ? dawn : pale)[seed % 4];
    this.ringTint = this.palette === 'glacier' ? 'ice' : this.palette === 'dusk' ? 'rust' : 'saturn';
    const r = rng(seed + (style === 'dawn' ? 5 : 9));
    this.mirror = seed === 0 ? 1 : r() < 0.5 ? -1 : 1;
    this.moonPhase = r();
  }

  *bake() {
    const e = this.e;
    this.flowSize = 1536;
    this.flow = this.own(yield* bakeFlow(e, this.palette, this.seed, this.flowSize));
    this.bands = this.own(bandTexture(e.gl, this.palette, this.seed, e.assets.pixels('saturn_bands.png')));
    this.profile = ringProfile(this.seed + 2, this.ringTint, e.assets.pixels('ring_profile.png'));
    this.ring = this.own(ringTexture(e.gl, this.profile));
    const m = this.mirror;
    this.skyTex = yield* this.sky({
      pole: normalize([-0.52 * m, 0.83, 0.2]),
      core: normalize([-0.42 * m, -0.2, -0.88]),
      tint: [0.6, 0.67, 0.88],
      seed: 3 + this.seed,
    });
  }

  /** Camera, sun and exposure at progress u of the shot. */
  view(u, t) {
    const m = this.mirror;
    if (this.style === 'dawn') {
      const g = glide(u, 0.55);
      const dist = logMix(3.4, 7.7, glide(u, 0.55) ** 0.82);
      /* we sit just under the ring plane with the sun above it, so the rings are seen the
         way only a spacecraft sees them: lit from behind, thin rings glowing, the dense one dark */
      const under = mix(5.4, 9.4, g);
      const cam = scale(dirFrom(m * mix(-11.5, 8.5, g), -under), dist);
      const f = normalize(scale(cam, -1));
      const right = normalize(cross(f, [0, 1, 0]));
      const up = cross(right, f);
      const look = add(scale(right, m * mix(0.62, 0.98, g)), scale(up, mix(0.42, 0.24, g)));
      /* the sun is placed against the limb itself: hidden, then breaking over it at
         the middle of the shot, then climbing clear */
      const clock = (m * mix(-36, 12, g) * Math.PI) / 180;
      const limb = (Math.asin(1 / dist) * OBLATE) / Math.hypot(OBLATE * Math.sin(clock), Math.cos(clock));
      const off = mix(mix(-2.3, 0.12, smooth(0.05, 0.46, u)), 2.1, smooth(0.52, 1.0, u));
      const away = limb + (off * Math.PI) / 180;
      const side = add(scale(right, Math.sin(clock)), scale(up, Math.cos(clock)));
      return {
        pos: cam,
        look,
        roll: -0.15 * m,
        fov: 36,
        sun: add(scale(f, Math.cos(away)), scale(side, Math.sin(away))),
        sunColor: [1.0, 0.9, 0.78],
        exposure: mix(1.2, 1.02, smooth(0.3, 0.7, u)),
        bloom: 0.052,
        moon: [0, 50, 0, 0],
      };
    }
    const g = glide(u, 0.45);
    const dist = logMix(8.6, 6.0, glide(u / 0.68, 0.3)) * Math.pow(3.6, smooth(0.66, 1.0, u) ** 1.4);
    const cam = scale(dirFrom(m * mix(-6, 9, g), mix(17, 10.5, g)), dist);
    const f = normalize(scale(cam, -1));
    const right = normalize(cross(f, [0, 1, 0]));
    const up = cross(right, f);
    const look = add(scale(right, m * mix(-1.12, -0.2, glide(u, 0.2))), scale(up, mix(0.5, 0.04, g)));
    return {
      pos: cam,
      look,
      roll: 0.2 * m,
      fov: 33,
      sun: dirFrom(m * mix(148, 66, smooth(0.0, 0.9, u)), mix(8, 21, g)),
      sunColor: [1.0, 0.95, 0.88],
      exposure: mix(0.9, 1.15, smooth(0.0, 0.45, u)) + 0.15 * smooth(0.7, 1, u),
      moon: [3.6 * m, -0.05, 1.4 - 1.2 * g, 0.065],
    };
  }

  uniforms(f) {
    const v = f.shot.view;
    return {
      uSun: v.sun,
      uSunColor: v.sunColor,
      uSunSize: 0.0042,
      uSunVis: sunVisibility(v.pos, v.sun, this.profile),
      /* backlit, the shadowed ice still shows its lanes by light from the rest of the system */
      uShadeLift: this.style === 'dawn' ? 1.7 : 0,
      uPenumbra: this.style === 'dawn' ? 0 : 0.009,
      uDazzle: this.style === 'dawn' ? Math.min(Math.sqrt(sunVisibility(v.pos, v.sun, this.profile)) * 1.15, 1) : 0,
      uSunI: 6.0,
      uRing: this.ring,
      uFlow: this.flow,
      uBands: this.bands,
      uFlowSize: this.flowSize,
      uCyclone: [0, 0, 1, 0],
      ...gasLook(this.palette),
      uOblate: OBLATE,
      uExt: this.palette === 'glacier' ? [1.4, 3.6, 5.2] : [2.0, 3.4, 6.0],
      uHaze: this.palette === 'glacier' ? [0.7, 0.95, 1.1] : [1.25, 0.95, 0.66],
      uMoon: v.moon,
      uSky: this.skyTex,
      /* with the sun in frame the lens stops down and the faint sky sinks away */
      uSkyGain: this.style === 'dawn' ? 0.34 * (1 - 0.7 * sunVisibility(v.pos, v.sun, this.profile)) : 0.14,
      uNight: this.style === 'dawn' ? 0.0072 : 0.0008,
      uStarGain: this.style === 'dawn' ? 1 - 0.75 * sunVisibility(v.pos, v.sun, this.profile) : 0.6,
    };
  }
}
