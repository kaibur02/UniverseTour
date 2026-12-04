/** Gas giant weather: banded palettes, a baked flow field and ring profiles. */
import { HEAD, NOISE, CUBE_DIR } from '../engine/glsl.js';
import { bakeCube } from '../engine/bake.js';
import { texture } from '../engine/gl.js';
import { rng, noise1, normalize, mix, smooth } from '../engine/math.js';

const hex = (h) => [0, 2, 4].map((i) => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2));

export const PALETTES = {
  terra: { bands: ['888888'], pole: '888888', storm: 'ffffff', turb: 0.75, freq: 9, soft: 1, storms: 7, contrast: 1, eddy: 0 },
  saturn: {
    bands: ['c7ad82', 'dcc9a0', 'ab9069', 'e4d7b8', '94806a', 'c2a67c', 'd3bd93'],
    pole: '5f6678', storm: 'efe6cf', turb: 0.15, freq: 17, soft: 1.0, storms: 0, contrast: 0.12, eddy: 0,
  },
  jupiter: {
    bands: ['c9bba5', '8f6247', 'd8cfc0', '6b4a3b', 'ad8f74', '7d6c63', 'cbbda6', '9c7558', 'b7ada0'],
    pole: '404858', storm: 'a5553a', turb: 0.62, freq: 21, soft: 0.35, storms: 7, contrast: 0.8, eddy: 0.7,
  },
  tempest: {
    bands: ['7d93a8', '2c405e', 'bfc7ce', '18273f', '637790', 'cfc7b4', '3d5575', '94806c', '566a86'],
    pole: '16233a', storm: 'dfe5ea', turb: 0.8, freq: 17, soft: 0.45, storms: 8, contrast: 0.9, eddy: 0.9,
  },
  dusk: {
    bands: ['b4866f', '563836', 'dab99a', '34262c', '976753', 'c9a284', '73514a'],
    pole: '262232', storm: 'f0d4b0', turb: 0.6, freq: 19, soft: 0.5, storms: 5, contrast: 0.7, eddy: 0.6,
  },
  glacier: {
    bands: ['78a9b3', '97c4c6', '5a909e', 'bdd8d4', '6d9fae', '89b7bd'],
    pole: '3c6478', storm: 'e8f4f2', turb: 0.45, freq: 13, soft: 0.9, storms: 3, contrast: 0.45, eddy: 0.3,
  },
};

/** Saturn's own bands, as measured from Cassini's portrait, with grain finer than it resolves. */
function measuredBands(gl, scan, seed) {
  const n = scan.width;
  const data = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const lat = (i / (n - 1)) * 2 - 1;
    const fine = 1 + (noise1(lat * 70, seed) - 0.5) * 0.09 + (noise1(lat * 190, seed + 3) - 0.5) * 0.06 + (noise1(lat * 520, seed + 7) - 0.5) * 0.03;
    for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.pow(scan.data[i * 4 + c] / 255, 2.2) * fine;
    data[i * 4 + 3] = 1;
  }
  return texture(gl, '2d', { w: n, h: 1, mips: true, data });
}

/** Latitude colour profile, designed from the palette rather than pure noise. */
export function bandTexture(gl, name, seed, scan = null) {
  if (scan && name === 'saturn') return measuredBands(gl, scan, seed);
  const pal = PALETTES[name];
  const r = rng(seed + 11);
  const n = 2048;
  const colors = pal.bands.map(hex);
  const pole = hex(pal.pole);
  const edges = [];
  let y = -1;
  let last = -1;
  while (y < 1) {
    const w = 0.018 + Math.pow(r(), 2) * 0.17;
    let c = Math.floor(r() * colors.length);
    if (c === last) c = (c + 1) % colors.length;
    last = c;
    edges.push({ y, c: colors[c], soft: 0.007 + Math.pow(r(), 2) * 0.036 * (0.4 + pal.soft) });
    y += w;
  }
  const data = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const lat = (i / (n - 1)) * 2 - 1;
    let col = edges[0].c;
    for (let k = 1; k < edges.length; k++) {
      const t = smooth(edges[k].y - edges[k].soft, edges[k].y + edges[k].soft, lat);
      if (t > 0) col = col.map((v, j) => mix(v, edges[k].c[j], t));
    }
    const fine = 1 + (noise1(lat * 90, seed) - 0.5) * 0.12 + (noise1(lat * 260, seed + 3) - 0.5) * 0.035;
    const polar = smooth(0.62, 0.9, Math.abs(lat));
    col = col.map((v, j) => mix(v * fine, pole[j] * (0.85 + 0.3 * noise1(lat * 40, seed + 5)), polar));
    data.set([col[0], col[1], col[2], 1], i * 4);
  }
  return texture(gl, '2d', { w: n, h: 1, mips: true, data });
}

