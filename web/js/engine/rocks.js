/**
 * Instanced boulders. Meshes are sculpted here in code; their placement lives
 * entirely in the vertex shader, an endless field that wraps around the camera.
 */
import { HEAD, NOISE, SKY } from './glsl.js';
import { Program } from './gl.js';
import { rng, normalize } from './math.js';

function icosphere(level) {
  const t = (1 + Math.sqrt(5)) / 2;
  const verts = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(normalize);
  let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let l = 0; l < level; l++) {
    const cache = new Map();
    const mid = (a, b) => {
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      let i = cache.get(key);
      if (i === undefined) {
        i = verts.push(normalize([0, 1, 2].map((k) => verts[a][k] + verts[b][k]))) - 1;
        cache.set(key, i);
      }
      return i;
    };
    faces = faces.flatMap(([a, b, c]) => {
      const ab = mid(a, b);
      const bc = mid(b, c);
      const ca = mid(c, a);
      return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]];
    });
  }
  return { verts, faces };
}

function noise3(seed) {
  const h = (x, y, z) => {
    const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 17.3) * 43758.5453;
    return s - Math.floor(s);
  };
  return (x, y, z) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const k = Math.floor(z);
    const f = (v) => v * v * (3 - 2 * v);
    const u = f(x - i);
    const v = f(y - j);
    const w = f(z - k);
    const l = (a, b, t) => a + (b - a) * t;
    return l(
      l(l(h(i, j, k), h(i + 1, j, k), u), l(h(i, j + 1, k), h(i + 1, j + 1, k), u), v),
      l(l(h(i, j, k + 1), h(i + 1, j, k + 1), u), l(h(i, j + 1, k + 1), h(i + 1, j + 1, k + 1), u), v),
      w,
    ) * 2 - 1;
  };
}

function sculpt(level, seed) {
  const { verts, faces } = icosphere(level);
  const r = rng(seed * 31 + 5);
  const n = noise3(seed);
  const cuts = Array.from({ length: 9 }, () => ({
    n: normalize([r() - 0.5, r() - 0.5, r() - 0.5]),
    d: 0.76 + r() * 0.4,
  }));
  const craters = Array.from({ length: 7 }, () => ({
    c: normalize([r() - 0.5, r() - 0.5, r() - 0.5]),
    r: 0.18 + r() * r() * 0.6,
  }));
  const pos = verts.map((p) => {
    let k = 1;
    let f = 1.25;
    let a = 0.34;
    for (let o = 0; o < 6; o++) {
      const v = n(p[0] * f + o * 7, p[1] * f, p[2] * f);
      k += a * (o > 1 ? 0.5 - Math.abs(v) : v);
      f *= 2.15;
      a *= 0.5;
    }
    for (const c of craters) {
      const d = Math.hypot(p[0] - c.c[0], p[1] - c.c[1], p[2] - c.c[2]) / c.r;
      if (d < 1.35) k -= c.r * 0.22 * (d < 1 ? 1 - d * d : 0) - c.r * 0.05 * Math.max(0, 1 - Math.abs(d - 1) / 0.35);
    }
    let q = p.map((v) => v * k);
    for (const c of cuts) {
      const over = q[0] * c.n[0] + q[1] * c.n[1] + q[2] * c.n[2] - c.d;
      if (over > 0) q = q.map((v, i) => v - c.n[i] * over * 0.78);
    }
    return q;
  });
  const normals = pos.map(() => [0, 0, 0]);
  for (const [a, b, c] of faces) {
    const e1 = [0, 1, 2].map((i) => pos[b][i] - pos[a][i]);
    const e2 = [0, 1, 2].map((i) => pos[c][i] - pos[a][i]);
    const fn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    for (const v of [a, b, c]) for (let i = 0; i < 3; i++) normals[v][i] += fn[i];
  }
  const data = new Float32Array(pos.length * 6);
  pos.forEach((p, i) => data.set([...p, ...normalize(normals[i])], i * 6));
  return { data, index: new Uint32Array(faces.flat()) };
}

