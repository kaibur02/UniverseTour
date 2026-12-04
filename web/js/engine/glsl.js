/** Shared GLSL chunks. Every fragment shader starts with HEAD. */

export const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler3D;
precision highp samplerCube;
layout(location = 0) out vec4 fragColor;
#define PI 3.14159265359
#define TAU 6.28318530718
float saturate(float x) { return clamp(x, 0.0, 1.0); }
float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float hash13(vec3 q) { q = fract(q * 0.1031); q += dot(q, q.zyx + 31.32); return fract((q.x + q.y) * q.z); }
vec3 hash33(vec3 q) { q = fract(q * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yxx) * q.zyx); }
const mat3 OCT = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);
vec2 sphereHit(vec3 o, vec3 d, float r) {
  float b = dot(o, d);
  vec3 q = o - b * d;
  float h = r * r - dot(q, q);
  if (h < 0.0) return vec2(-1.0);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}
float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * c, 1.5) / (4.0 * PI); }
vec3 blackbody(float t) {
  t = clamp(t, 1000.0, 40000.0) / 100.0;
  vec3 c;
  c.r = t <= 66.0 ? 1.0 : saturate(1.292936 * pow(t - 60.0, -0.1332047592));
  c.g = t <= 66.0 ? saturate(0.3900815787 * log(t) - 0.6318414437) : saturate(1.129890 * pow(t - 60.0, -0.0755148492));
  c.b = t >= 66.0 ? 1.0 : t <= 19.0 ? 0.0 : saturate(0.5432067891 * log(t - 10.0) - 1.19625408914);
  return pow(c, vec3(2.2));
}
`;

/** Tileable noise from the shared 3D texture: period 16 lattice cells. */
export const NOISE = `
uniform sampler3D uNoise;
float noise(vec3 p) { return textureLod(uNoise, p * 0.0625, 0.0).r * 2.0 - 1.0; }
vec3 noise3(vec3 p) { return textureLod(uNoise, p * 0.0625, 0.0).rgb * 2.0 - 1.0; }
float worley(vec3 p) { return textureLod(uNoise, p * 0.0625, 0.0).a; }
float fbm(vec3 p, int octaves) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < octaves; i++) { s += a * noise(p); p = OCT * p * 2.03; a *= 0.5; }
  return s;
}
float ridged(vec3 p, int octaves) {
  float a = 0.5, s = 0.0, w = 1.0;
  for (int i = 0; i < octaves; i++) {
    float n = 1.0 - abs(noise(p)); n *= n;
    s += a * n * w; w = saturate(n * 1.6); p = OCT * p * 2.07; a *= 0.52;
  }
  return s;
}
/* fbm whose finest octaves fade out below the pixel footprint (in noise units) */
float fbmLod(vec3 p, float footprint, int octaves, float gain) {
  float a = 0.5, s = 0.0, f = 1.0;
  for (int i = 0; i < octaves; i++) {
    float keep = 1.0 - smoothstep(0.35, 0.9, footprint * f);
    if (keep <= 0.0) break;
    s += a * keep * noise(p); p = OCT * p * 2.13; f *= 2.13; a *= gain;
  }
  return s;
}
`;

/** Analytic gradient noise, used where bakes need clean high precision. */
export const GNOISE = `
vec3 gdir(vec3 c) { return normalize(hash33(c + 41.7) * 2.0 - 1.0 + 1e-4); }
float gnoise(vec3 p) {
  vec3 i = floor(p), f = p - i;
  vec3 w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float n000 = dot(gdir(i), f), n100 = dot(gdir(i + vec3(1,0,0)), f - vec3(1,0,0));
  float n010 = dot(gdir(i + vec3(0,1,0)), f - vec3(0,1,0)), n110 = dot(gdir(i + vec3(1,1,0)), f - vec3(1,1,0));
  float n001 = dot(gdir(i + vec3(0,0,1)), f - vec3(0,0,1)), n101 = dot(gdir(i + vec3(1,0,1)), f - vec3(1,0,1));
  float n011 = dot(gdir(i + vec3(0,1,1)), f - vec3(0,1,1)), n111 = dot(gdir(i + vec3(1,1,1)), f - vec3(1,1,1));
  return 1.5 * mix(mix(mix(n000, n100, w.x), mix(n010, n110, w.x), w.y), mix(mix(n001, n101, w.x), mix(n011, n111, w.x), w.y), w.z);
}
float gfbm(vec3 p, int octaves) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < octaves; i++) { s += a * gnoise(p); p = OCT * p * 2.02; a *= 0.5; }
  return s;
}
`;

/** Cube face direction for bakes into cubemaps. */
export const CUBE_DIR = `
uniform int uFace;
uniform float uSize;
vec3 faceDir() {
  vec2 c = gl_FragCoord.xy / uSize * 2.0 - 1.0;
  vec3 d = uFace == 0 ? vec3(1.0, -c.y, -c.x) : uFace == 1 ? vec3(-1.0, -c.y, c.x)
    : uFace == 2 ? vec3(c.x, 1.0, c.y) : uFace == 3 ? vec3(c.x, -1.0, -c.y)
    : uFace == 4 ? vec3(c.x, -c.y, 1.0) : vec3(-c.x, -c.y, -1.0);
  return normalize(d);
}
`;

/** Camera uniforms for live passes. fragColor.a carries view distance. */
export const VIEW = `
uniform vec2 uRes;
uniform vec2 uJitter;
uniform vec3 uCamPos;
uniform mat3 uCamRot;
uniform float uTanHalf;
uniform float uPix;
uniform float uTime;
uniform float uQuality;
#define FAR 60000.0
vec3 viewRay() {
  vec2 p = (2.0 * (gl_FragCoord.xy + uJitter) - uRes) / uRes.y;
  return normalize(uCamRot * vec3(p * uTanHalf, -1.0));
}
/* per-pixel, per-frame dither for ray starts; TAA integrates it */
uniform float uFrame;
float jitterNoise() {
  vec2 p = gl_FragCoord.xy + 5.588238 * mod(uFrame, 64.0);
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}
`;

/** Resolution independent point stars over a baked galactic background. */
export const SKY = `
uniform samplerCube uSky;
uniform float uSkyGain;
uniform float uStarGain;
vec3 starTint(float h) {
  if (h < 0.18) return vec3(0.62, 0.74, 1.0);
  if (h < 0.55) return vec3(0.92, 0.95, 1.0);
  if (h < 0.80) return vec3(1.0, 0.91, 0.76);
  return vec3(1.0, 0.72, 0.48);
}
vec3 starLayer(vec3 d, float cells, float chance, float flux, float seed) {
  vec3 a = abs(d);
  vec2 uv; float face;
  if (a.x >= a.y && a.x >= a.z) { uv = d.yz / a.x; face = d.x > 0.0 ? 0.0 : 1.0; }
  else if (a.y >= a.z) { uv = d.xz / a.y; face = d.y > 0.0 ? 2.0 : 3.0; }
  else { uv = d.xy / a.z; face = d.z > 0.0 ? 4.0 : 5.0; }
  vec2 g = uv * cells;
  vec2 id = floor(g);
  vec2 side = step(0.5, g - id) * 2.0 - 1.0;
  float sigma = max(uPix * 0.62, 1e-6);
  float stretch = 1.0 / sqrt(1.0 + dot(uv, uv));
  vec3 sum = vec3(0.0);
  for (int j = 0; j < 4; j++) {
    vec2 c = id + side * vec2(float(j & 1), float(j >> 1));
    vec3 h = hash33(vec3(c, face * 17.0 + seed));
    if (h.z > chance) continue;
    vec3 k = hash33(vec3(c.yx + 11.0, face * 31.0 + seed));
    float r = length((g - c - 0.15 - 0.7 * h.xy) / cells) * stretch;
    float x = r / sigma;
    if (x > 3.5) continue;
    float bright = flux * min(pow(max(k.x, 0.0015), -0.72), 90.0) * 0.12;
    sum += starTint(k.y) * bright * exp(-0.5 * x * x);
  }
  return sum;
}
vec3 stars(vec3 d, float density) {
  vec3 s = starLayer(d, 38.0, 0.34, 0.34, 1.0);
  s += starLayer(d, 120.0, 0.20 * density + 0.04, 0.10, 2.0);
  s += starLayer(d, 340.0, 0.34 * density, 0.035, 3.0);
  return s;
}
vec3 skyColor(vec3 d) {
  vec4 g = texture(uSky, d);
  return g.rgb * uSkyGain + stars(d, g.a) * uStarGain * min(g.a * 0.5 + 0.55, 1.25);
}
`;