const FLOW_FS = `${HEAD}${NOISE}${CUBE_DIR}
uniform vec4 uStorms[10];
uniform float uSpin[10];
uniform float uTurb;
uniform float uSeed;
uniform float uFreq;
float psi(vec3 p) {
  return noise(p * 3.3 + uSeed) * 0.9 + noise(p * 8.1 + uSeed * 2.3) * 0.42 + noise(p * 19.0 - uSeed) * 0.17;
}
vec3 curlv(vec3 p) {
  const float e = 0.012;
  float c = psi(p);
  vec3 g = vec3(psi(p + vec3(e, 0, 0)) - c, psi(p + vec3(0, e, 0)) - c, psi(p + vec3(0, 0, e)) - c) / e;
  return cross(p, g);
}
vec3 spin(vec3 p, vec3 k, float a) { return p * cos(a) + cross(k, p) * sin(a) + k * dot(k, p) * (1.0 - cos(a)); }
float jet(float y) { return sin(y * uFreq + uSeed) * 0.65 + sin(y * uFreq * 2.31 + 1.7) * 0.35; }
void main() {
  vec3 p = faceDir();
  vec3 q = p;
  float mask = 0.0;
  const int N = 26;
  for (int s = 0; s < 10; s++) {
    vec3 d = p - uStorms[s].xyz; d.y *= 1.7;
    float k = length(d) / max(uStorms[s].w, 1e-3);
    mask = max(mask, (1.0 - smoothstep(0.35, 0.95, k)) * step(1e-3, uStorms[s].w) * (s < 2 ? 1.0 : 0.55));
  }
  for (int i = 0; i < N; i++) {
    float shear = 0.1 + 1.9 * smoothstep(0.62, 0.99, abs(cos(q.y * uFreq + uSeed)));
    float patchy = 0.25 + 1.5 * saturate(0.5 + 1.4 * noise(vec3(q.y * 9.0, uSeed, q.x * 1.8)));
    q = normalize(q - curlv(q) * vec3(1.0, 0.55, 1.0) * 0.0018 * uTurb * shear * patchy);
    float a = -jet(q.y) * 0.0075;
    q.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * q.xz;
    for (int s = 0; s < 10; s++) {
      float r = uStorms[s].w;
      if (r < 1e-3) continue;
      vec3 d = q - uStorms[s].xyz; d.y *= 1.7;
      float k = length(d) / r;
      if (k > 2.4) continue;
      q = spin(q, uStorms[s].xyz, uSpin[s] / float(N) * exp(-k * k * 1.1) * smoothstep(0.0, 0.3, k));
    }
  }
  fragColor = vec4(q - p, mask);
}`;

