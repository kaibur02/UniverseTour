/**
 * Solid rock for the canyon world: buttes built layer by layer, with bedding
 * planes, jointed columns, a caprock and a skirt of fallen debris, and the
 * boulders that have broken off them. Real geometry, so cliffs keep their shape
 * from any distance and under any light.
 */
import { noise3, boulderShapes } from '../engine/rocks.js';
import { Program } from '../engine/gl.js';
import { rng, normalize, smooth, mix } from '../engine/math.js';

const AROUND = 260;
const UP = 230;
/* near plane of the depth the ground and the rock share */
export const DEPTH_NEAR = 0.02;
export const SHADOW_EXTENT = 13;

/** One butte in world space: footprint radius and height in canyon units. */
function* butte(seed, cx, cz, radius, base, top) {
  const r = rng(seed * 53 + 9);
  const n = noise3(seed * 131 + 7);
  /* each has its own jointing, bed thickness, taper, lean and perhaps a cleft */
  const jointing = 0.6 + r() * 1.5;
  const bedding = 0.55 + r() * 1.7;
  const taper = 0.52 + r() * 0.42;
  const lean = [(r() - 0.5) * 0.5, (r() - 0.5) * 0.5];
  const cleft = { a: r() * 6.28, depth: r() < 0.65 ? 0.3 + r() * 0.35 : 0, from: 0.35 + r() * 0.35 };
  const columns = [];
  for (let a = r() * 0.4; a < Math.PI * 2; a += (0.22 + r() * r() * 0.75) * jointing) columns.push({ a, inset: r() * r() * 0.24, drop: r() < 0.4 ? r() * 0.2 : r() * 0.03 });
  const beds = [];
  for (let v = 0.2; v < 1; ) {
    const soft = r() < 0.34;
    /* now and then one great massive bed among the thin ones */
    const massive = r() < 0.13;
    beds.push({ v, out: massive ? 0.015 + r() * 0.03 : soft ? -0.075 - r() * 0.085 : (r() - 0.35) * 0.085 });
    v += massive ? 0.12 + r() * 0.13 : (0.008 + r() * r() * 0.1) * bedding;
  }
  const squash = 0.72 + r() * 0.4;
  const turn = r() * 6.28;
  const height = top - base;
  const fbm = (x, y, z, o) => {
    let s = 0;
    let a = 0.5;
    for (let i = 0; i < o; i++) {
      s += a * n(x, y, z);
      x = x * 2.07 + 5.1;
      y *= 2.07;
      z *= 2.07;
      a *= 0.52;
    }
    return s;
  };
  const point = (i, j) => {
    const th = (i / AROUND) * Math.PI * 2;
    const c = Math.cos(th);
    const s = Math.sin(th);
    const v = j / UP;
    const cap = v > 0.9 ? (v - 0.9) / 0.1 : 0;
    const h = Math.min(v / 0.9, 1);
    const warped = th + fbm(c * 2.3, s * 2.3, h * 2.5, 3) * 0.22;
    const wrap = ((warped % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    let k = columns.length - 1;
    while (k > 0 && columns[k].a > wrap) k--;
    if (wrap < columns[0].a) k = columns.length - 1;
    const col = columns[k];
    const next = columns[(k + 1) % columns.length];
    const gapA = Math.abs(wrap - col.a);
    const gapB = Math.abs(((next.a - wrap + Math.PI * 2) % (Math.PI * 2)));
    const joint = Math.min(gapA, gapB);
    const wall = smooth(0.2, 0.42, h);
    const hv = h + fbm(c * 3.1, s * 3.1, h * 4, 3) * 0.022 + fbm(c * 0.9 + 33, s * 0.9, h * 1.3, 2) * 0.085;
    let b = 0;
    while (b < beds.length - 1 && beds[b + 1].v <= hv) b++;
    const bed = beds[b];
    const into = beds[b + 1] ? (hv - bed.v) / (beds[b + 1].v - bed.v) : 0.5;
    /* no ledge runs all the way round: some stretches have broken away and some are buried */
    const whole = smooth(-0.14, 0.1, fbm(c * 2.2 + b * 1.7, s * 2.2, b * 0.61, 3));
    const ledge = (bed.out * smooth(0, 0.14, into) * (1 - 0.55 * smooth(0.86, 1, into)) - 0.035 * (1 - smooth(0, 0.12, into))) * (0.2 + 0.95 * whole);
    let rr = 1 + fbm(c * 1.4 + 11, s * 1.4, h * 0.7, 4) * 0.62;
    rr *= mix(1.0, taper, smooth(0.25, 0.95, h));
    const off = Math.abs(Math.atan2(Math.sin(wrap - cleft.a), Math.cos(wrap - cleft.a)));
    rr *= 1 - cleft.depth * Math.exp(-((off / 0.28) ** 2)) * smooth(cleft.from - 0.15, cleft.from + 0.3, h);
    rr += wall * (ledge - col.inset * smooth(0.3, 0.8, h + col.inset) - 0.085 * Math.exp(-((joint / 0.035) ** 2)));
    /* hollows where whole slabs have dropped from the face */
    rr -= smooth(0.12, 0.3, fbm(c * 1.7 + 71, s * 1.7, h * 2.4, 3)) * 0.2 * wall;
    /* gullies worn into the lower cliff, and the apron of rubble they feed */
    const flute = 1 - Math.abs(fbm(c * 7.5, s * 7.5, h * 1.2 + 20, 3)) * 3;
    rr -= Math.max(flute, 0) ** 2 * 0.045 * (1 - smooth(0.35, 0.75, h));
    const skirt = Math.max(0, (0.36 - h) / 0.36);
    rr += skirt ** 1.7 * (1.05 + fbm(c * 3.7, s * 3.7, 40, 4) * 1.1);
    const x0 = c * rr;
    const z0 = s * rr * squash;
    /* the cliff is rough; the apron of fines below is smooth and carries loose blocks */
    const calm = 1 - Math.min(skirt * 2.2, 0.8);
    const rough = (fbm(x0 * 5.5, h * height * 9, z0 * 5.5, 5) * 0.11 + fbm(x0 * 17, h * height * 30, z0 * 17, 3) * 0.032) * calm + fbm(x0 * 2.6, h * height * 4, z0 * 2.6, 4) * skirt * 0.3;
    rr += rough * 0.62;
    let y = h * height * (1 - col.drop * smooth(0.55, 1, h)) + fbm(x0 * 3, h * 12, z0 * 3, 3) * 0.045 * (1 - skirt * 0.4);
    if (cap > 0) {
      rr *= Math.max(1 - cap ** 1.35, 0);
      y += (fbm(c * rr * 4 + 60, s * rr * 4, 1, 4) * 0.13 + 0.025 * cap) * Math.min(cap * 5, 1);
    }
    const px = c * rr;
    const pz = s * rr * squash;
    const ct = Math.cos(turn);
    const st = Math.sin(turn);
    const groove = Math.exp(-((joint / 0.05) ** 2)) * wall;
    const ao = Math.min(1, Math.max(0.12, 0.84 + rough * 2.8 + ledge * 2.2 * wall - groove * 0.45 - col.inset * wall - Math.max(flute, 0) * 0.16 * (1 - h)));
    const bow = h * h;
    return [cx + (px * ct - pz * st + lean[0] * bow) * radius, base + y, cz + (px * st + pz * ct + lean[1] * bow) * radius, ao];
  };
  const grid = [];
  for (let j = 0; j <= UP; j++) {
    for (let i = 0; i < AROUND; i++) grid.push(point(i, j));
    if (j % 6 === 5) yield;
  }
  const at = (i, j) => grid[Math.max(0, Math.min(UP, j)) * AROUND + ((i + AROUND) % AROUND)];
  const data = new Float32Array(grid.length * 7);
  for (let j = 0; j <= UP; j++) {
    if (j % 24 === 23) yield;
    for (let i = 0; i < AROUND; i++) {
      const a = at(i + 1, j);
      const b = at(i - 1, j);
      const c = at(i, j + 1);
      const d = at(i, j - 1);
      const u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
      const w = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
      let nor = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]];
      nor = Math.hypot(...nor) > 1e-9 ? normalize(nor) : [0, 1, 0];
      const p = at(i, j);
      data.set([p[0], p[1], p[2], nor[0], nor[1], nor[2], p[3]], (j * AROUND + i) * 7);
    }
  }
  yield;
  const index = new Uint32Array(AROUND * UP * 6);
  let o = 0;
  for (let j = 0; j < UP; j++)
    for (let i = 0; i < AROUND; i++) {
      const a = j * AROUND + i;
      const b = j * AROUND + ((i + 1) % AROUND);
      index.set([a, a + AROUND, b, b, a + AROUND, b + AROUND], o);
      o += 6;
    }
  return { data, index };
}

