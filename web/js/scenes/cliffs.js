/**
 * The nursery: Webb's Cosmic Cliffs (NASA, ESA, CSA, STScI), given depth. A depth
 * map separates the cliffs from the sky; the picture is ray marched as relief so
 * the cliffs slide past the stars as the camera moves, the gas churns and streams
 * off the lit edge, and thin dust drifts in front.
 */
import { HEAD, NOISE, VIEW, SKY } from '../engine/glsl.js';
import { Scene } from './base.js';
import { mix3, glide, mix, smooth, normalize } from '../engine/math.js';

const WIDTH = 4.0;
const HEIGHT = WIDTH / (8192 / 4745);
const RELIEF = 0.41;

const FS = `${HEAD}${NOISE}${VIEW}${SKY}
uniform sampler2D uImage;
uniform sampler2D uDepth;
uniform float uFlowT;
const float W = ${WIDTH.toFixed(3)};
const float H = ${HEIGHT.toFixed(4)};
const float D = ${RELIEF};

/* wider or taller screens get a larger picture, so its edges stay out of frame */
float fit() {
  float a = uRes.x / uRes.y;
  return max(1.0, a / 1.7778) * (a < 1.5 ? pow(min(1.5 / a, 2.1), 0.82) : 1.0);
}
vec2 uvAt(vec3 p) { vec2 q = p.xy / fit(); return vec2(q.x / W + 0.5, 0.5 - q.y / H); }
/* 1 inside the picture, easing to 0 at its border */
float inside(vec2 uv, float soft) {
  vec2 e = smoothstep(vec2(0.0), vec2(soft, soft * W / H), min(uv, 1.0 - uv));
  return e.x * e.y;
}
float relief(vec2 uv) {
  vec3 m = textureLod(uDepth, uv, 2.3).rgb;
  return m.g * D * step(0.002, m.r) * inside(uv, 0.05);
}

/* the gas never sits still: slow eddies, and wisps lifting off the lit cliff edge */
vec2 churn(vec2 uv, float edge) {
  float t = uFlowT;
  vec3 a = noise3(vec3(uv * vec2(9.0, 5.2), t * 0.045));
  vec3 b = noise3(vec3(uv * vec2(31.0, 18.0) + 7.0, t * 0.09));
  vec2 lift = vec2(0.0, 0.0016 * (0.35 + edge)) * (0.5 + 0.5 * a.z);
  return uv + (a.xy * 0.0009 + b.xy * 0.0003) * (0.45 + edge * 1.2) + lift * sin(t * 0.17 + uv.x * 13.0);
}

void main() {
  vec3 o = uCamPos;
  vec3 d = viewRay();
  float t0 = (D - o.z) / d.z;
  float t1 = (-0.02 - o.z) / d.z;
  vec3 col = vec3(0.0);
  float depth = FAR;
  if (!(t0 > 0.0 && t1 > t0)) col = skyColor(d);
  else {
    const int N = 56;
    float dt = (t1 - t0) / float(N);
    float t = t0 + dt * jitterNoise();
    float prev = t0;
    bool hit = false;
    for (int i = 0; i < N; i++) {
      vec3 p = o + d * t;
      if (p.z < relief(uvAt(p))) { hit = true; break; }
      prev = t;
      t += dt;
    }
    if (!hit) t = t1;
    else {
      /* refine between the last two samples */
      float lo = prev, hi = t;
      for (int k = 0; k < 4; k++) {
        float mid = 0.5 * (lo + hi);
        vec3 p = o + d * mid;
        if (p.z < relief(uvAt(p))) hi = mid; else lo = mid;
      }
      t = hi;
    }
    vec3 p = o + d * t;
    vec2 uv = uvAt(p);
    vec3 m = textureLod(uDepth, uv, 1.0).rgb;
    float edge = exp(-pow((m.r - 0.55) * 4.0, 2.0));
    vec2 flow = churn(uv, edge);
    float lod = max(log2(uPix * t / (W * fit()) * 8192.0), 0.0);
    col = textureLod(uImage, flow, lod).rgb;
    /* the dust keeps its bite: a little of its own fine structure given back */
    col = max(col + (col - textureLod(uImage, flow, lod + 1.8).rgb) * 0.34 * (1.0 - smoothstep(0.0, 1.0, lod - 0.5)), col * 0.6);
    /* looking past the edge of the picture (manual mode) finds ordinary sky */
    float seen = inside(uv, 0.025);
    if (seen < 1.0) col = mix(skyColor(d), col, seen);
    /* faint sheets of dust between us and the cliffs, passing at their own speed */
    for (int k = 0; k < 2; k++) {
      float z = k == 0 ? 0.95 : 1.4;
      float tp = (z - o.z) / d.z;
      if (tp > 0.0 && tp < t) {
        vec2 q = uvAt(o + d * tp) * vec2(3.4, 2.0) + vec2(uFlowT * (k == 0 ? 0.0021 : -0.0013), uFlowT * 0.0007) + float(k) * 9.0;
        float v = fbm(vec3(q * 2.4, 3.0 + float(k)), 5);
        float dens = smoothstep(0.06, 0.55, v) * (k == 0 ? 0.42 : 0.26);
        vec3 tint = mix(vec3(0.95, 0.5, 0.2), vec3(0.4, 0.55, 0.75), smoothstep(-0.2, 0.4, noise(vec3(q * 0.7, 21.0))));
        col = col * (1.0 - dens * 0.38) + tint * dens * 0.07 * (0.5 + uv.y);
      }
    }
    /* a few young stars adrift between here and the cliffs, sliding past at their own depths */
    for (int k = 0; k < 4; k++) {
      float z = 0.62 + float(k) * 0.27;
      float tp = (z - o.z) / d.z;
      if (tp <= 0.0 || tp >= t) continue;
      vec2 g = (o + d * tp).xy * (5.5 + float(k) * 0.9) + float(k) * 17.3;
      vec3 h = hash33(vec3(floor(g), 5.0 + float(k)));
      if (h.z > 0.16) continue;
      float r = length(fract(g) - 0.18 - 0.64 * h.xy) / (5.5 + float(k) * 0.9);
      float s = r / (uPix * tp * 0.85);
      float bright = 0.12 + 1.5 * pow(fract(h.z * 91.7), 5.0);
      vec3 tint = mix(vec3(1.0, 0.82, 0.66), vec3(0.75, 0.86, 1.0), fract(h.z * 37.1));
      col += tint * bright * (exp(-s * s) + 0.045 / (1.0 + s * s * 0.35) * smoothstep(0.6, 1.4, bright));
    }
    depth = t;
  }
  /* the blue steam off the crests is eased a little, so its fainter veils keep their own tones */
  float lum = dot(col, vec3(0.3, 0.55, 0.15));
  float blue = smoothstep(0.02, 0.22, col.b - col.r);
  col = mix(col, vec3(lum) * vec3(0.9, 1.0, 1.16), 0.2 * blue) * (1.0 - 0.09 * blue * smoothstep(0.08, 0.35, lum));
  fragColor = vec4(col, depth);
}`;