export function* bakeFlow(engine, name, seed, size) {
  const pal = PALETTES[name];
  const r = rng(seed + 29);
  const storms = new Float32Array(40);
  const spins = new Float32Array(10);
  for (let i = 0; i < pal.storms; i++) {
    const lat = (r() - 0.5) * 1.15;
    const lon = r() * Math.PI * 2;
    const c = Math.cos(lat);
    const p = normalize([c * Math.sin(lon), Math.sin(lat), c * Math.cos(lon)]);
    // the first storm is the great one, placed where the cameras look
    const big = i === 0 ? normalize([0.25, -0.34, 0.9]) : i === 1 ? normalize([-0.55, 0.22, 0.8]) : p;
    const radius = i === 0 ? 0.2 : i === 1 ? 0.1 : 0.03 + r() * 0.075;
    storms.set([...big, radius], i * 4);
    spins[i] = (r() < 0.5 ? -1 : 1) * (i === 0 ? 7.5 : 3 + r() * 5);
  }
  const program = engine.program('gasflow', FLOW_FS);
  return yield* bakeCube(
    engine,
    program,
    size,
    { uNoise: engine.noise, uStorms: storms, uSpin: spins, uTurb: pal.turb, uSeed: (seed % 97) + 1.37, uFreq: pal.freq },
    { tile: 384 },
  );
}

