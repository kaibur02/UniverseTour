/** GPU generation of textures, as generators so work spreads over frames. */
import { HEAD, GNOISE, CUBE_DIR } from './glsl.js';
import { texture, mipmap, drawFullscreen } from './gl.js';

export function* bakeCube(engine, program, size, uniforms = {}, { tile = 512, format = 'rgba16f' } = {}) {
  const { gl } = engine;
  const out = texture(gl, 'cube', { w: size, format, mips: true });
  const fbo = gl.createFramebuffer();
  for (let face = 0; face < 6; face++) {
    for (let y = 0; y < size; y += tile) {
      for (let x = 0; x < size; x += tile) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, out.tex, 0);
        gl.viewport(0, 0, size, size);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(x, y, tile, tile);
        program.use({ ...uniforms, uFace: face, uSize: size });
        drawFullscreen(gl);
        gl.disable(gl.SCISSOR_TEST);
        yield;
      }
    }
  }
  gl.deleteFramebuffer(fbo);
  mipmap(gl, out);
  return out;
}

export function* bake2D(engine, program, w, h, uniforms = {}, { tile = 512, format = 'rgba16f', wrap, mips = true } = {}) {
  const { gl } = engine;
  const out = texture(gl, '2d', { w, h, format, mips, wrap });
  const fbo = gl.createFramebuffer();
  for (let y = 0; y < h; y += tile) {
    for (let x = 0; x < w; x += tile) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out.tex, 0);
      gl.viewport(0, 0, w, h);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(x, y, tile, tile);
      program.use({ ...uniforms, uSize2: [w, h] });
      drawFullscreen(gl);
      gl.disable(gl.SCISSOR_TEST);
      yield;
    }
  }
  gl.deleteFramebuffer(fbo);
  if (mips) mipmap(gl, out);
  return out;
}

export function* bake3D(engine, program, n, uniforms = {}, { format = 'rgba16f', perStep = 4, mips = false } = {}) {
  const { gl } = engine;
  const out = texture(gl, '3d', { w: n, h: n, d: n, format, mips });
  const fbo = gl.createFramebuffer();
  for (let z = 0; z < n; z++) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, out.tex, 0, z);
    gl.viewport(0, 0, n, n);
    program.use({ ...uniforms, uLayer: (z + 0.5) / n, uSize3: n });
    drawFullscreen(gl);
    if ((z + 1) % perStep === 0) yield;
  }
  gl.deleteFramebuffer(fbo);
  if (mips) mipmap(gl, out);
  return out;
}

const NOISE_FS = `${HEAD}
uniform float uLayer;
uniform float uSize3;
#define P 16
vec3 gradAt(ivec3 c, float seed) {
  c = ((c % P) + P) % P;
  return normalize(hash33(vec3(c) + seed) * 2.0 - 1.0 + 1e-4);
}
float pnoise(vec3 p, float seed) {
  ivec3 i = ivec3(floor(p));
  vec3 f = fract(p), w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float v[8];
  for (int k = 0; k < 8; k++) {
    ivec3 o = ivec3(k & 1, (k >> 1) & 1, (k >> 2) & 1);
    v[k] = dot(gradAt(i + o, seed), f - vec3(o));
  }
  return mix(mix(mix(v[0], v[1], w.x), mix(v[2], v[3], w.x), w.y), mix(mix(v[4], v[5], w.x), mix(v[6], v[7], w.x), w.y), w.z);
}
float cellular(vec3 p) {
  ivec3 i = ivec3(floor(p));
  vec3 f = fract(p);
  float best = 8.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec3 o = ivec3(x, y, z);
    ivec3 c = (((i + o) % P) + P) % P;
    vec3 d = vec3(o) + hash33(vec3(c) + 5.3) - f;
    best = min(best, dot(d, d));
  }
  return sqrt(best);
}
void main() {
  vec3 p = vec3(gl_FragCoord.xy / uSize3, uLayer) * float(P);
  fragColor = vec4(
    pnoise(p, 3.1) * 0.72 + 0.5,
    pnoise(p, 17.9) * 0.72 + 0.5,
    pnoise(p, 29.3) * 0.72 + 0.5,
    saturate(cellular(p)));
}`;

export function makeNoise(engine, n) {
  const program = engine.program('noise', NOISE_FS);
  const gen = bake3D(engine, program, n, {}, { format: 'rgba8', perStep: n });
  let r = gen.next();
  while (!r.done) r = gen.next();
  const { gl } = engine;
  const t = r.value;
  gl.bindTexture(gl.TEXTURE_3D, t.tex);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.REPEAT);
  return t;
}

/** The galactic background: faint star clouds and dust. rgb light, a = star density. */
const SKY_FS = `${HEAD}${GNOISE}${CUBE_DIR}
uniform vec3 uPole;
uniform vec3 uCore;
uniform vec3 uTint;
uniform float uSeed;
void main() {
  vec3 d = faceDir();
  vec3 s = d + uSeed * 7.31;
  vec3 warp = vec3(gfbm(s * 2.3, 4), gfbm(s * 2.3 + 19.0, 4), gfbm(s * 2.3 + 47.0, 4));
  float lat = dot(d, uPole) + warp.x * 0.07;
  float toCore = max(dot(d, uCore), 0.0);
  float band = exp(-lat * lat / (0.012 + 0.03 * toCore * toCore));
  float wide = exp(-lat * lat / 0.13);
  float clumps = saturate(0.55 + 1.5 * gfbm(s * 9.0 + warp * 1.1, 7));
  float grain = saturate(0.5 + 1.5 * gfbm(s * 44.0 + warp * 1.5, 6));
  float bulge = pow(toCore, 14.0) * exp(-lat * lat / 0.035);

  float lat2 = dot(d, uPole) + warp.y * 0.12;
  float lane = exp(-lat2 * lat2 / 0.0045);
  float fil = 1.0 - abs(gfbm(s * 8.0 + warp * 2.0, 7)) * 2.8;
  float dust = lane * smoothstep(0.35, 0.95, fil) * (0.5 + gfbm(s * 3.0 + 5.0, 4) * 1.6);
  float fine = smoothstep(0.04, 0.42, gfbm(s * 27.0 + warp * 2.6, 6)) * band;
  dust = saturate(dust * 1.25 + fine * 0.55);

  vec3 col = uTint * band * (0.15 + 1.2 * clumps * clumps) * (0.45 + 0.9 * grain * grain) * 0.034;
  col += vec3(1.0, 0.76, 0.5) * bulge * (0.5 + grain) * 0.11;
  col += uTint * wide * 0.0022;
  col *= exp(-dust * vec3(2.4, 2.9, 3.5));

  float emis = smoothstep(0.18, 0.55, gfbm(s * 4.2 + warp * 2.0 + 63.0, 6)) * band;
  col += vec3(0.55, 0.14, 0.2) * emis * emis * 0.05 * (0.3 + grain);
  float far = smoothstep(0.1, 0.75, gfbm(s * 1.7 + warp + 91.0, 5));
  col += vec3(0.07, 0.1, 0.2) * far * far * 0.006;

  float density = saturate((band * (0.35 + clumps) + wide * 0.18) * exp(-dust * 2.4) + 0.1);
  fragColor = vec4(col, density);
}`;

export function* bakeSky(engine, { pole, core, tint = [0.62, 0.68, 0.86], seed = 1, size }) {
  const program = engine.program('sky', SKY_FS);
  return yield* bakeCube(engine, program, size, { uPole: pole, uCore: core, uTint: tint, uSeed: seed }, { tile: 512 });
}
