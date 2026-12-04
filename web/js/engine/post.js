/** Temporal reconstruction, bloom and the filmic finish. */
import { HEAD } from './glsl.js';
import { Target, drawFullscreen } from './gl.js';

const TAA_FS = `${HEAD}
uniform sampler2D uCur;
uniform sampler2D uHist;
uniform vec2 uIRes;
uniform vec2 uORes;
uniform vec2 uJitter;
uniform mat3 uCamRot;
uniform mat3 uPrevRot;
uniform vec3 uDelta;
uniform float uTanHalf;
uniform float uPrevTanHalf;
uniform float uReset;
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 squash(vec3 c) { return c / (1.0 + luma(c)); }
vec3 unsquash(vec3 c) { return c / max(1.0 - luma(c), 1e-4); }
vec3 toY(vec3 c) { return vec3(dot(c, vec3(0.25, 0.5, 0.25)), dot(c, vec3(0.5, 0.0, -0.5)), dot(c, vec3(-0.25, 0.5, -0.25))); }
vec3 fromY(vec3 c) { return vec3(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z); }
vec3 history(vec2 uv) {
  vec2 pos = uv * uORes;
  vec2 c = floor(pos - 0.5) + 0.5;
  vec2 f = pos - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  vec2 w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2;
  vec2 t0 = (c - 1.0) / uORes, t3 = (c + 2.0) / uORes, t12 = (c + w2 / w12) / uORes;
  vec4 s = vec4(0.0);
  s += vec4(texture(uHist, vec2(t12.x, t0.y)).rgb, 1.0) * w12.x * w0.y;
  s += vec4(texture(uHist, vec2(t0.x, t12.y)).rgb, 1.0) * w0.x * w12.y;
  s += vec4(texture(uHist, vec2(t12.x, t12.y)).rgb, 1.0) * w12.x * w12.y;
  s += vec4(texture(uHist, vec2(t3.x, t12.y)).rgb, 1.0) * w3.x * w12.y;
  s += vec4(texture(uHist, vec2(t12.x, t3.y)).rgb, 1.0) * w12.x * w3.y;
  return max(s.rgb / s.a, 0.0);
}
void main() {
  vec2 uv = gl_FragCoord.xy / uORes;
  vec2 ip = uv * uIRes - uJitter;
  ivec2 base = ivec2(floor(ip));
  ivec2 top = ivec2(uIRes) - 1;
  vec3 sum = vec3(0.0), m1 = vec3(0.0), m2 = vec3(0.0);
  float wsum = 0.0, depth = 1e9, nearest = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 q = clamp(base + ivec2(x, y), ivec2(0), top);
    vec4 s = texelFetch(uCur, q, 0);
    if (!(s.r >= 0.0)) s = vec4(0.0, 0.0, 0.0, 60000.0);
    vec2 o = vec2(base + ivec2(x, y)) + 0.5 - ip;
    float d2 = dot(o, o);
    float w = exp(-2.4 * d2);
    vec3 c = squash(s.rgb);
    sum += c * w; wsum += w;
    vec3 yc = toY(c);
    m1 += yc; m2 += yc * yc;
    depth = min(depth, s.a);
    nearest = min(nearest, d2);
  }
  vec3 cur = sum / wsum;
  vec2 p = (2.0 * gl_FragCoord.xy - uORes) / uORes.y;
  vec3 d = normalize(uCamRot * vec3(p * uTanHalf, -1.0));
  vec3 rel = depth < 50000.0 ? d * depth + uDelta : d;
  vec3 q = transpose(uPrevRot) * rel;
  vec2 puv = (q.xy / max(-q.z, 1e-6) / uPrevTanHalf * uORes.y + uORes) / (2.0 * uORes);
  if (uReset > 0.5 || q.z >= 0.0 || any(lessThan(puv, vec2(0.0))) || any(greaterThan(puv, vec2(1.0)))) {
    fragColor = vec4(unsquash(cur), 1.0);
    return;
  }
  float motion = length((puv - uv) * uORes);
  vec3 mean = m1 / 9.0;
  vec3 dev = sqrt(max(m2 / 9.0 - mean * mean, 0.0));
  float gamma = mix(1.9, 1.0, saturate(motion / 3.0));
  vec3 h = toY(squash(history(puv)));
  vec3 off = h - mean;
  vec3 unit = abs(off) / max(dev * gamma, vec3(1e-4));
  float k = max(unit.x, max(unit.y, unit.z));
  if (k > 1.0) h = mean + off / k;
  float up = uORes.y / uIRes.y;
  float confidence = exp(-nearest * up * up * 1.2);
  float alpha = mix(0.035, 0.13, confidence) + saturate(motion / 40.0) * 0.12;
  fragColor = vec4(unsquash(mix(fromY(h), cur, alpha)), 1.0);
}`;