/** Needs NOISE. gasAlbedo(unit direction, surface footprint in radii). */
export const GAS_GLSL = `
uniform samplerCube uFlow;
uniform sampler2D uBands;
uniform vec3 uStormTint;
uniform float uFlowSize;
uniform float uEddy;
uniform float uContrast2;
uniform float uCalm;
uniform vec4 uCyclone;
/* small vortices placed in a lattice: marbling far below the baked flow's resolution */
vec3 eddies(vec3 q, float freq, float strength, float foot) {
  float keep = 1.0 - smoothstep(0.1, 0.3, foot * freq);
  if (keep <= 0.0) return q;
  vec3 p = q * freq, id = floor(p), f = p - id - 0.5;
  vec3 h = hash33(id);
  vec3 c = (h - 0.5) * 0.28;
  vec3 axis = normalize(id + 0.5 + c);
  vec3 r = f - c;
  r -= axis * dot(r, axis);
  float k = length(f - c) / 0.36;
  if (k >= 1.0) return q;
  float a = (h.y < 0.5 ? -1.0 : 1.0) * strength * (0.4 + h.x) * (1.0 - k) * (1.0 - k) * keep;
  vec3 turned = r * cos(a) + cross(axis, r) * sin(a);
  return q + (turned - r) / freq;
}
/* one great analytic cyclone: wound in the shader, so it stays crisp at any distance */
vec3 cycloneWarp(vec3 n, out float eyeK, out float arms, out float eyeWall) {
  eyeK = 9.0; arms = 0.0; eyeWall = 0.0;
  if (uCyclone.w <= 0.0) return n;
  vec3 rel = n - uCyclone.xyz;
  rel -= uCyclone.xyz * dot(rel, uCyclone.xyz);
  rel.y *= 1.35;
  eyeK = length(rel) / uCyclone.w;
  if (eyeK >= 2.6) return n;
  float wob = noise(n * 38.0) * 0.55 + noise(n * 90.0) * 0.28;
  float turn = (10.5 * exp(-eyeK * 1.5) + wob * 1.3) * smoothstep(2.6, 1.0, eyeK);
  vec3 x = normalize(cross(uCyclone.xyz, vec3(0.0, 1.0, 0.0))), y = cross(x, uCyclone.xyz);
  float th = atan(dot(rel, y), dot(rel, x));
  float spiral = th * 3.0 + log(eyeK + 0.06) * 8.5 + wob * 3.2;
  arms = sin(spiral) * smoothstep(2.1, 0.8, eyeK) * smoothstep(0.08, 0.35, eyeK);
  eyeWall = exp(-pow((eyeK - 0.2) * 9.0, 2.0));
  vec3 k = uCyclone.xyz;
  return n * cos(turn) + cross(k, n) * sin(turn) + k * dot(k, n) * (1.0 - cos(turn));
}
vec3 gasAlbedo(vec3 n, float foot, out float relief) {
  float lod = max(log2(foot * uFlowSize / 1.571), 0.0);
  float eyeK, arms, eyeWall;
  n = cycloneWarp(n, eyeK, arms, eyeWall);
  vec4 f = textureLod(uFlow, n, lod);
  vec3 q = normalize(n + f.xyz);
  if (uEddy > 0.0) {
    q += noise3(q * 21.0) * 0.006 * uEddy;
    q = eddies(q, 17.0, 5.0 * uEddy, foot);
    q = eddies(q + 0.37 / 41.0, 41.0, 4.2 * uEddy, foot);
    q = eddies(q, 113.0, 3.6 * uEddy, foot);
    q = eddies(q + 0.61 / 290.0, 290.0, 3.2 * uEddy, foot);
    q += noise3(q * 140.0) * 0.0011 * uEddy * (1.0 - smoothstep(0.1, 0.3, foot * 140.0));
    q = normalize(q);
  }
  /* fine scales follow the flow only loosely, or they smear into wood grain */
  vec3 loose = normalize(n + f.xyz * 0.34);
  vec3 still_ = normalize(n + f.xyz * 0.1);
  float a = fbmLod(q * vec3(8.0, 25.0, 8.0), foot * 25.0, 5, 0.58);
  float b = fbmLod(mix(q, loose, 0.55) * vec3(34.0, 74.0, 34.0) + a * 2.2, foot * 74.0, 5, 0.6);
  float c = fbmLod(loose * 330.0 + vec3(b * 3.0, a * 5.0, b), foot * 330.0, 4, 0.6);
  /* convective billows: warped rounded cells, isotropic so they cut across the streaks */
  float puff = 0.0;
  float k1 = 1.0 - smoothstep(0.2, 0.6, foot * 130.0), k2 = 1.0 - smoothstep(0.2, 0.6, foot * 430.0), k3 = 1.0 - smoothstep(0.2, 0.6, foot * 1400.0);
  if (uEddy > 0.0 && k1 > 0.0) {
    vec3 w = noise3(q * 70.0 + b * 3.0);
    vec3 s = still_ + w * 0.0085 + (q - n) * 0.06;
    float t1 = 0.52 - worley(s * 130.0);
    puff += k1 * t1 * 0.8;
    if (k2 > 0.0) { s += noise3(q * 260.0) * 0.0021; puff += k2 * (0.52 - worley(s * 430.0 + t1)) * 0.32; }
    if (k3 > 0.0) puff += k3 * (0.52 - worley(s * 1400.0 + noise3(s * 900.0) * 0.8)) * 0.14;
    puff *= uEddy * (0.25 + 0.95 * smoothstep(-0.2, 0.25, b + a * 0.6));
  }
  float lat = q.y + ((0.026 * a + 0.0085 * b) * (1.0 + uEddy * 1.3) + 0.0016 * c) * (1.0 - uCalm) + 0.0022 * puff;
  vec3 col = textureLod(uBands, vec2(lat * 0.5 + 0.5, 0.5), max(log2(foot * 1024.0), 0.0)).rgb;
  float e = fbmLod(still_ * 2300.0 + c * 4.0, foot * 2300.0, 3, 0.6) + puff * 0.9;
  col *= max(1.0 + (0.30 * a + 0.34 * b + 0.18 * c + 0.1 * e) * uContrast2, 0.15);
  /* a second, offset reading of the bands gives every boundary in-between hues */
  vec3 veil = textureLod(uBands, vec2((lat + 0.021 * b + 0.011 * c) * 0.5 + 0.5, 0.5), max(log2(foot * 1024.0), 1.0)).rgb;
  col = mix(col, veil * max(1.0 + (0.34 * b + 0.3 * c) * uContrast2, 0.2), 0.36 * uEddy);
  /* bright convective towers popping up in the turbulent lanes */
  float tk = 1.0 - smoothstep(0.2, 0.6, foot * 520.0);
  if (uEddy > 0.0 && tk > 0.0) {
    float tower = smoothstep(0.34, 0.06, worley(still_ * 520.0 + noise3(still_ * 300.0))) * smoothstep(0.02, 0.24, b + a * 0.45);
    col = mix(col, vec3(0.74, 0.75, 0.76), tower * tk * uEddy * 0.6);
    puff += tower * tk * 0.55;
    e += tower * tk * 0.4;
  }
  float bright = smoothstep(0.12, 0.42, b + c * 0.6);
  col = mix(col, uStormTint, bright * 0.22);
  col = mix(col, vec3(0.72, 0.69, 0.63), smoothstep(0.12, 0.45, puff) * 0.45);
  float eye = saturate(f.w);
  float spiralLit = saturate(arms * 0.75 + b * 1.3 + c * 0.7);
  col = mix(col, uStormTint * (0.92 + 0.35 * c), spiralLit * smoothstep(2.0, 0.55, eyeK) * 0.86);
  col = mix(col, vec3(0.016, 0.034, 0.075) * (1.0 + 2.0 * saturate(c + b)), saturate(-arms * 1.15 - b * 0.7) * smoothstep(1.95, 0.45, eyeK) * 0.88);
  col = mix(col, vec3(0.34, 0.17, 0.08), exp(-pow((eyeK - 0.52) * 4.5, 2.0)) * saturate(0.4 + c * 2.0) * 0.55);
  col = mix(col, uStormTint * 1.12, eyeWall * saturate(0.75 + c * 2.0));
  col *= 1.0 - 0.62 * exp(-eyeK * eyeK * 55.0);
  col = mix(col, uStormTint * (0.8 + 0.7 * b + 0.5 * a), eye * 0.82);
  relief = b * 0.38 + c * 0.14 + e * 0.05 + puff * 0.5 + bright * 0.3 + arms * 0.2 + eyeWall * 0.5;
  return max(col, 0.0);
}
`;