const VS = `#version 300 es
precision highp float;
invariant gl_Position;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
layout(location = 2) in float aAO;
layout(location = 3) in vec4 iAt;
layout(location = 4) in vec4 iRot;
layout(location = 5) in vec4 iShape;
uniform vec3 uCamPos;
uniform mat3 uCamRot;
uniform float uTanHalf;
uniform vec2 uRes;
uniform vec2 uJitter;
out vec3 vWorld;
out vec3 vNor;
out float vAO;
flat out float vKind;
vec3 turn(vec3 p, vec3 k, float a) { return p * cos(a) + cross(k, p) * sin(a) + k * dot(k, p) * (1.0 - cos(a)); }
void main() {
  vWorld = iAt.xyz + turn(aPos * iShape.xyz, iRot.xyz, iRot.w) * iAt.w;
  vNor = turn(aNor / iShape.xyz, iRot.xyz, iRot.w);
  vAO = aAO;
  vKind = iShape.w;
  vec3 v = transpose(uCamRot) * (vWorld - uCamPos);
  float w = -v.z;
  vec2 clip = vec2(v.x * uRes.y / uRes.x, v.y) / uTanHalf - uJitter * 2.0 / uRes * w;
  gl_Position = vec4(clip, w - 2.0 * ${DEPTH_NEAR}, w);
}`;

