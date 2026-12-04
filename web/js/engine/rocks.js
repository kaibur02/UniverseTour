/**
 * Boulders. Meshes are sculpted here in code as rubble aggregates and broken
 * shards. Their placement is an endless, deterministic field: each cell owns one
 * body for ever (shape, spin and all), so nothing changes as the camera moves.
 * They are drawn after temporal reconstruction, at full resolution with 4x
 * multisampling and a sun shadow map, so tumbling bodies never smear.
 */
import { HEAD, NOISE, SKY } from './glsl.js';
import { Program } from './gl.js';
import { rng, normalize, cross, dot } from './math.js';

const LEVELS = 6;
const VARIANTS = 6;
const STRIDE = 12;

/* geometry is built by generators, so preparing a world never stalls a frame */
function run(steps) {
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}

function* icosphere(levels) {
  const t = (1 + Math.sqrt(5)) / 2;
  const verts = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(normalize);
  let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  /* every level keeps the vertices of the one before, so coarse meshes are prefixes */
  const out = [{ count: verts.length, faces }];
  for (let l = 0; l < levels; l++) {
    const cache = new Map();
    const mid = (a, b) => {
      const key = a < b ? a * 65536 + b : b * 65536 + a;
      let i = cache.get(key);
      if (i === undefined) {
        i = verts.push(normalize([0, 1, 2].map((k) => verts[a][k] + verts[b][k]))) - 1;
        cache.set(key, i);
      }
      return i;
    };
    const finer = new Array(faces.length * 4);
    for (let i = 0; i < faces.length; i++) {
      const [a, b, c] = faces[i];
      const ab = mid(a, b);
      const bc = mid(b, c);
      const ca = mid(c, a);
      finer[i * 4] = [a, ab, ca];
      finer[i * 4 + 1] = [b, bc, ab];
      finer[i * 4 + 2] = [c, ca, bc];
      finer[i * 4 + 3] = [ab, bc, ca];
      if (i % 2500 === 2499) yield;
    }
    faces = finer;
    out.push({ count: verts.length, faces });
  }
  return { verts, levels: out };
}

let sphereCache = null;

export function noise3(seed) {
  const h = (x, y, z) => {
    let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ seed;
    n = Math.imul(n ^ (n >>> 13), 1103515245);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  return (x, y, z) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const k = Math.floor(z);
    const a = x - i;
    const b = y - j;
    const c = z - k;
    const u = a * a * (3 - 2 * a);
    const v = b * b * (3 - 2 * b);
    const w = c * c * (3 - 2 * c);
    const x00 = h(i, j, k) + (h(i + 1, j, k) - h(i, j, k)) * u;
    const x10 = h(i, j + 1, k) + (h(i + 1, j + 1, k) - h(i, j + 1, k)) * u;
    const x01 = h(i, j, k + 1) + (h(i + 1, j, k + 1) - h(i, j, k + 1)) * u;
    const x11 = h(i, j + 1, k + 1) + (h(i + 1, j + 1, k + 1) - h(i, j + 1, k + 1)) * u;
    const y0 = x00 + (x10 - x00) * v;
    const y1 = x01 + (x11 - x01) * v;
    return (y0 + (y1 - y0) * w) * 2 - 1;
  };
}