export const RING_IN = 1.18;
export const RING_OUT = 2.46;

/* the measured cut: Cassini's natural colour scan, 4096 samples across these radii in kilometres */
const SCAN_IN = 74950;
const SCAN_KM = 15.39;
/* [outer radius km, optical depth, typical brightness of the zone in the scan] */
const ZONES = [[91975, 0.1, 0.045], [117500, 1.7, 0.56], [122050, 0.1, 0.045], [136800, 0.8, 0.26], [150000, 0.02, 0.2]];
const toLinear = (v) => Math.pow(v / 255, 2.2);

/** Radial ring structure from Saturn's own rings: rgb albedo, a = optical depth. */
function measuredProfile(seed, tint, scan) {
  const n = 4096;
  const data = new Float32Array(n * 4);
  const tau = new Float32Array(n);
  const wash = tint === 'ice' ? [0.86, 0.98, 1.16] : tint === 'rust' ? [1.04, 0.82, 0.7] : [1.04, 0.96, 0.82];
  for (let i = 0; i < n; i++) {
    const r = RING_IN + ((i + 0.5) / n) * (RING_OUT - RING_IN);
    const x = (r * 60268 - SCAN_IN) / SCAN_KM;
    if (x < 0 || x > 4090) continue;
    const j = Math.floor(x);
    const f = x - j;
    const rgb = [0, 1, 2].map((c) => toLinear(scan.data[j * 4 + c] * (1 - f) + scan.data[(j + 1) * 4 + c] * f));
    const lum = 0.3 * rgb[0] + 0.55 * rgb[1] + 0.15 * rgb[2];
    const zone = ZONES.find((z) => r * 60268 < z[0]) ?? ZONES[ZONES.length - 1];
    /* grain finer than the scan resolves */
    const fine = Math.max(0, 1 + (noise1(r * 610, seed + 2) - 0.5) * 0.55 + (noise1(r * 1500, seed + 3) - 0.5) * 0.45);
    let t = zone[1] * Math.min(Math.pow(lum / zone[2], 1.7), 2.2) * fine;
    if (lum < 0.004) t = 0;
    const ringlets = 1 + (noise1(r * 95, seed + 8) - 0.5) * 0.3 + (noise1(r * 260, seed + 9) - 0.5) * 0.2;
    const albedo = Math.min(0.09 + 1.0 * lum, 0.7) * ringlets;
    tau[i] = t;
    data.set([...rgb.map((v, c) => (v / Math.max(lum, 1e-4)) * albedo * wash[c]), t], i * 4);
  }
  return { data, tau, n };
}