const SHADOW_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 3) in vec4 iAt;
layout(location = 4) in vec4 iRot;
layout(location = 5) in vec4 iShape;
uniform mat3 uLight;
uniform vec3 uCenter;
vec3 turn(vec3 p, vec3 k, float a) { return p * cos(a) + cross(k, p) * sin(a) + k * dot(k, p) * (1.0 - cos(a)); }
void main() {
  vec3 q = transpose(uLight) * (iAt.xyz + turn(aPos * iShape.xyz, iRot.xyz, iRot.w) * iAt.w - uCenter);
  gl_Position = vec4(q.xy / ${SHADOW_EXTENT.toFixed(1)}, -q.z / ${(SHADOW_EXTENT * 3).toFixed(1)}, 1.0);
}`;

const SHADOW_FS = `#version 300 es
precision highp float;
out vec4 fragColor;
void main() { fragColor = vec4(1.0); }`;

/** `common` is the canyon's shared lighting, air and terrain code. */
const fragment = (common) => `${common}
in vec3 vWorld;
in vec3 vNor;
in float vAO;
flat in float vKind;
void main() {
  vec3 p = vWorld;
  vec3 rel = p - uCamPos;
  float t = length(rel);
  vec3 d = rel / t;
  float foot = uPix * t;
  vec3 ng = normalize(vNor);
  if (dot(ng, d) > 0.0) ng = normalize(ng - 2.0 * dot(ng, d) * d * 0.5);
  vec4 m = mapAt(p.xz, 3.0);
  vec3 grain = noise3(p * 47.0) * (1.0 - smoothstep(0.2, 0.6, foot * 47.0)) * 0.3
    + noise3(p * 197.0) * (1.0 - smoothstep(0.2, 0.6, foot * 197.0)) * 0.24;
  vec3 crack = noise3(p * 16.0 + 7.0) * (1.0 - smoothstep(0.2, 0.6, foot * 16.0));
  float ledge = noise(vec3(p.x * 5.0, p.y * 57.0, p.z * 5.0)) * (1.0 - smoothstep(0.2, 0.6, foot * 57.0));
  float steep = 1.0 - smoothstep(0.35, 0.8, ng.y);
  vec3 n = normalize(ng + grain + crack * 0.42 + vec3(0.0, ledge * 0.75 * steep, 0.0));
  vec3 rock = strata(p, m.b, foot);
  float dust = smoothstep(0.55, 0.86, n.y + noise(p * 9.0) * 0.25 + fbm(p * 31.0, 3) * 0.3);
  vec3 albedo = mix(rock, uDust * 0.92, dust);
  float ao = vAO * vAO * 0.85 + 0.15;
  float s1 = max(dot(n, uSun), 0.0) * smoothstep(-0.04, 0.1, dot(ng, uSun));
  float s2 = max(dot(n, uSun2), 0.0) * smoothstep(-0.04, 0.1, dot(ng, uSun2));
  float v1 = s1 > 0.0 ? formShadow(p + ng * 0.014) * shadowSteps(p + ng * 0.02, uSun, 18, 0.2) : 0.0;
  float v2 = s2 > 0.0 ? shadowSteps(p + ng * 0.02, uSun2, 14, 0.24) : 0.0;
  /* thin grazing slivers are held back: seen edge-on they read as something molten */
  float broad = smoothstep(0.04, 0.5, dot(ng, uSun)) * smoothstep(0.08, 0.45, abs(dot(ng, d)));
  vec3 col = albedo * (uSunA * s1 * v1 * 3.3 * (0.22 + 0.78 * broad) + uSunB * s2 * v2 * 2.7) * (0.5 + 0.5 * ao);
  col += albedo * (uShade * (0.5 + 0.55 * n.y) + uHorizon * saturate(dot(n.xz, normalize(uSun.xz))) * 0.3) * ao;
  col += uShade * 0.012 * ao;
  /* warm light thrown back up from the sunlit ground */
  col += albedo * uDust * uSunA * saturate(0.55 - n.y * 0.5) * 0.17 * ao;
  col = airFog(col, uCamPos, d, t);
  fragColor = vec4(col, t);
}`;

export class Formations {
  /** Generator: builds the geometry a piece at a time. */
  static *build(engine, { seed, common, list, ground }) {
    const meshes = [];
    for (const [i, f] of list.entries()) {
      meshes.push(yield* butte(seed + i * 7, f.x, f.z, f.radius, f.base, f.top));
      yield;
    }
    const coarse = boulderShapes(seed + 3, 4, 2);
    yield;
    const fine = boulderShapes(seed + 3, 4, 3);
    yield;
    return new Formations(engine, common, meshes, { coarse, fine }, scatter(seed, ground, list));
  }

  constructor(engine, common, buttes, shapes, stones) {
    const { gl } = engine;
    this.e = engine;
    this.program = engine.program('formations', fragment(common), VS);
    this.shadowProgram = engine.program('formationshadow', SHADOW_FS, SHADOW_VS);
    this.draws = [];
    this.age = 0;
    this.buffers = [];
    const buffer = (target, data) => {
      const b = gl.createBuffer();
      gl.bindBuffer(target, b);
      gl.bufferData(target, data, gl.STATIC_DRAW);
      this.buffers.push(b);
      return b;
    };
    const make = (data, index, instances, casts = true) => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      buffer(gl.ARRAY_BUFFER, data);
      [[0, 3, 0], [1, 3, 12], [2, 1, 24]].forEach(([a, n, off]) => {
        gl.enableVertexAttribArray(a);
        gl.vertexAttribPointer(a, n, gl.FLOAT, false, 28, off);
      });
      buffer(gl.ARRAY_BUFFER, instances);
      for (let a = 0; a < 3; a++) {
        gl.enableVertexAttribArray(3 + a);
        gl.vertexAttribPointer(3 + a, 4, gl.FLOAT, false, 48, a * 16);
        gl.vertexAttribDivisor(3 + a, 1);
      }
      buffer(gl.ELEMENT_ARRAY_BUFFER, index);
      gl.bindVertexArray(null);
      this.draws.push({ vao, count: index.length, instances: instances.length / 12, casts });
    };
    const still = new Float32Array([0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 1, 0]);
    for (const b of buttes) make(b.data, b.index, still);
    /* only the larger stones earn fine meshes and shadows of their own */
    const big = stones.filter((s) => s[3] > 0.028);
    const small = stones.filter((s) => s[3] <= 0.028);
    const sets = [[shapes.fine, big, true], [shapes.coarse, small, false]];
    for (const [list, group, casts] of sets) list.forEach(({ pos, nor, ao, faces }, v) => {
      const data = new Float32Array(pos.length * 7);
      for (let i = 0; i < pos.length; i++) {
        const l = Math.hypot(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]) || 1;
        data.set([...pos[i], nor[i * 3] / l, nor[i * 3 + 1] / l, nor[i * 3 + 2] / l, ao[i]], i * 7);
      }
      const index = new Uint32Array(faces.length * 3);
      faces.forEach((f, i) => index.set(f, i * 3));
      const mine = group.filter((_, i) => i % list.length === v);
      if (mine.length) make(data, index, new Float32Array(mine.flat()), casts);
    });
    this.size = 3072;
    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, this.size, this.size);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]])
      gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.tex, 0);
    gl.drawBuffers([gl.NONE]);
    this.map = { target: gl.TEXTURE_2D, tex: this.tex };
  }

  submit(shadowsOnly = false) {
    const { gl } = this.e;
    for (const d of this.draws) {
      if (shadowsOnly && !d.casts) continue;
      gl.bindVertexArray(d.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, d.count, gl.UNSIGNED_INT, 0, d.instances);
    }
    gl.bindVertexArray(null);
  }

  /** Render what the lower sun sees of the rock. Returns the light's frame. */
  castShadows(light, center) {
    const { gl } = this.e;
    /* the sun creeps, so the map only needs refreshing every few frames */
    const moved = !this.last || light.some((v, i) => Math.abs(v - this.last[i]) > 0.0012);
    if (!moved) return;
    this.last = [...light];
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, this.size, this.size);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 2);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.shadowProgram.use({ uLight: light, uCenter: center });
    this.submit(true);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.disable(gl.DEPTH_TEST);
  }

  draw(uniforms) {
    this.program.use(uniforms);
    this.submit();
  }

  dispose() {
    const { gl } = this.e;
    for (const d of this.draws) gl.deleteVertexArray(d.vao);
    for (const b of this.buffers) gl.deleteBuffer(b);
    gl.deleteTexture(this.tex);
    gl.deleteFramebuffer(this.fbo);
  }
}

/** Boulders strewn over the ground: thick at the feet of cliffs, thinning out. */
function scatter(seed, ground, list) {
  const r = rng(seed + 4001);
  const out = [];
  const put = (x, z, size, apron = 0) => {
    const y = Math.max(ground(x, z), apron);
    const axis = normalize([r() - 0.5, r() - 0.5, r() - 0.5]);
    out.push([x, y + size * (r() * 0.35 - 0.1), z, size, ...axis, r() * 6.28, 0.85 + r() * 0.5, 0.55 + r() * 0.45, 0.85 + r() * 0.5, 1]);
  };
  for (const f of list.slice(0, 4))
    for (let i = 0; i < 260; i++) {
      const a = r() * 6.28;
      const d = f.radius * (1.25 + r() * r() * 2.6);
      const near = Math.max(0, 1 - (d / f.radius - 1.25) / 1.3);
      /* blocks resting on the apron sit higher the closer they lie to the cliff */
      put(f.x + Math.cos(a) * d, f.z + Math.sin(a) * d, 0.009 + r() ** 4 * 0.1, f.base + (f.top - f.base) * 0.3 * near * near * near);
    }
  /* loose stone comes in fields, with swept ground between */
  const patch = noise3(seed + 77);
  for (let i = 0, n = 0; i < 9000 && n < 2200; i++) {
    const x = (r() - 0.5) * 8;
    const z = -5 + r() * 15;
    if (patch(x * 1.15, 0.5, z * 1.15) < 0.04) continue;
    n++;
    put(x, z, 0.004 + r() ** 7 * 0.1);
  }
  return out;
}