/** Radius of one body along every direction of the finest sphere. */
function* sculpt(verts, seed, shard) {
  const r = rng(seed * 31 + 5);
  const n = noise3(seed * 977 + 13);
  const unit = () => normalize([r() - 0.5, r() - 0.5, r() - 0.5]);
  const lumps = Array.from({ length: shard ? 8 : 12 }, (_, i) => {
    const c = unit();
    const far = i < 4 ? 0.42 + r() * 0.22 : 0.55 + r() * 0.28;
    return { c: c.map((v) => v * far), r: i < 4 ? 0.34 + r() * 0.24 : 0.14 + r() * r() * 0.26, far };
  });
  const cuts = Array.from({ length: shard ? 8 : 3 }, () => ({ n: unit(), d: (shard ? 0.68 : 0.84) + r() * 0.34 }));
  const rough = 0.75 + r() * 0.5;
  const craters = Array.from({ length: 16 }, (_, i) => ({ c: unit(), r: i < 3 ? 0.3 + r() * 0.35 : 0.07 + r() * r() * 0.2 }));
  const body = (p) => {
    const wx = n(p[0] * 1.7 + 5, p[1] * 1.7, p[2] * 1.7) * 0.16;
    const wy = n(p[0] * 1.7, p[1] * 1.7 + 9, p[2] * 1.7) * 0.16;
    const d = normalize([p[0] + wx, p[1] + wy, p[2] - wx]);
    /* soft union of overlapping masses: a rubble pile rather than a pitted ball */
    let sum = Math.pow(shard ? 0.86 : 0.7, 9);
    for (const l of lumps) {
      const along = d[0] * l.c[0] + d[1] * l.c[1] + d[2] * l.c[2];
      const disc = along * along - l.far * l.far + l.r * l.r;
      if (disc > 0) sum += Math.pow(Math.max(along + Math.sqrt(disc), 0), 9);
    }
    let k = Math.pow(sum, 1 / 9);
    let f = 1.6;
    let a = 0.16;
    for (let o = 0; o < 7; o++) {
      const v = n(p[0] * f + o * 7.3, p[1] * f, p[2] * f);
      if (o < 2 || !shard) k += a * (o === 0 ? v : o === 1 ? Math.abs(v) - 0.28 : (v * 0.75 + (Math.abs(v) - 0.28) * 0.6) * rough);
      f *= 2.07;
      a *= o < 2 ? 0.56 : 0.5;
    }
    for (const c of craters) {
      const dx = p[0] - c.c[0];
      const dy = p[1] - c.c[1];
      const dz = p[2] - c.c[2];
      const q = Math.sqrt(dx * dx + dy * dy + dz * dz) / c.r;
      if (q < 1.4) k += c.r * (q < 1 ? -0.2 * (1 - q * q) : 0) + c.r * 0.055 * Math.max(0, 1 - Math.abs(q - 1) / 0.4);
    }
    let q = [p[0] * k, p[1] * k, p[2] * k];
    for (const c of cuts) {
      const over = q[0] * c.n[0] + q[1] * c.n[1] + q[2] * c.n[2] - c.d;
      if (over > 0) {
        const e = over * (shard ? 0.82 : 0.55);
        q = [q[0] - c.n[0] * e, q[1] - c.n[1] * e, q[2] - c.n[2] * e];
      }
    }
    return q;
  };
  const pos = new Array(verts.length);
  for (let i = 0; i < verts.length; i++) {
    pos[i] = body(verts[i]);
    if (i % 1800 === 1799) yield;
  }
  /* broken faces are not polished: roughen the shards after they split */
  if (shard)
    for (let i = 0; i < pos.length; i++) {
      const p = verts[i];
      let k = 1;
      let f = 2.4;
      let a = 0.13;
      for (let o = 0; o < 6; o++) {
        k += a * (0.42 - Math.abs(n(p[0] * f + 31 + o * 5.1, p[1] * f, p[2] * f))) * rough;
        f *= 2.07;
        a *= 0.55;
      }
      pos[i] = [pos[i][0] * k, pos[i][1] * k, pos[i][2] * k];
      if (i % 4000 === 3999) yield;
    }
  /* bring every body to a comparable size */
  let mean = 0;
  for (const q of pos) mean += Math.hypot(q[0], q[1], q[2]);
  mean /= pos.length;
  return pos.map((q) => [q[0] / mean, q[1] / mean, q[2] / mean]);
}

/**
 * A real body from its measured radii (Eros, Itokawa, Phobos, Bennu: NASA shape
 * models resampled onto this sphere), with rubble finer than the models resolve.
 */
function* measured(verts, radii, seed) {
  const n = noise3(seed * 977 + 13);
  const pos = new Array(verts.length);
  for (let i = 0; i < verts.length; i++) {
    const p = verts[i];
    let k = 1;
    let f = 4.2;
    let a = 0.075;
    for (let o = 0; o < 5; o++) {
      const v = n(p[0] * f + o * 5.7, p[1] * f, p[2] * f);
      k += a * (o < 2 ? v * 0.7 : Math.abs(v) - 0.26);
      f *= 2.1;
      a *= 0.58;
    }
    const r = radii[i] * k;
    pos[i] = [p[0] * r, p[1] * r, p[2] * r];
    if (i % 4000 === 3999) yield;
  }
  /* comparable in size to the generated bodies, and none reaching past their bounds */
  let mean = 0;
  let far = 0;
  for (const q of pos) {
    const l = Math.hypot(q[0], q[1], q[2]);
    mean += l;
    far = Math.max(far, l);
  }
  const unit = Math.max(mean / pos.length, far / 1.62);
  return pos.map((q) => [q[0] / unit, q[1] / unit, q[2] / unit]);
}