/** Radial ring structure: rgb albedo, a = optical depth. */
export function ringProfile(seed, tint = 'saturn', scan = null) {
  if (scan) return measuredProfile(seed, tint, scan);
  const n = 4096;
  const data = new Float32Array(n * 4);
  const tau = new Float32Array(n);
  const cream = tint === 'ice' ? hex('d6dbe0') : tint === 'rust' ? hex('c9a88e') : hex('dccbac');
  const dim = tint === 'ice' ? hex('8c9199') : tint === 'rust' ? hex('7b5a4c') : hex('8d7a66');
  const grey = tint === 'ice' ? hex('b9c4cf') : tint === 'rust' ? hex('a9928a') : hex('bcb3a6');
  const band = (r, a, b, soft = 0.006) => smooth(a - soft, a + soft, r) * (1 - smooth(b - soft, b + soft, r));
  for (let i = 0; i < n; i++) {
    const r = RING_IN + ((i + 0.5) / n) * (RING_OUT - RING_IN);
    const f1 = noise1(r * 55, seed);
    const f2 = noise1(r * 190, seed + 1);
    const f3 = noise1(r * 610, seed + 2);
    const f4 = noise1(r * 1500, seed + 3);
    const fine = Math.max(0, 1 + (f1 - 0.5) * 1.1 + (f2 - 0.5) * 0.9 + (f3 - 0.5) * 0.75 + (f4 - 0.5) * 0.5);
    let t = 0;
    let col = [0, 0, 0];
    let w = 0;
    const put = (amount, depth, color) => {
      if (amount <= 0) return;
      t += amount * depth;
      col = col.map((v, j) => v + color[j] * amount);
      w += amount;
    };
    put(band(r, 1.19, 1.26, 0.012), 0.012 * fine, dim);
    put(band(r, 1.27, 1.525), (0.06 + 0.12 * smooth(1.27, 1.52, r) + 0.2 * Math.pow(noise1(r * 120, seed + 7), 6)) * fine, dim);
    put(band(r, 1.525, 1.945), (0.7 + 1.5 * smooth(1.55, 1.8, r) * (0.55 + 0.45 * noise1(r * 24, seed + 4))) * Math.pow(fine, 1.2), cream.map((v) => v * (0.82 + 0.34 * noise1(r * 37, seed + 9))));
    put(band(r, 1.952, 2.022, 0.003), 0.05 * fine + 0.25 * band(r, 1.985, 1.992, 0.001), dim);
    put(band(r, 2.027, 2.205), (0.42 + 0.3 * noise1(r * 30, seed + 5)) * fine, grey);
    put(band(r, 2.216, 2.27, 0.002), 0.38 * fine, grey);
    put(band(r, 2.326, 2.331, 0.0012), 0.35, cream);
    put(band(r, 2.36, 2.44, 0.03), 0.004, grey);
    if (w > 0) col = col.map((v) => v / w);
    tau[i] = t;
    data.set([col[0], col[1], col[2], t], i * 4);
  }
  return { data, tau, n };
}

export const ringTexture = (gl, profile) => texture(gl, '2d', { w: profile.n, h: 1, mips: true, data: profile.data });

export const ringTauAt = (profile, r) => {
  const x = (r - RING_IN) / (RING_OUT - RING_IN);
  if (x < 0 || x >= 1) return 0;
  return profile.tau[Math.floor(x * profile.n)];
};

export const stormTint = (name) => hex(PALETTES[name].storm);

/** Uniforms GAS_GLSL needs that depend only on the palette. */
export const gasLook = (name) => ({
  uStormTint: stormTint(name),
  uEddy: PALETTES[name].eddy,
  uContrast2: PALETTES[name].contrast,
  /* a hazy planet's bands barely wander */
  uCalm: name === 'saturn' ? 0.8 : 0,
});
