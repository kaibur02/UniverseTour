export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const length = (a) => Math.hypot(a[0], a[1], a[2]);
export const normalize = (a) => scale(a, 1 / (length(a) || 1));
export const mix = (a, b, t) => a + (b - a) * t;
export const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const logMix = (a, b, t) => Math.exp(mix(Math.log(a), Math.log(b), t));

/** Eased progress that never quite stops: mostly sine ease, partly linear. */
export const glide = (u, linear = 0.35) =>
  mix(0.5 - 0.5 * Math.cos(Math.PI * clamp(u)), clamp(u), linear);

/** Direction from azimuth (around +y, 0 = +z) and elevation, both in degrees. */
export const dirFrom = (az, el) => {
  const a = (az * Math.PI) / 180;
  const e = (el * Math.PI) / 180;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
};

export function rotateAxis(v, axis, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const k = normalize(axis);
  return add(add(scale(v, c), scale(cross(k, v), s)), scale(k, dot(k, v) * (1 - c)));
}

/** Column-major camera basis: right, up, back. */
export function cameraBasis(pos, look, up = [0, 1, 0], roll = 0, yaw = 0, pitch = 0) {
  let f = normalize(sub(look, pos));
  let r = normalize(cross(f, up));
  let u = cross(r, f);
  if (yaw) {
    f = rotateAxis(f, u, -yaw);
    r = rotateAxis(r, u, -yaw);
  }
  if (pitch) {
    f = rotateAxis(f, r, pitch);
    u = rotateAxis(u, r, pitch);
  }
  if (roll) {
    r = rotateAxis(r, f, roll);
    u = rotateAxis(u, f, roll);
  }
  return [r[0], r[1], r[2], u[0], u[1], u[2], -f[0], -f[1], -f[2]];
}

export const forwardOf = (m) => [-m[6], -m[7], -m[8]];

export function rng(seed) {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth 1D value noise for CPU-side profiles. */
export function noise1(x, seed = 0) {
  const h = (n) => {
    const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453123;
    return s - Math.floor(s);
  };
  const i = Math.floor(x);
  const f = x - i;
  return mix(h(i), h(i + 1), f * f * (3 - 2 * f));
}

export function halton(i, base) {
  let f = 1;
  let r = 0;
  while (i > 0) {
    f /= base;
    r += f * (i % base);
    i = Math.floor(i / base);
  }
  return r;
}