/** Crevice darkening: how far each vertex sits below its smoothed surroundings. */
function* occlusion(pos, faces) {
  const count = pos.length;
  const radius = Float32Array.from(pos, (q) => Math.hypot(q[0], q[1], q[2]));
  const sum = new Float32Array(count);
  const hits = new Float32Array(count);
  let cur = radius.slice();
  const passes = [3, 14];
  const results = [];
  let done = 0;
  for (const upto of passes) {
    for (; done < upto; done++) {
      sum.fill(0);
      hits.fill(0);
      for (const [a, b, c] of faces) {
        sum[a] += cur[b] + cur[c];
        sum[b] += cur[c] + cur[a];
        sum[c] += cur[a] + cur[b];
        hits[a] += 2;
        hits[b] += 2;
        hits[c] += 2;
      }
      for (let i = 0; i < count; i++) cur[i] = sum[i] / hits[i];
      yield;
    }
    results.push(cur.slice());
  }
  return Float32Array.from(radius, (v, i) => Math.min(1, Math.max(0, 0.62 + (v - results[0][i]) * 22 + (v - results[1][i]) * 3.2)));
}

function normals(pos, count, faces) {
  const out = new Float32Array(count * 3);
  for (const [a, b, c] of faces) {
    const A = pos[a];
    const B = pos[b];
    const C = pos[c];
    const ux = B[0] - A[0];
    const uy = B[1] - A[1];
    const uz = B[2] - A[2];
    const vx = C[0] - A[0];
    const vy = C[1] - A[1];
    const vz = C[2] - A[2];
    const x = uy * vz - uz * vy;
    const y = uz * vx - ux * vz;
    const z = ux * vy - uy * vx;
    for (const i of [a, b, c]) {
      out[i * 3] += x;
      out[i * 3 + 1] += y;
      out[i * 3 + 2] += z;
    }
  }
  return out;
}

const PLACE = `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
layout(location = 2) in float aAO;
layout(location = 3) in vec4 iAt;
layout(location = 4) in vec4 iRot;
layout(location = 5) in vec4 iShape;
vec3 turn(vec3 p, vec3 k, float a) { return p * cos(a) + cross(k, p) * sin(a) + k * dot(k, p) * (1.0 - cos(a)); }
`;

const VS = `#version 300 es
precision highp float;
${PLACE}
uniform mat3 uCamRot;
uniform float uTanHalf;
uniform vec2 uRes;
out vec3 vRel;
out vec3 vNor;
out vec3 vLocal;
out float vAO;
flat out vec4 vRot;
flat out vec2 vId;
flat out vec3 vShape;
flat out float vCover;
void main() {
  vec3 local = aPos * iShape.xyz;
  /* never narrower than a few pixels across: what is lost in size is given back as faintness */
  float px = iAt.w / max(length(iAt.xyz) * 2.0 * uTanHalf / uRes.y, 1e-9);
  float grow = max(1.0, 2.4 / max(px, 0.05));
  vCover = 1.0 / (grow * grow);
  vRel = iAt.xyz + turn(local, iRot.xyz, iRot.w) * iAt.w * grow;
  vNor = aNor / iShape.xyz;
  vLocal = local;
  vAO = aAO;
  vRot = iRot;
  vId = vec2(iShape.w, iAt.w);
  vShape = iShape.xyz;
  vec3 v = transpose(uCamRot) * vRel;
  float w = -v.z;
  vec2 clip = vec2(v.x * uRes.y / uRes.x, v.y) / uTanHalf;
  float depth = log2(max(w, 0.001) / 0.001) / log2(6000.0 / 0.001) * 2.0 - 1.0;
  gl_Position = vec4(clip, depth * w, w);
}`;

const SHADOW_VS = `#version 300 es
precision highp float;
${PLACE}
uniform mat3 uLight;
uniform vec3 uCenter;
uniform float uExtent;
void main() {
  vec3 rel = iAt.xyz + turn(aPos * iShape.xyz, iRot.xyz, iRot.w) * iAt.w - uCenter;
  vec3 q = transpose(uLight) * rel;
  gl_Position = vec4(q.xy / uExtent, -q.z / (uExtent * 3.0), 1.0);
}`;