export class Nursery extends Scene {
  constructor(engine, seed) {
    super(engine, seed);
    this.main = engine.program('cliffs', FS);
    this.mirror = seed % 2 ? -1 : 1;
  }

  *bake() {
    const e = this.e;
    this.skyTex = yield* this.sky({ pole: normalize([0.4, 0.8, 0.45]), core: normalize([-0.9, 0.2, 0.4]), seed: 31 + this.seed });
    this.image = this.own(yield* e.assets.upload('carina.jpg'));
    yield;
    this.depthMap = this.own(e.assets.texture('carina_depth.jpg', { srgb: false }));
    yield;
  }

  view(u) {
    const m = this.mirror;
    const g = glide(u, 0.7);
    const pos = mix3([0.36 * m, 0.15, 2.5], [-0.34 * m, -0.06, 1.86], g);
    const look = mix3([0.07 * m, 0.04, 0], [-0.22 * m, 0.005, 0], glide(u, 0.5));
    return {
      pos,
      look,
      roll: m * mix(-0.012, 0.01, g),
      fov: mix(41, 44, smooth(0, 1, u)),
      exposure: 1.18,
      contrast: 0.04,
      bloom: 0.09,
      saturation: 1.02,
      vignette: 0.3,
      float: 0.001,
    };
  }

  uniforms(f) {
    return { uImage: this.image, uDepth: this.depthMap, uFlowT: f.shot.u * 56, uSky: this.skyTex, uSkyGain: 0.5, uStarGain: 0.5 };
  }
}