const DOWN_FS = `${HEAD}
uniform sampler2D uSrc;
uniform vec2 uORes;
uniform float uFirst;
vec3 tap(vec2 uv, vec2 t, float x, float y) { return texture(uSrc, uv + t * vec2(x, y)).rgb; }
vec3 box(vec3 a, vec3 b, vec3 c, vec3 d) {
  vec3 s = (a + b + c + d) * 0.25;
  return uFirst > 0.5 ? s / (1.0 + max(s.r, max(s.g, s.b)) * 0.04) : s;
}
void main() {
  vec2 uv = gl_FragCoord.xy / uORes;
  vec2 t = 1.0 / vec2(textureSize(uSrc, 0));
  vec3 a = tap(uv,t,-2.,-2.), b = tap(uv,t,0.,-2.), c = tap(uv,t,2.,-2.);
  vec3 d = tap(uv,t,-2.,0.),  e = tap(uv,t,0.,0.),  f = tap(uv,t,2.,0.);
  vec3 g = tap(uv,t,-2.,2.),  h = tap(uv,t,0.,2.),  i = tap(uv,t,2.,2.);
  vec3 j = tap(uv,t,-1.,-1.), k = tap(uv,t,1.,-1.), l = tap(uv,t,-1.,1.), m = tap(uv,t,1.,1.);
  vec3 col = box(j,k,l,m) * 0.5 + (box(a,b,d,e) + box(b,c,e,f) + box(d,e,g,h) + box(e,f,h,i)) * 0.125;
  fragColor = vec4(col, 1.0);
}`;

const UP_FS = `${HEAD}
uniform sampler2D uSrc;
uniform sampler2D uBase;
uniform vec2 uORes;
uniform float uSpread;
void main() {
  vec2 uv = gl_FragCoord.xy / uORes;
  vec2 t = 1.0 / vec2(textureSize(uSrc, 0));
  vec3 s = texture(uSrc, uv).rgb * 4.0;
  s += (texture(uSrc, uv + vec2(t.x, 0)).rgb + texture(uSrc, uv - vec2(t.x, 0)).rgb
      + texture(uSrc, uv + vec2(0, t.y)).rgb + texture(uSrc, uv - vec2(0, t.y)).rgb) * 2.0;
  s += texture(uSrc, uv + t).rgb + texture(uSrc, uv - t).rgb
     + texture(uSrc, uv + vec2(t.x, -t.y)).rgb + texture(uSrc, uv + vec2(-t.x, t.y)).rgb;
  fragColor = vec4(texture(uBase, uv).rgb + s / 16.0 * uSpread, 1.0);
}`;