const VS = `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
uniform vec3 uCamPos;
uniform mat3 uCamRot;
uniform float uTanHalf;
uniform vec2 uRes;
uniform vec2 uJitter;
uniform float uTime;
uniform float uCell;
uniform int uGrid;
uniform vec2 uSize;
uniform float uThick;
uniform float uChance;
uniform float uLanes;
uniform float uSeed;
uniform float uClear;
uniform vec3 uDrift;
uniform int uVar;
uniform int uVars;
out vec3 vWorld;
out vec3 vNor;
out vec3 vLocal;
out vec2 vId;
vec3 hash33(vec3 q) { q = fract(q * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yxx) * q.zyx); }
vec3 turn(vec3 p, vec3 k, float a) { return p * cos(a) + cross(k, p) * sin(a) + k * dot(k, p) * (1.0 - cos(a)); }
void main() {
  int id = gl_InstanceID * uVars + uVar;
  ivec2 g = ivec2(id % uGrid, id / uGrid) - uGrid / 2;
  vec2 cell = floor((uCamPos.xz - uDrift.xz) / uCell) + vec2(g);
  vec2 key = mod(cell, 4096.0);
  vec3 h = hash33(vec3(key, uSeed));
  vec3 k = hash33(vec3(key.yx + 19.0, uSeed + 13.0));
  vec3 c = vec3((cell.x + h.x) * uCell, (k.x + k.y - 1.0) * uThick, (cell.y + h.y) * uCell) + uDrift;
  float size = mix(uSize.x, uSize.y, pow(h.z, 5.0));
  /* bodies gather into the same kind of narrow lanes as the ring itself */
  float lane = 0.5 + 0.5 * sin(c.z * 0.83 + sin(c.z * 0.29) * 2.4) * sin(c.z * 2.1 + 1.3);
  float chance = uChance * mix(1.0, smoothstep(0.2, 0.75, lane) * 1.55 + 0.06, uLanes);
  if (k.z > chance || id >= uGrid * uGrid) size = 0.0;
  float edge = length(c.xz - uCamPos.xz) / (float(uGrid) * 0.5 * uCell);
  size *= 1.0 - smoothstep(0.68, 0.97, edge);
  if (distance(c, uCamPos) < size * 2.6 + uClear) size = 0.0;
  vec3 axis = normalize(hash33(vec3(key, uSeed + 31.0)) - 0.5 + 1e-4);
  float angle = h.x * 40.0 + uTime * (h.y - 0.5) * 0.16;
  vec3 shape = vec3(1.0, 0.55 + 0.55 * k.y, 0.72 + 0.55 * h.y);
  vec3 local = turn(aPos * shape, axis, angle);
  vWorld = c + local * size;
  vNor = turn(aNor / shape, axis, angle);
  vLocal = aPos * shape;
  vId = vec2(k.x, size);
  vec3 v = transpose(uCamRot) * (vWorld - uCamPos);
  float w = -v.z;
  vec2 clip = vec2(v.x * uRes.y / uRes.x, v.y) / uTanHalf - uJitter * 2.0 / uRes * w;
  float depth = log2(max(w, 0.002) / 0.002) / log2(4000.0 / 0.002) * 2.0 - 1.0;
  gl_Position = size > 0.0 ? vec4(clip, depth * w, w) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

const FS = `${HEAD}${NOISE}
uniform float uPix;
${SKY}
in vec3 vWorld;
in vec3 vNor;
in vec3 vLocal;
in vec2 vId;
uniform vec3 uCamPos;
uniform vec3 uSun;
uniform vec3 uSunColor;
uniform float uSunI;
uniform vec3 uAlbedo;
uniform vec3 uAlbedo2;
uniform float uIce;
uniform vec3 uBounceDir;
uniform vec3 uBounce;
uniform vec3 uFill;
uniform float uSlab;
uniform vec4 uHaze;
void main() {
  vec3 q = vLocal * 2.6 + vId.x * 37.0;
  vec3 bump = noise3(q) * 0.45 + noise3(q * 3.1) * 0.3 + noise3(q * 9.7) * 0.2;
  bump += (noise3(q * 27.0) * 0.16) * saturate(vId.y * 3.0);
  vec3 n = normalize(normalize(vNor) + bump * 1.05);
  vec3 view = vWorld - uCamPos;
  float dist = length(view);
  vec3 d = view / dist;
  float mott = fbm(q * 0.8, 4);
  vec3 albedo = mix(uAlbedo, uAlbedo2, smoothstep(-0.18, 0.3, mott + (vId.x - 0.5) * 0.5));
  albedo *= 0.8 + 0.5 * saturate(0.5 + fbm(q * 3.3, 3) * 1.4);
  float ndl = dot(n, uSun);
  float geo = smoothstep(-0.15, 0.25, dot(normalize(vNor), uSun));
  /* sunlight dims with depth inside the ring slab */
  float cover = uSlab > 0.0 ? exp(-max(uSlab - vWorld.y * sign(uSun.y), 0.0) * 0.16 / max(abs(uSun.y), 0.08)) : 1.0;
  cover = mix(0.3, 1.0, cover);
  float nv = max(dot(n, -d), 0.0);
  float diff = max(ndl, 0.0) * geo / (1.0 + 0.4 * (1.0 - nv));
  vec3 col = albedo * uSunColor * uSunI * diff * cover * 0.34;
  /* ice: light bleeding through thin edges when looking toward the sun */
  float toward = pow(saturate(dot(d, uSun)), 5.0);
  float rim = pow(1.0 - saturate(dot(normalize(vNor), -d)), 2.4);
  col += uIce * albedo * uSunColor * vec3(0.75, 0.9, 1.1) * uSunI * cover * (rim * (0.08 + 0.7 * toward) + 0.02 * toward);
  vec3 hlf = normalize(uSun - d);
  col += uIce * uSunColor * uSunI * pow(max(dot(n, hlf), 0.0), 18.0) * 0.035 * geo * cover;
  /* pits and creases hold their own shadow */
  col *= 0.5 + 0.5 * smoothstep(-0.35, 0.2, fbm(q * 2.1 + 5.0, 3));
  col += albedo * uBounce * saturate(dot(n, uBounceDir) * 0.65 + 0.35);
  col += albedo * uFill * (0.6 + 0.4 * n.y);
  float haze = 1.0 - exp(-dist * uHaze.w * exp(-abs(vWorld.y) * 0.5));
  vec3 air = uHaze.rgb * (0.18 + 2.6 * pow(saturate(dot(d, uSun)), 7.0) + 14.0 * pow(saturate(dot(d, uSun)), 90.0));
  col = mix(col, air, haze);
  fragColor = vec4(col, dist);
}`;

export class RockField {
  constructor(engine, { levels = [4, 2, 1], variants = 4, seed = 1 } = {}) {
    const { gl } = engine;
    this.e = engine;
    this.variants = variants;
    this.program = engine.programs.get('rocks');
    if (!this.program) {
      this.program = new Program(gl, FS, VS, 'rocks');
      engine.programs.set('rocks', this.program);
    }
    this.meshes = levels.map((level) =>
      Array.from({ length: variants }, (_, v) => {
        const m = sculpt(level, seed * 11 + v + 1);
        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        const vb = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, vb);
        gl.bufferData(gl.ARRAY_BUFFER, m.data, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
        const ib = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.index, gl.STATIC_DRAW);
        gl.bindVertexArray(null);
        return { vao, vb, ib, count: m.index.length };
      }),
    );
  }

  /** Draw tiers over whatever the target holds; rocks occlude each other. */
  draw(f, uniforms, tiers) {
    const { gl } = this.e;
    f.target.bind(f.iw, f.ih);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    for (const tier of tiers) {
      const grid = tier.grid;
      const meshes = this.meshes[tier.lod];
      const count = Math.ceil((grid * grid) / this.variants);
      meshes.forEach((mesh, v) => {
        this.program.use({
          ...f.uniforms,
          ...uniforms,
          uCell: tier.cell,
          uGrid: grid,
          uSize: tier.size,
          uThick: tier.thick,
          uChance: tier.chance,
          uSeed: tier.seed,
          uClear: tier.clear ?? 0.1,
          uDrift: tier.drift ?? [0, 0, 0],
          uVar: v,
          uVars: this.variants,
        });
        gl.bindVertexArray(mesh.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0, count);
      });
    }
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
  }

  dispose() {
    const { gl } = this.e;
    for (const m of this.meshes.flat()) {
      gl.deleteVertexArray(m.vao);
      gl.deleteBuffer(m.vb);
      gl.deleteBuffer(m.ib);
    }
  }
}
