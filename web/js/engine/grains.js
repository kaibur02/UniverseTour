/**
 * The ring itself, up close: tens of thousands of separate ice grains hanging at
 * different depths above the far sheet. Each cell of a grid owns its grains for
 * ever, their number follows the measured ring at that radius, so the sheet's
 * bright and dark lanes continue as crowded and empty streams of particles.
 */
import { HEAD, NOISE, VIEW } from './glsl.js';
import { RING_IN, RING_OUT } from '../scenes/gas.js';

const VS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler3D;
float saturate(float x) { return clamp(x, 0.0, 1.0); }
const mat3 OCT = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);
${NOISE}
uniform mat3 uCamRot;
uniform float uTanHalf;
uniform vec2 uRes;
uniform sampler2D uRing;
uniform int uGrid;
uniform float uCell;
uniform vec2 uBase;
uniform vec2 uOffset;
uniform float uCamY;
uniform float uSheetY;
uniform float uThick;
uniform vec2 uSize;
uniform float uChance;
uniform float uSeed;
uniform float uK;
uniform vec3 uP0;
uniform vec3 uCamAt;
uniform vec4 uMoonlet;
out vec2 vCorner;
out vec3 vRel;
out vec3 vPlanet;
flat out vec4 vId;
flat out float vCover;
vec4 hash4(uvec3 v) {
  uvec4 h = uvec4(v, v.x ^ v.z) * uvec4(1597334673u, 3812015801u, 2798796415u, 1979697957u);
  h ^= h.yzwx >> 15u;
  h *= uvec4(2246822519u, 3266489917u, 668265263u, 374761393u);
  h ^= h.zwxy >> 13u;
  h += h.yzwx * 2654435769u;
  h ^= h >> 16u;
  return vec4(h) / 4294967296.0;
}
void main() {
  int cells = uGrid * uGrid;
  int per = gl_InstanceID / cells;
  int at = gl_InstanceID - per * cells;
  vec2 c = vec2(at % uGrid, at / uGrid) - float(uGrid / 2);
  vec2 world = c + uBase;
  uvec3 key = uvec3(ivec3(int(world.x), int(world.y), per + int(uSeed) * 31));
  vec4 a = hash4(key);
  vec4 b = hash4(key + uvec3(7919u, 104729u, 1299709u));
  vec3 p;
  p.xz = (c + a.xy) * uCell + uOffset;
  float height = pow(a.z, 2.3) * uThick;
  p.y = uSheetY + height - uCamY;
  vec3 q = uP0 + (uCamAt + p) * uK;
  q.y = height * uK;
  float r = length(q.xz);
  float x = (r - ${RING_IN.toFixed(3)}) / ${(RING_OUT - RING_IN).toFixed(3)};
  float tau = x > 0.0 && x < 1.0 ? textureLod(uRing, vec2(x, 0.5), 2.0).a : 0.0;
  float lanes = noise(vec3(r * 420.0, 0.3, 1.7)) * 0.75 + noise(vec3(r * 1500.0, 4.3, 2.1)) * 0.6;
  float gap = smoothstep(-0.5, -0.2, noise(vec3(r * 190.0, 9.0, 3.0)));
  float crowd = clamp(0.62 + lanes * 1.25, 0.02, 1.35) * mix(0.2, 1.0, gap) * (1.0 - exp(-tau * 2.6));
  float rm = length(uMoonlet.xz);
  crowd *= mix(0.05, 1.0, smoothstep(0.0027, 0.0036, abs(r - rm)));
  float edge = length(p.xz) / (float(uGrid / 2) * uCell);
  float size = mix(uSize.x, uSize.y, b.x * b.x * b.x * b.x) * (1.0 - smoothstep(0.66, 0.96, edge));
  float dist = length(p);
  float pixel = dist * 2.0 * uTanHalf / uRes.y;
  float px = size / max(pixel, 1e-6);
  vec3 v = transpose(uCamRot) * p;
  float w = -v.z;
  vCover = min(px / 0.8, 1.0);
  vCover *= vCover;
  if (b.y > crowd * uChance || w < 0.05 || vCover < 0.03 || size <= 0.0) {
    gl_Position = vec4(3.0, 3.0, 3.0, 1.0);
    return;
  }
  float drawn = max(size, pixel * 0.8);
  vec2 corner = vec2(float((gl_VertexID & 1) * 2 - 1), float((gl_VertexID & 2) - 1)) * 1.4;
  v.xy += corner * drawn;
  vCorner = corner;
  vRel = p;
  vPlanet = q;
  vId = vec4(b.z, b.w, a.w, drawn / pixel);
  w = -v.z;
  vec2 clip = vec2(v.x * uRes.y / uRes.x, v.y) / uTanHalf;
  float depth = log2(max(w, 0.001) / 0.001) / log2(6000.0 / 0.001) * 2.0 - 1.0;
  gl_Position = vec4(clip, depth * w, w);
}`;

const FS = `${HEAD}${NOISE}${VIEW}
in vec2 vCorner;
in vec3 vRel;
in vec3 vPlanet;
flat in vec4 vId;
flat in float vCover;
uniform sampler2D uRing;
uniform vec3 uSun;
uniform vec3 uSunColor;
uniform float uSunI;
uniform float uOblate;
uniform vec4 uHaze;
void main() {
  /* irregular little lumps, longer one way than the other */
  float turn = vId.x * TAU + uTime * (vId.y - 0.5) * 0.5;
  vec2 u = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * vCorner;
  u.y *= 1.0 + vId.y * 0.7;
  float ang = atan(u.y, u.x);
  float lumpy = 1.0 + 0.34 * noise(vec3(cos(ang) * 1.7, sin(ang) * 1.7, vId.z * 61.0));
  float rad = length(u) / lumpy;
  float soft = clamp(0.9 / vId.w, 0.03, 0.9);
  float alpha = (1.0 - smoothstep(1.0 - soft, 1.0 + soft, rad)) * vCover;
  if (alpha < 0.008) discard;
  vec3 n = normalize(vec3(vCorner / lumpy, sqrt(max(1.0 - rad * rad, 0.04))));
  float big = smoothstep(3.0, 14.0, vId.w);
  n = normalize(n + noise3(vec3(vCorner * 2.6, vId.z * 47.0)) * 0.75 + noise3(vec3(vCorner * 7.0, vId.z * 19.0)) * 0.55 * big);
  n = normalize(uCamRot * n);
  vec3 d = normalize(vRel);
  float x = (length(vPlanet.xz) - ${RING_IN.toFixed(3)}) / ${(RING_OUT - RING_IN).toFixed(3)};
  vec3 stain = textureLod(uRing, vec2(clamp(x, 0.0, 1.0), 0.5), 3.0).rgb;
  float grey = dot(stain, vec3(0.33, 0.5, 0.17));
  /* nearly clean water ice, only faintly carrying the colour of its lane */
  vec3 ice = mix(stain, grey * vec3(1.02, 1.0, 0.99) + 0.15, 0.62);
  vec3 o = vec3(vPlanet.x, vPlanet.y / uOblate, vPlanet.z);
  vec3 s = normalize(vec3(uSun.x, uSun.y / uOblate, uSun.z));
  float along = dot(o, s);
  float shadow = along > 0.0 ? 1.0 : smoothstep(0.994, 1.012, length(o - s * along));
  float lit = max(dot(n, uSun), 0.0);
  float toward = pow(saturate(dot(d, uSun)), 5.0);
  float rim = pow(1.0 - saturate(dot(n, -d)), 2.0);
  float tone = 0.35 + 1.25 * vId.y * vId.y + 0.2;
  vec3 light = uSunColor * uSunI * shadow;
  float pock = 0.82 + 0.4 * noise(vec3(vCorner * 4.5, vId.z * 83.0)) * (0.4 + 0.6 * big);
  vec3 col = ice * tone * pock * (light * (lit * 0.2 + rim * (0.03 + 0.2 * toward) + 0.018) + vec3(0.1, 0.11, 0.135) * (0.6 + 0.4 * n.y));
  /* the bright sheet below lights their undersides */
  col += ice * tone * pock * vec3(0.36, 0.34, 0.32) * pow(saturate(0.5 - 0.5 * n.y), 1.3) * shadow;
  float glint = pow(saturate(dot(n, normalize(uSun - d))), 30.0) * step(0.72, vId.z);
  col += light * glint * 0.5;
  float haze = 1.0 - exp(-length(vRel) * uHaze.w);
  float f = saturate(dot(d, uSun));
  col = mix(col, uHaze.rgb * (0.18 + 2.6 * pow(f, 7.0) + 14.0 * pow(f, 90.0)), haze);
  fragColor = vec4(col * alpha, alpha);
}`;

export class Grains {
  constructor(engine, tiers) {
    this.e = engine;
    this.program = engine.program('grains', FS, VS);
    this.tiers = tiers;
  }

  /**
   * Draw into the current multisampled layer, behind whatever already holds depth.
   * `drift` carries the grains along their orbit; `sheetY` is the far ring's height.
   */
  draw(f, uniforms, { drift = [0, 0], sheetY, thick }) {
    const { gl } = this.e;
    const cam = f.cam;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.bindVertexArray(gl.emptyVAO);
    for (const t of this.tiers) {
      const move = [drift[0] * (t.pace ?? 1), drift[1] * (t.pace ?? 1)];
      const base = [Math.floor((cam.pos[0] - move[0]) / t.cell), Math.floor((cam.pos[2] - move[1]) / t.cell)];
      this.program.use({
        ...f.uniforms,
        ...uniforms,
        uGrid: t.grid,
        uCell: t.cell,
        uBase: base,
        uOffset: [base[0] * t.cell + move[0] - cam.pos[0], base[1] * t.cell + move[1] - cam.pos[2]],
        uCamY: cam.pos[1],
        uCamAt: cam.pos,
        uSheetY: sheetY,
        uThick: thick * (t.rise ?? 1),
        uSize: t.size,
        uChance: t.chance,
        uSeed: t.seed,
      });
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, t.grid * t.grid * t.per);
    }
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }
}
