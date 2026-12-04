/** Shared by every shot that sees a ringed giant. Needs NOISE, VIEW, SKY, GAS_GLSL. */
import { RING_IN, RING_OUT } from './gas.js';
import { normalize, sub, scale, dot, length, add, smooth, clamp } from '../engine/math.js';
import { ringTauAt } from './gas.js';

export const OBLATE = 0.91;

export const RINGWORLD_GLSL = `
uniform vec3 uSun;
uniform vec3 uSunColor;
uniform float uSunSize;
uniform float uSunVis;
uniform sampler2D uRing;
uniform float uOblate;
uniform vec3 uExt;
uniform vec3 uHaze;
uniform float uSunI;
/* extra ringshine for shots that spend their time on the night side */
uniform float uNight;
/* lift for ring ice standing in the planet's shadow, and extra softness at its edge */
uniform float uShadeLift;
uniform float uPenumbra;
const float RIN = ${RING_IN.toFixed(3)};
const float ROUT = ${RING_OUT.toFixed(3)};

vec4 ringAt(float r, float foot) {
  float x = (r - RIN) / (ROUT - RIN);
  if (x <= 0.0 || x >= 1.0) return vec4(0.0);
  return textureLod(uRing, vec2(x, 0.5), max(log2(foot / (ROUT - RIN) * 4096.0), 0.0));
}
float planetShadow(vec3 p) {
  vec3 o = vec3(p.x, p.y / uOblate, p.z);
  vec3 s = normalize(vec3(uSun.x, uSun.y / uOblate, uSun.z));
  float b = dot(o, s);
  if (b > 0.0) return 1.0;
  float d = length(o - s * b);
  float soft = 0.0022 - b * (0.0035 + uPenumbra);
  return smoothstep(1.0 - soft, 1.0 + soft * 2.2, d);
}
float ringShadow(vec3 p, out float lit) {
  lit = 1.0;
  if (p.y * uSun.y >= 0.0) return 1.0;
  float t = -p.y / uSun.y;
  vec3 q = p + uSun * t;
  vec4 k = ringAt(length(q.xz), 0.004 + t * uSunSize);
  lit = exp(-k.a / max(abs(uSun.y), 0.09));
  return lit;
}
vec4 shadeRing(vec3 q, vec3 d, float t) {
  float r = length(q.xz);
  vec2 rd = q.xz / max(r, 1e-4);
  vec2 vd = normalize(d.xz + 1e-6);
  float along = abs(dot(rd, vd));
  float foot = uPix * t * mix(1.0, 1.0 / max(abs(d.y), 0.05), along * along) * 0.46;
  vec4 k = ringAt(r, foot);
  if (k.a <= 0.0) return vec4(0.0);
  float ang = atan(q.z, q.x);
  float keep = saturate(1.0 - foot * 260.0);
  float clump = noise(vec3(r * 240.0, ang * 4.0 + uTime * 0.01, 3.0)) * keep
    + noise(vec3(r * 65.0, ang * 11.0 - uTime * 0.006, 9.0)) * saturate(1.0 - foot * 70.0);
  k.a *= max(1.0 + 0.28 * clump, 0.0);
  float muV = max(abs(d.y), 0.02);
  float muS = max(abs(uSun.y), 0.035);
  float alpha = 1.0 - exp(-k.a * 1.8 / muV);
  float c = dot(d, uSun);
  float R;
  if (uSun.y * d.y < 0.0) R = muS / (muS + muV) * (1.0 - exp(-k.a * (1.0 / muV + 1.0 / muS)));
  else if (abs(muS - muV) < 0.002) R = k.a / muV * exp(-k.a / muV);
  else R = max(muS / (muS - muV) * (exp(-k.a / muS) - exp(-k.a / muV)), 0.0);
  /* seen from the unlit side even the dense ring glows dimly: light that has bounced many times */
  if (uSun.y * d.y >= 0.0) R += 0.045 * (1.0 - exp(-k.a * 2.5)) * exp(-k.a * 0.55);
  float dusty = exp(-k.a * 1.2);
  float back = hg(c, -0.28) * 4.0 * PI;
  float fwd = hg(c, 0.72) * 4.0 * PI;
  float phase = back * 0.75 + 0.35 + fwd * (0.035 + 0.33 * dusty);
  float shadow = planetShadow(q);
  vec3 col = k.rgb * R * phase * shadow * uSunI * 0.23 * uSunColor;
  col += k.rgb * alpha * uSunI * uSunColor * muS * 0.012 * shadow;
  /* inside the planet's shadow the ice still catches the glow of the rest of the system */
  col += k.rgb * vec3(0.84, 0.82, 0.84) * alpha * uSunI * (0.0009 + 0.0075 * exp(-k.a * 1.3)) * (1.0 + uShadeLift) * (1.0 - shadow);
  /* light bounced off the planet's day side */
  float day = saturate(0.5 + 0.5 * dot(normalize(q), uSun));
  col += k.rgb * vec3(1.0, 0.88, 0.7) * alpha * uSunI * (0.0006 + 0.010 * day * day) / (r * r);
  return vec4(col, alpha);
}

vec3 planetSurface(vec3 p, vec3 d, float t) {
  vec3 sn = normalize(vec3(p.x, p.y / uOblate, p.z));
  vec3 n = normalize(vec3(p.x, p.y / (uOblate * uOblate), p.z));
  float mu = max(dot(n, -d), 0.001);
  float relief;
  vec3 albedo = gasAlbedo(sn, uPix * t / max(mu, 0.2), relief);
  float mu0 = dot(n, uSun);
  float day = max(mu0 + 0.06, 0.0) / 1.06;
  float diff = day * (0.45 + 0.55 * pow(mu, 0.4)) * smoothstep(-0.06, 0.3, mu0);
  vec3 sunT = exp(-uExt * 0.045 / (max(mu0, 0.0) + 0.09));
  float lit;
  float rs = ringShadow(p, lit);
  vec3 col = albedo * uSunColor * sunT * diff * rs * uSunI * 0.34;
  /* in reflected light the belts lose contrast */
  albedo = mix(albedo, vec3(dot(albedo, vec3(0.5, 0.36, 0.14))) * vec3(1.08, 0.98, 0.84), 0.55 * smoothstep(0.2, -0.2, mu0));
  /* ringshine lights the night side from the sunlit face of the rings */
  float face = saturate(sign(uSun.y) * sn.y * 0.8 + 0.45);
  float nightside = smoothstep(0.35, -0.3, mu0);
  col += albedo * vec3(0.9, 0.82, 0.68) * uSunI * 0.0105 * face * nightside * (1.0 - 0.62 * abs(sn.y));
  col += albedo * vec3(0.72, 0.78, 0.95) * uSunI * 0.022 * pow(1.0 - mu, 3.0) * nightside * smoothstep(0.2, -0.9, sn.y);
  col += albedo * vec3(0.9, 0.8, 0.62) * uSunI * uNight * nightside * (0.35 + face) * (1.0 - 0.45 * abs(sn.y)) * mix(0.55, 1.0, pow(mu, 0.5));
  col += albedo * vec3(0.05, 0.075, 0.13) * 0.012;
  return col;
}

void atmosphere(vec3 o, vec3 d, float hitT, out vec3 light, out vec3 trans) {
  light = vec3(0.0); trans = vec3(1.0);
  vec3 o2 = vec3(o.x, o.y / uOblate, o.z);
  vec3 d2 = vec3(d.x, d.y / uOblate, d.z);
  float stretch = length(d2);
  d2 /= stretch;
  vec2 shell = sphereHit(o2, d2, 1.034);
  if (shell.y < 0.0) return;
  float a = max(shell.x, 0.0);
  float b = hitT > 0.0 ? hitT * stretch : shell.y;
  if (b <= a) return;
  vec3 s2 = normalize(vec3(uSun.x, uSun.y / uOblate, uSun.z));
  const int N = 20;
  float mid = clamp(-dot(o2, d2), a, b);
  float span = min(b - a, 0.55);
  if (hitT <= 0.0) { a = max(a, mid - span * 0.5); b = min(b, mid + span * 0.5); }
  float ds = (b - a) / float(N);
  float depth = 0.0;
  vec3 sum = vec3(0.0);
  float j = 0.5 + (jitterNoise() - 0.5) * 0.8;
  for (int i = 0; i < N; i++) {
    vec3 q = o2 + d2 * (a + (float(i) + j) * ds);
    float r = length(q);
    float h = max(r - 1.0, 0.0);
    float dens = exp(-h / 0.0062) + 0.07 * exp(-h / 0.019);
    float mus = dot(q / r, s2);
    float hor = -sqrt(max(1.0 - 1.0 / (r * r), 0.0));
    /* bent and scattered light reaches a little below the geometric horizon, so
       the bright rim sits on the limb and not detached above it */
    float vis = smoothstep(hor - 0.05, hor + 0.03, mus);
    /* away from the sun the unlit limb stays dark; only backlight rings it with fire */
    vis *= mix(smoothstep(-0.04, 0.28, mus), 1.0, pow(saturate(dot(d, uSun)), 6.0));
    float air = dens / (max(mus - hor, 0.0) + 0.11);
    vec3 sunT = exp(-uExt * air * 0.034);
    float rl; float rs = mix(ringShadow(q, rl), 1.0, 0.55);
    depth += dens * ds * 0.5;
    sum += dens * ds * vis * rs * sunT * exp(-uExt * depth);
    depth += dens * ds * 0.5;
  }
  float c = dot(d, uSun);
  vec3 phase = uExt * 0.0597 * (1.0 + c * c) + uHaze * (hg(c, 0.78) * 0.8 + hg(c, 0.45) * 0.25);
  phase += uHaze * hg(c, 0.93) * 0.2;
  light = sum * phase * uSunColor * uSunI * 1.5;
  trans = exp(-uExt * depth);
}

`;

/** How much of the sun the camera can see past the planet and rings (planet units). */
export function sunVisibility(pos, sun, profile) {
  const o = [pos[0], pos[1] / OBLATE, pos[2]];
  const s = normalize([sun[0], sun[1] / OBLATE, sun[2]]);
  const b = dot(o, s);
  let vis = 1;
  if (b < 0) vis = smooth(0.999, 1.018, length(sub(o, scale(s, b))));
  const tr = -pos[1] / sun[1];
  if (tr > 0) {
    const q = add(pos, scale(sun, tr));
    vis *= Math.exp(-ringTauAt(profile, Math.hypot(q[0], q[2])) / Math.max(Math.abs(sun[1]), 0.05));
  }
  return clamp(vis);
}