const SHADOW_FS = `#version 300 es
precision highp float;
out vec4 fragColor;
void main() { fragColor = vec4(1.0); }`;

const FS = `${HEAD}${NOISE}
precision highp sampler2DShadow;
uniform float uPix;
uniform vec2 uRes;
${SKY}
in vec3 vRel;
in vec3 vNor;
in vec3 vLocal;
in float vAO;
flat in vec4 vRot;
flat in vec2 vId;
flat in vec3 vShape;
flat in float vCover;
uniform vec3 uSun;
uniform vec3 uSunColor;
uniform float uSunI;
uniform vec3 uAlbedo;
uniform vec3 uAlbedo2;
uniform float uIce;
uniform vec3 uBounceDir;
uniform vec3 uBounce;
uniform vec3 uBelow;
uniform vec3 uFill;
uniform float uSlab;
/* 1 softens the bare rock into rounded, snow-covered ice */
uniform float uSnow;
uniform float uCamY;
uniform vec4 uHaze;
uniform sampler2DShadow uShadow;
uniform mat3 uLight;
uniform vec3 uCenter;
uniform float uExtent;
uniform sampler2D uDepth;
uniform float uOcclude;
vec3 turn(vec3 p, vec3 k, float a) { return p * cos(a) + cross(k, p) * sin(a) + k * dot(k, p) * (1.0 - cos(a)); }

/* regolith and frost relief, filtered to the pixel */
float relief(vec3 q, float foot) {
  float s = 0.0, a = 0.15, f = 1.0;
  for (int i = 0; i < 6; i++) {
    float keep = 1.0 - smoothstep(0.18, 0.48, foot * f);
    if (keep <= 0.0) break;
    vec3 p = q * f + float(i) * 11.7;
    float h = noise(p);
    if (i == 1 || i == 3) h = -abs(h) - saturate(1.0 - worley(p * 0.8) * 2.2) * 0.38 + 0.35;
    s += a * keep * h;
    f *= 2.31; a *= 0.47;
  }
  return s;
}

float shadowAt(vec3 rel, vec3 n) {
  vec3 q = transpose(uLight) * (rel + n * uExtent * 0.0016 - uCenter);
  vec3 c = vec3(q.xy / uExtent, -q.z / (uExtent * 3.0)) * 0.5 + 0.5;
  if (any(lessThan(c.xy, vec2(0.003))) || any(greaterThan(c.xy, vec2(0.997)))) return 1.0;
  vec2 tx = vec2(1.3 / float(textureSize(uShadow, 0).x));
  float s = 0.0;
  float bias = 0.00045;
  s += texture(uShadow, vec3(c.xy, c.z - bias)) * 2.0;
  s += texture(uShadow, vec3(c.xy + tx * vec2(1.0, 0.4), c.z - bias));
  s += texture(uShadow, vec3(c.xy + tx * vec2(-0.4, 1.0), c.z - bias));
  s += texture(uShadow, vec3(c.xy + tx * vec2(-1.0, -0.4), c.z - bias));
  s += texture(uShadow, vec3(c.xy + tx * vec2(0.4, -1.0), c.z - bias));
  float inside = smoothstep(1.0, 0.8, max(abs(c.x - 0.5), abs(c.y - 0.5)) * 2.0);
  return mix(1.0, s / 6.0, inside);
}

void main() {
  float dist = length(vRel);
  if (uOcclude > 0.5) {
    float behind = texture(uDepth, gl_FragCoord.xy / uRes).a;
    if (dist > behind) discard;
  }
  vec3 d = vRel / dist;
  float size = vId.y;
  vec3 no = normalize(vNor);
  vec3 q = vLocal * 3.4 + vId.x * 53.0;
  float foot = uPix * dist / max(size, 1e-5) * 3.4;
  float e = max(foot * 0.6, 0.012);
  float h = relief(q, foot);
  vec3 g = vec3(relief(q + vec3(e, 0, 0), foot), relief(q + vec3(0, e, 0), foot), relief(q + vec3(0, 0, e), foot)) - h;
  g /= e;
  vec3 nb = normalize(no - (g - no * dot(g, no)) * (0.95 - 0.42 * uSnow));
  vec3 n = normalize(turn(nb, vRot.xyz, vRot.w));
  vec3 ng = normalize(turn(no, vRot.xyz, vRot.w));

  /* clean frost gathers on the high points, darker stained ice in the hollows */
  float mott = fbmLod(q * 0.55, foot * 0.55, 5, 0.58);
  float frost = saturate((vAO - 0.55) * 1.5 + mott * 1.7 + h * 1.6 + (vId.x - 0.5) * 0.7 + 0.42);
  vec3 albedo = mix(uAlbedo, uAlbedo2, smoothstep(0.12, 0.85, frost));
  albedo *= 0.86 + 0.3 * saturate(0.5 + fbmLod(q * 2.7, foot * 2.7, 3, 0.6) * 1.6);
  float ao = mix(0.28, 1.0, smoothstep(0.12, 0.78, vAO)) * saturate(0.82 + h * 1.1);

  float ndl = dot(n, uSun);
  float nv = max(dot(n, -d), 0.02);
  float geo = smoothstep(-0.08, 0.16, dot(ng, uSun));
  float shade = geo > 0.0 ? shadowAt(vRel, ng) : 0.0;
  float cover = uSlab > 0.0 ? exp(-max(uSlab - (vRel.y + uCamY) * sign(uSun.y), 0.0) * 0.16 / max(abs(uSun.y), 0.08)) : 1.0;
  cover = mix(0.32, 1.0, cover);
  /* airless regolith: flatter than a matte ball, bright right up to the limb */
  float lit = max(ndl, 0.0);
  /* the view angle is held off zero, or every sunward silhouette would glow as a white line */
  float diff = mix(lit, 1.6 * lit / (lit + max(nv, 0.34)), 0.4);
  vec3 sunE = uSunColor * uSunI * cover * shade * geo;
  vec3 col = albedo * sunE * diff * 0.3;
  vec3 hv = normalize(uSun - d);
  float glint = pow(saturate(noise(q * 34.0) * 1.7), 6.0) * (1.0 - smoothstep(0.1, 0.35, foot * 34.0));
  col += uIce * sunE * (pow(max(dot(n, hv), 0.0), 26.0) * 0.05 * frost + pow(max(dot(n, hv), 0.0), 8.0) * glint * 0.24);
  /* light bleeding through thin ice when looking toward the sun: a soft glow inside
     the edge that has died away before the silhouette itself */
  float toward = pow(saturate(dot(d, uSun)), 5.0);
  float graze = saturate(dot(n, -d));
  float rim = pow(1.0 - graze, 2.0) * smoothstep(0.0, 0.55, saturate(dot(ng, -d)));
  col += uIce * albedo * uSunColor * vec3(0.7, 0.9, 1.15) * uSunI * cover * (rim * (0.025 + 0.2 * toward) + 0.025 * toward) * ao * (0.35 + 0.65 * frost);
  /* the great bright sheet below, the planet, and the black sky above */
  col += albedo * uBelow * pow(saturate(0.52 - 0.5 * n.y), 1.4) * ao;
  col += albedo * uBounce * saturate(dot(n, uBounceDir) * 0.75 + 0.25) * ao;
  col += albedo * uFill * (0.65 + 0.35 * n.y) * ao;
  float haze = 1.0 - exp(-dist * uHaze.w * exp(-abs(vRel.y + uCamY) * 0.5));
  float s = saturate(dot(d, uSun));
  vec3 air = uHaze.rgb * (0.18 + 2.6 * pow(s, 7.0) + 14.0 * pow(s, 90.0));
  col = mix(col, air, haze);
  fragColor = vec4(col * vCover, vCover);
}`;

