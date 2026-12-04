/** GPU generation of textures, as generators so work spreads over frames. */
import { HEAD, CUBE_DIR } from './glsl.js';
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

/**
 * The sky behind every world is the real one: NASA's Deep Star Maps 2020, turned
 * so that its galactic plane and centre fall where each shot is composed for them.
 * rgb light, a = how crowded the sharp foreground stars should be there.
 */
const SKY_FS = `${HEAD}${CUBE_DIR}
uniform sampler2D uMap;
uniform vec3 uPole;
uniform vec3 uCore;
uniform vec3 uTint;
const vec3 MP = vec3(-0.8663, 0.4367, 0.2426);
const vec3 MC = vec3(0.0031, -0.4809, 0.8768);
vec3 read(vec3 d) {
  vec3 p = normalize(uPole), c = normalize(uCore - p * dot(uCore, p)), s = cross(p, c);
  vec3 m = MP * dot(d, p) + MC * dot(d, c) + cross(MP, MC) * dot(d, s);
  vec2 uv = vec2(atan(m.z, m.x) / TAU + 0.5, acos(clamp(m.y, -1.0, 1.0)) / PI);
  return textureLod(uMap, uv, 0.35).rgb;
}
void main() {
  vec3 d = faceDir();
  vec3 v = read(d);
  /* the picture is stored with a 2.4 curve; the hardware has already undone 2.2 */
  v = pow(v, vec3(1.09));
  float broad = dot(read(normalize(d + vec3(0.02, 0.0, 0.0))) + read(normalize(d - vec3(0.02, 0.0, 0.0)))
    + read(normalize(d + vec3(0.0, 0.02, 0.0))) + read(normalize(d - vec3(0.0, 0.02, 0.0))), vec3(0.0833));
  /* lift the faint sky off black without flattening the star clouds */
  vec3 col = max(v - 0.0045, 0.0) * 0.62 * mix(vec3(1.0), uTint * 1.3, 0.35);
  float density = saturate(0.08 + broad * 9.0);
  fragColor = vec4(col, density);
}`;

export function* bakeSky(engine, { pole, core, tint = [0.74, 0.78, 0.9], size }) {
  const program = engine.program('sky', SKY_FS);
  const map = engine.assets.keep('sky.jpg', { wrap: 'repeat' });
  yield;
  return yield* bakeCube(engine, program, size, { uMap: map, uPole: pole, uCore: core, uTint: tint }, { tile: 512 });
}