const FINAL_FS = `${HEAD}
uniform sampler2D uColor;
uniform sampler2D uBloom;
uniform vec2 uORes;
uniform float uBloomAmount;
uniform float uBloomNorm;
uniform float uExposure;
uniform float uFade;
uniform float uWhite;
uniform float uSaturation;
uniform float uContrast;
uniform float uVignette;
uniform float uFrame;
const mat3 IN = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
const mat3 OUT = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
vec3 film(vec3 c) {
  vec3 v = IN * c;
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return clamp(OUT * (a / b), 0.0, 1.0);
}
vec3 encode(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec2 uv = gl_FragCoord.xy / uORes;
  vec3 col = texture(uColor, uv).rgb;
  vec3 glow = texture(uBloom, uv).rgb * uBloomNorm;
  col = mix(col, glow, uBloomAmount);
  vec2 v = (uv - 0.5) * vec2(uORes.x / uORes.y, 1.0);
  col *= 1.0 - uVignette * smoothstep(0.25, 1.15, length(v));
  col *= uExposure;
  col += uWhite * vec3(1.0, 0.93, 0.85) * 6.0;
  col = film(col * 1.35);
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = max(mix(vec3(l), col, uSaturation), 0.0);
  vec3 e = encode(col);
  e = mix(e, e * e * (3.0 - 2.0 * e), uContrast);
  e *= uFade;
  float n1 = hash12(gl_FragCoord.xy + fract(uFrame * 0.6180339) * 517.0);
  float n2 = hash12(gl_FragCoord.yx + fract(uFrame * 0.7548776) * 431.0);
  float lum = dot(e, vec3(0.333));
  e += (n1 + n2 - 1.0) * (1.0 / 255.0 + 0.011 * smoothstep(0.0, 0.12, lum) * (1.0 - lum)) * step(0.001, uFade);
  fragColor = vec4(clamp(e, 0.0, 1.0), 1.0);
}`;

export class Post {
  constructor(engine) {
    this.e = engine;
    this.taa = engine.program('taa', TAA_FS);
    this.down = engine.program('down', DOWN_FS);
    this.up = engine.program('up', UP_FS);
    this.final = engine.program('final', FINAL_FS);
    this.hist = [];
    this.mips = [];
    this.ups = [];
    this.index = 0;
  }

  resize(w, h) {
    const { gl } = this.e;
    for (const t of [...this.hist, ...this.mips, ...this.ups]) t.dispose();
    this.hist = [new Target(gl, w, h), new Target(gl, w, h)];
    this.mips = [];
    this.ups = [];
    let mw = w;
    let mh = h;
    for (let i = 0; i < 7 && Math.min(mw, mh) > 8; i++) {
      mw = Math.max(1, mw >> 1);
      mh = Math.max(1, mh >> 1);
      this.mips.push(new Target(gl, mw, mh));
      this.ups.push(new Target(gl, mw, mh));
    }
    this.w = w;
    this.h = h;
  }

  run(scene, f, look) {
    const { gl } = this.e;
    const prev = this.hist[this.index];
    this.index ^= 1;
    const next = this.hist[this.index];
    next.bind();
    this.taa.use({
      uCur: scene.tex,
      uHist: prev.tex,
      uIRes: [f.iw, f.ih],
      uORes: [this.w, this.h],
      uJitter: f.jitter,
      uCamRot: f.cam.rot,
      uPrevRot: f.prev.rot,
      uDelta: [0, 1, 2].map((i) => f.cam.pos[i] - f.prev.pos[i]),
      uTanHalf: f.cam.tanHalf,
      uPrevTanHalf: f.prev.tanHalf,
      uReset: f.reset ? 1 : 0,
    });
    drawFullscreen(gl);

    let src = next;
    this.mips.forEach((t, i) => {
      t.bind();
      this.down.use({ uSrc: src.tex, uORes: [t.w, t.h], uFirst: i === 0 ? 1 : 0 });
      drawFullscreen(gl);
      src = t;
    });
    const spread = look.spread ?? 0.85;
    let norm = 1;
    for (let i = this.mips.length - 2; i >= 0; i--) {
      const t = this.ups[i];
      t.bind();
      this.up.use({ uSrc: src.tex, uBase: this.mips[i].tex, uORes: [t.w, t.h], uSpread: spread });
      drawFullscreen(gl);
      src = t;
      norm = 1 + norm * spread;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    this.final.use({
      uColor: next.tex,
      uBloom: src.tex,
      uORes: [gl.drawingBufferWidth, gl.drawingBufferHeight],
      uBloomAmount: look.bloom ?? 0.06,
      uBloomNorm: 1 / norm,
      uExposure: look.exposure ?? 1,
      uFade: look.fade ?? 1,
      uWhite: look.white ?? 0,
      uSaturation: look.saturation ?? 1,
      uContrast: look.contrast ?? 0.12,
      uVignette: look.vignette ?? 0.28,
      uFrame: f.frame,
    });
    drawFullscreen(gl);
  }
}