/* integer hash stream: each cell of each tier draws the same numbers for ever */
let state = 0;
function seedCell(x, z, s) {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(z, 0x165667b1) ^ Math.imul(s + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  state = (h ^ (h >>> 13)) >>> 0 || 1;
}
function next() {
  state ^= state << 13;
  state >>>= 0;
  state ^= state >>> 17;
  state ^= state << 5;
  state >>>= 0;
  return state / 4294967296;
}

/** A few coarse-to-medium boulder meshes for worlds that place them on ground. */
export function boulderShapes(seed, count = 4, level = 4) {
  sphereCache ??= run(icosphere(LEVELS));
  const { faces, count: n } = sphereCache.levels[level];
  const verts = sphereCache.verts.slice(0, n);
  return Array.from({ length: count }, (_, v) => {
    const pos = run(sculpt(verts, seed * 13 + v + 1, v % 2 === 1));
    return { pos, ao: run(occlusion(pos, faces)), nor: normals(pos, n, faces), faces };
  });
}

export class RockField {
  /** Generator: sculpts the shapes in small steps so the work spreads over frames. */
  static *build(engine, { seed = 1, shards = 2, shapes = null } = {}) {
    sphereCache ??= yield* icosphere(LEVELS);
    const meshes = [];
    for (let v = 0; v < VARIANTS; v++) {
      const verts = sphereCache.verts;
      const real = shapes && v < VARIANTS - shards && (v + 1) * verts.length <= shapes.length;
      const pos = real
        ? yield* measured(verts, shapes.subarray(v * verts.length, (v + 1) * verts.length), seed + v)
        : yield* sculpt(verts, seed * 11 + v + 1, v >= VARIANTS - shards);
      const ao = yield* occlusion(pos, sphereCache.levels[LEVELS].faces);
      const levels = [null];
      const finest = normals(pos, pos.length, sphereCache.levels[LEVELS].faces);
      yield;
      for (let level = 1; level <= LEVELS; level++) {
        const { count, faces } = sphereCache.levels[level];
        /* the two finest levels share their shading, so swapping between them does not show */
        const nor = level >= LEVELS - 1 ? finest : normals(pos, count, faces);
        const data = new Float32Array(count * 7);
        for (let i = 0; i < count; i++) {
          const l = Math.hypot(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]) || 1;
          data.set([pos[i][0], pos[i][1], pos[i][2], nor[i * 3] / l, nor[i * 3 + 1] / l, nor[i * 3 + 2] / l, ao[i]], i * 7);
        }
        if (level > 3) yield;
        const index = new Uint32Array(faces.length * 3);
        for (let i = 0; i < faces.length; i++) index.set(faces[i], i * 3);
        levels.push({ data, index });
        if (level > 3) yield;
      }
      meshes.push(levels);
    }
    return new RockField(engine, meshes);
  }

  constructor(engine, shapes) {
    const { gl } = engine;
    this.e = engine;
    this.program = engine.program('rocks', FS, VS);
    this.shadowProgram = engine.program('rockshadow', SHADOW_FS, SHADOW_VS);
    this.instances = gl.createBuffer();
    this.capacity = 40000;
    this.raw = new Float32Array(this.capacity * STRIDE);
    this.sorted = new Float32Array(this.capacity * STRIDE);
    this.bucket = new Uint8Array(this.capacity);
    this.counts = new Int32Array(VARIANTS * (LEVELS + 1));
    this.starts = new Int32Array(VARIANTS * (LEVELS + 1));
    this.meshes = shapes.map((levels) =>
      levels.map((level) => {
        if (!level) return null;
        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        const vb = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, vb);
        gl.bufferData(gl.ARRAY_BUFFER, level.data, gl.STATIC_DRAW);
        [[0, 3, 0], [1, 3, 12], [2, 1, 24]].forEach(([a, n, off]) => {
          gl.enableVertexAttribArray(a);
          gl.vertexAttribPointer(a, n, gl.FLOAT, false, 28, off);
        });
        for (const a of [3, 4, 5]) {
          gl.enableVertexAttribArray(a);
          gl.vertexAttribDivisor(a, 1);
        }
        const ib = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, level.index, gl.STATIC_DRAW);
        gl.bindVertexArray(null);
        return { vao, vb, ib, count: level.index.length };
      }),
    );
    this.shadowSize = 3072;
    this.shadowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, this.shadowSize, this.shadowSize);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]])
      gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.shadowFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
    gl.drawBuffers([gl.NONE]);
  }

  /** Walk every cell near the camera and list the bodies that can be seen or cast shadows. */
  gather(f, tiers, bodies, time, shadow) {
    const cam = f.cam;
    const m = cam.rot;
    const tanY = cam.tanHalf;
    const tanX = (tanY * f.iw) / f.ih;
    const pix = (2 * tanY) / f.ih;
    const raw = this.raw;
    let n = 0;
    const emit = (x, y, z, size, variant, ax, ay, az, angle, sx, sy, sz, tone, boost) => {
      if (n >= this.capacity) return;
      const reach = size * 1.7;
      const depth = -(m[6] * x + m[7] * y + m[8] * z);
      let seen = depth > -reach;
      if (seen) seen = Math.abs(m[0] * x + m[1] * y + m[2] * z) < Math.max(depth, 0) * tanX + reach * 1.8 && Math.abs(m[3] * x + m[4] * y + m[5] * z) < Math.max(depth, 0) * tanY + reach * 1.8;
      if (!seen) {
        if (!shadow || size < shadow.extent * 0.004) return;
        const cx = x - shadow.center[0];
        const cy = y - shadow.center[1];
        const cz = z - shadow.center[2];
        if (cx * cx + cy * cy + cz * cz > shadow.extent * shadow.extent * 2.2) return;
      }
      const px = size / (Math.max(Math.hypot(x, y, z) - size, size * 0.5) * pix);
      /* detail changes only while the difference is hard to see */
      let level = px > 95 ? 6 : px > 36 ? 5 : px > 15 ? 4 : px > 6 ? 3 : px > 2.5 ? 2 : 1;
      level = Math.min(LEVELS, level + boost);
      const o = n * STRIDE;
      raw[o] = x;
      raw[o + 1] = y;
      raw[o + 2] = z;
      raw[o + 3] = size;
      raw[o + 4] = ax;
      raw[o + 5] = ay;
      raw[o + 6] = az;
      raw[o + 7] = angle;
      raw[o + 8] = sx;
      raw[o + 9] = sy;
      raw[o + 10] = sz;
      raw[o + 11] = tone;
      this.bucket[n] = variant * (LEVELS + 1) + level;
      n++;
    };
    const spin = (rate) => {
      const ax = next() - 0.5;
      const ay = next() - 0.5;
      const az = next() - 0.5;
      const l = Math.hypot(ax, ay, az) || 1;
      return [ax / l, ay / l, az / l, next() * 6.2832 + time * (next() < 0.5 ? -1 : 1) * rate * (0.5 + next())];
    };
    for (const t of tiers) {
      const half = t.grid >> 1;
      const drift = t.drift ?? [0, 0, 0];
      const baseX = Math.floor((cam.pos[0] - drift[0]) / t.cell);
      const baseZ = Math.floor((cam.pos[2] - drift[2]) / t.cell);
      const radius = half * t.cell;
      for (let j = -half; j <= half; j++) {
        for (let i = -half; i <= half; i++) {
          const gx = baseX + i;
          const gz = baseZ + j;
          seedCell(gx, gz, t.seed);
          const x = (gx + next()) * t.cell + drift[0] - cam.pos[0];
          const z = (gz + next()) * t.cell + drift[2] - cam.pos[2];
          const edge = Math.hypot(x, z) / radius;
          if (edge > 0.9) continue;
          const pick = next();
          let chance = t.chance;
          if (t.lanes) {
            /* bodies gather into the same kind of narrow lanes as the ring itself */
            const wz = z + cam.pos[2];
            const lane = 0.5 + 0.5 * Math.sin(wz * 0.83 + Math.sin(wz * 0.29) * 2.4) * Math.sin(wz * 2.1 + 1.3);
            const s = Math.min(1, Math.max(0, (lane - 0.2) / 0.55));
            chance *= s * s * (3 - 2 * s) * 1.55 + 0.06;
          }
          if (pick > chance) continue;
          let size = t.size[0] + (t.size[1] - t.size[0]) * next() ** 6;
          const fade = Math.min(1, Math.max(0, (edge - 0.62) / 0.26));
          size *= 1 - fade * fade * (3 - 2 * fade);
          if (size <= 0) continue;
          let wy = (next() + next() - 1) * t.thick + drift[1];
          if (t.ceil !== undefined) wy = Math.min(wy, t.ceil - size * 1.35);
          const y = wy - cam.pos[1];
          if (x * x + y * y + z * z < (size * 1.05 + (t.clear ?? 0)) ** 2) continue;
          /* `whole` tiers leave out the broken shards, which end the list of shapes */
          /* or `kinds` names the shapes this tier may draw on */
          const any = next();
          const variant = t.kinds ? t.kinds[(any * t.kinds.length) | 0] : (any * (t.whole ? VARIANTS - 2 : VARIANTS)) | 0;
          const rate = (t.spin ?? 0.12) * Math.min(2.4, Math.sqrt(t.size[1] / Math.max(size, t.size[0])) * 0.6);
          const [ax, ay, az, angle] = spin(rate);
          /* from rounded aggregates to flat slabs and long splinters, unless the tier holds to lumps */
          const [lo, wide] = t.lumps ? [[0.78, 0.55, 0.74], [0.54, 0.46, 0.42]] : [[0.72, 0.42, 0.7], [0.72, 0.62, 0.5]];
          emit(x, y, z, size, variant, ax, ay, az, angle, lo[0] + next() * wide[0], lo[1] + next() * wide[1], lo[2] + next() * wide[2], next(), 0);
        }
      }
    }
    for (const b of bodies) {
      seedCell(b.seed, 7, 99);
      const [ax, ay, az, angle] = spin(b.spin ?? 0.05);
      const v = b.drift ?? [0, 0, 0];
      emit(b.pos[0] + v[0] * time - cam.pos[0], b.pos[1] + v[1] * time - cam.pos[1], b.pos[2] + v[2] * time - cam.pos[2], b.size, b.variant % VARIANTS, ax, ay, az, angle, ...(b.shape ?? [1.1, 0.78, 0.95]), b.tone ?? 0.5, 1);
    }
    /* group by shape and detail for instanced drawing */
    this.counts.fill(0);
    for (let i = 0; i < n; i++) this.counts[this.bucket[i]]++;
    let at = 0;
    for (let k = 0; k < this.counts.length; k++) {
      this.starts[k] = at;
      at += this.counts[k];
    }
    const cursor = Int32Array.from(this.starts);
    for (let i = 0; i < n; i++) {
      const to = cursor[this.bucket[i]]++ * STRIDE;
      const from = i * STRIDE;
      for (let k = 0; k < STRIDE; k++) this.sorted[to + k] = raw[from + k];
    }
    return n;
  }

  submit(maxLevel = LEVELS) {
    const { gl } = this.e;
    for (let v = 0; v < VARIANTS; v++) {
      for (let level = 1; level <= LEVELS; level++) {
        const k = v * (LEVELS + 1) + level;
        if (!this.counts[k]) continue;
        const mesh = this.meshes[v][Math.min(level, maxLevel)];
        gl.bindVertexArray(mesh.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
        const base = this.starts[k] * STRIDE * 4;
        for (let a = 0; a < 3; a++) gl.vertexAttribPointer(3 + a, 4, gl.FLOAT, false, STRIDE * 4, base + a * 16);
        gl.drawElementsInstanced(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0, this.counts[k]);
      }
    }
    gl.bindVertexArray(null);
  }

  /**
   * Draw tiers (and hand-placed bodies) over the reconstructed frame. `f` is the
   * late-pass frame; `shadowReach` is how far around the viewer shadows are cast.
   */
  draw(f, uniforms, tiers, { bodies = [], shadowReach = 12, occlude = false, behind = null } = {}) {
    const { gl } = this.e;
    const cam = f.cam;
    const sun = uniforms.uSun;
    const right = normalize(cross(sun, Math.abs(sun[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const up = cross(right, sun);
    const light = [...right, ...up, ...sun];
    const forward = [-cam.rot[6], -cam.rot[7], -cam.rot[8]];
    const center = forward.map((v) => v * shadowReach * 0.62);
    const shadow = { center, extent: shadowReach };
    const n = this.gather(f, tiers, bodies, f.time, shadow);
    if (!n) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
    gl.bufferData(gl.ARRAY_BUFFER, this.sorted.subarray(0, n * STRIDE), gl.STREAM_DRAW);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.viewport(0, 0, this.shadowSize, this.shadowSize);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 2);
    /* the map must not be bound for sampling while it is being drawn into */
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.shadowProgram.use({ uLight: light, uCenter: center, uExtent: shadowReach });
    this.submit(5);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.disable(gl.DEPTH_TEST);

    f.layer(() => {
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      this.program.use({
        ...f.uniforms,
        uBelow: [0, 0, 0],
        uSnow: 0,
        ...uniforms,
        uCamY: cam.pos[1],
        uShadow: { target: gl.TEXTURE_2D, tex: this.shadowTex },
        uLight: light,
        uCenter: center,
        uExtent: shadowReach,
        uDepth: f.depthTex,
        uOcclude: occlude ? 1 : 0,
      });
      this.submit();
      /* anything finer than a rock, hidden wherever a rock is nearer */
      behind?.();
      gl.disable(gl.DEPTH_TEST);
    });
  }

  dispose() {
    const { gl } = this.e;
    for (const m of this.meshes.flat()) {
      if (!m) continue;
      gl.deleteVertexArray(m.vao);
      gl.deleteBuffer(m.vb);
      gl.deleteBuffer(m.ib);
    }
    gl.deleteBuffer(this.instances);
    gl.deleteTexture(this.shadowTex);
    gl.deleteFramebuffer(this.shadowFbo);
  }
}
