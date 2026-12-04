/**
 * First light: a low orbit as the sun clears the horizon over Hurricane Ian,
 * 27 September 2022. The weather is NASA's VIIRS picture of that day, the land
 * its Blue Marble and the city lights its Black Marble; beyond those pictures
 * the world is generated. Everything is then given depth live: clouds are
 * marched as a layer with real tops, and both they and the mountains throw
 * shadows that stretch for hundreds of kilometres at the terminator.
 */
import { HEAD, NOISE, GNOISE, CUBE_DIR, VIEW, SKY } from '../engine/glsl.js';
import { bakeCube, bake2D } from '../engine/bake.js';
import { Scene } from './base.js';
import { dirFrom, scale, normalize, dot, cross, add, mix, smooth, glide, clamp, rng } from '../engine/math.js';

const HR = 0.0027;
const HM = 0.0011;
const BR = [17.0, 40.0, 98.0];
const BM = 21.0;
const BO = [6.5, 18.0, 0.8];
const ALT = 0.064;
/* half extent of the detailed region, as a tangent of the angle from its centre */
const SPAN = 0.62;
const CLOUD_TOP = 0.0038;
const CLOUD_BASE = 0.0007;

const GEO = `
uniform mat3 uGeo;
/* where a point of this world falls on the satellite pictures (latitude 2 to 58, longitude -114 to -58) */
vec2 geoUV(vec3 n, out float inside) {
  vec3 e = uGeo * n;
  vec2 uv = vec2((atan(e.x, e.z) - radians(-114.0)) / radians(56.0), (radians(58.0) - asin(clamp(e.y, -1.0, 1.0))) / radians(56.0));
  vec2 k = smoothstep(vec2(0.0), vec2(0.035), min(uv, 1.0 - uv));
  inside = k.x * k.y;
  return uv;
}
`;

const WEATHER = `
uniform float uSeed;
uniform vec4 uCyc[3];
uniform float uSpinDir;
/* nearest of jittered points: x distance, y that cell's own random number */
vec2 cells(vec3 p) {
  vec3 base = floor(p - 0.5);
  float best = 9.0, id = 0.0;
  for (int i = 0; i < 8; i++) {
    vec3 c = base + vec3(float(i & 1), float((i >> 1) & 1), float(i >> 2));
    vec3 h = hash33(c + uSeed);
    vec3 d = c + 0.15 + 0.7 * h - p;
    float l = dot(d, d);
    if (l < best) { best = l; id = fract(h.x * 17.31 + h.y * 5.7); }
  }
  return vec2(sqrt(best), id);
}
vec3 turnAbout(vec3 v, vec3 k, float a) { return v * cos(a) + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - cos(a)); }

/* r cover, g height of the tops, b high thin cirrus, a internal grain */
vec4 cloudField(vec3 n) {
  vec3 s = n + uSeed * 1.37;
  vec3 w = vec3(gfbm(s * 3.1, 5), gfbm(s * 3.1 + 11.0, 5), gfbm(s * 3.1 + 23.0, 5));
  /* cyclones wind the whole sky around themselves */
  vec3 p = n;
  float cyc = 0.0, cycH = 0.0, eye = 1.0, wide = 0.0;
  for (int i = 0; i < 3; i++) {
    vec3 c = uCyc[i].xyz;
    float R = uCyc[i].w;
    float r = length(n - c) / R;
    if (r > 3.2) continue;
    float spin = uSpinDir * (i == 1 ? 0.8 : 1.0);
    p = turnAbout(p - c, c, spin * (3.4 * exp(-r * 1.35))) + c;
    vec3 tx = normalize(cross(c, vec3(0.31, 0.2, 0.93))), ty = cross(c, tx);
    vec2 l = vec2(dot(n - c, tx), dot(n - c, ty)) / R;
    float th = atan(l.y, l.x);
    float warp = gfbm(vec3(l * 2.2, uSeed + float(i) * 7.0), 5);
    float a = th * spin + log(r + 0.06) * 3.7 + warp * 1.4;
    vec3 wound = vec3(cos(a) * 3.4, sin(a) * 3.4, r * 4.2 + warp);
    float fil = gfbm(wound * 1.3 + vec3(w * 1.5), 6);
    float break_ = gfbm(vec3(l * 6.5, uSeed + 3.0) + wound * 0.35, 5);
    float arms = pow(0.5 + 0.5 * cos(2.0 * a + fil * 2.4 + break_ * 0.9), 1.7);
    float env = exp(-r * r * 0.55);
    float core = exp(-r * r * 5.0);
    float cover = saturate(env * (0.12 + 1.05 * arms + fil * 1.4 + break_ * 0.75) + core * 0.9 - 0.14 * smoothstep(1.2, 2.6, r));
    wide = max(wide, exp(-r * r * 0.34));
    cover *= smoothstep(3.2, 2.0, r);
    cyc = max(cyc, cover);
    cycH = max(cycH, cover * (0.12 + 0.24 * env + 0.2 * core + fil * 0.16));
    eye *= smoothstep(0.035, 0.11, r + fil * 0.03);
  }
  vec3 q = p + uSeed * 1.37;
  float big = gfbm(q * vec3(3.6, 6.2, 3.6) + w * 1.9, 6);
  float mid = gfbm(q * 19.0 + w * 5.0, 6);
  float fine = gfbm(q * 74.0 + w * 11.0 + mid * 2.0, 6);
  float tiny = gfbm(q * 310.0 + vec3(mid, fine, mid) * 4.0, 4);
  /* long fronts lying across the ocean */
  float seam = abs(gfbm(q * 3.0 + w * 2.1 + 5.0, 5));
  float front = pow(saturate(1.0 - seam * 4.6), 1.6) * smoothstep(-0.12, 0.2, gfbm(q * 2.2 + 9.0, 3));
  float mass = big * 1.15 + mid * 0.6 + fine * 0.42 + tiny * 0.2 + front * 0.62 - 0.37;
  float body = smoothstep(0.0, 0.34, mass);
  /* fair-weather cumulus: puffs of many sizes drawn up into streets */
  float field = smoothstep(-0.08, 0.22, gfbm(q * 7.0 + w * 2.0 + 31.0, 4));
  float streets = 0.5 + 0.5 * sin(dot(q + w * 0.12, vec3(210.0, 90.0, 150.0)));
  vec2 c1 = cells(q * 170.0 + vec3(fine, tiny, fine) * 2.2);
  vec2 c2 = cells(q * 420.0 + vec3(tiny, fine, tiny) * 2.6);
  float p1 = saturate(1.0 - c1.x / (0.16 + 0.62 * c1.y * c1.y) + tiny * 1.2);
  float p2 = saturate(1.0 - c2.x / (0.18 + 0.56 * c2.y) + tiny * 1.4);
  float cumulus = max(p1 * step(0.35, c1.y), p2 * 0.85) * field * (0.35 + 0.65 * streets + mid);
  cumulus = saturate(cumulus * 1.7);
  /* sheets of closed cells over the cold water */
  float sheet = smoothstep(0.04, 0.24, gfbm(q * 4.4 + w * 1.3 + 57.0, 4));
  vec2 c3 = cells(q * 118.0 + vec3(mid, fine, tiny) * 3.0);
  float deck = 0.9 * sheet * saturate(1.15 - smoothstep(0.34, 0.74, c3.x) * 0.9 + fine * 1.5 + tiny * 0.8) * smoothstep(-0.25, 0.1, big + mid);
  /* thunderheads shouldering through, each with its anvil sheared downwind */
  float storm = smoothstep(0.02, 0.26, gfbm(q * 6.0 + w * 2.0 + 83.0, 4) + front * 0.2);
  float tower = 0.0, anvil = 0.0;
  vec3 tp = q * 52.0 + w * 3.0;
  vec2 t1 = cells(tp + vec3(fine, tiny, fine) * 0.9);
  if (t1.y > 0.55) tower = saturate(1.0 - t1.x / (0.28 + 0.6 * (t1.y - 0.55)) + fine * 0.9 + tiny * 0.45) * storm;
  vec2 t2 = cells((tp + vec3(-0.45, 0.05, 0.3)) * vec3(0.62, 1.0, 1.0) + vec3(mid, mid, fine));
  vec2 t3 = cells(tp * vec3(0.62, 1.0, 1.0) + vec3(mid, mid, fine));
  if (t3.y > 0.45) anvil = saturate(1.0 - min(t2.x, t3.x) / 0.62 + fine * 0.8) * storm;

  float cover = max(max(body * 0.96, cumulus * (1.0 - body * 0.5)), deck * 0.86);
  float height = 0.0;
  height = max(height, body * (0.16 + 0.3 * smoothstep(0.0, 0.6, mass) + fine * 0.2 + tiny * 0.1));
  height = max(height, cumulus * (0.08 + 0.26 * max(p1 * step(0.35, c1.y) * c1.y, p2 * 0.45) + tiny * 0.05));
  height = max(height, deck * (0.14 + fine * 0.07 + tiny * 0.04));
  if (tower > 0.0) {
    height = max(height, sqrt(tower) * (0.4 + 0.42 * t1.y + fine * 0.22 + tiny * 0.05));
    cover = max(cover, smoothstep(0.02, 0.36, tower));
  }
  height = max(height, smoothstep(0.0, 0.5, anvil) * (0.6 + fine * 0.1));
  cover = max(cover, anvil * 0.72);
  cyc *= saturate(0.84 + fine * 1.1 + tiny * 1.3);
  cycH *= saturate(0.86 + fine * 0.8 + tiny * 1.0);
  float clear_ = 1.0 - wide * 0.82;
  cover = max(cover * clear_, cyc) * eye;
  height = max(height * clear_, cycH) * (0.25 + 0.75 * eye);

  vec3 streak = vec3(q.x * 11.0, q.y * 44.0, q.z * 13.0) + w * 5.0;
  float cirrus = pow(saturate(0.5 + gfbm(streak, 6) * 1.35 + gfbm(streak * vec3(3.0, 2.2, 3.0), 4) * 0.5), 3.4);
  cirrus *= smoothstep(-0.02, 0.28, gfbm(q * 3.4 + w + 101.0, 4));
  cirrus = max(cirrus, cyc * 0.22 * smoothstep(0.1, 0.5, cyc));
  return vec4(saturate(cover), saturate(height), saturate(cirrus), saturate(0.5 + fine * 1.2 + tiny * 0.8));
}

float ridged(vec3 p, int oct) {
  float a = 0.5, s = 0.0, w = 1.0;
  for (int i = 0; i < oct; i++) {
    float v = 1.0 - abs(gnoise(p)) * 1.25; v *= v;
    s += a * v * w; w = saturate(v * 1.6); p = OCT * p * 2.07; a *= 0.52;
  }
  return s;
}
/* r elevation, g moisture, b rock and soil variation, a rivers */
vec4 landField(vec3 n) {
  vec3 s = n + uSeed * 3.17;
  vec3 w = vec3(gfbm(s * 2.1, 5), gfbm(s * 2.1 + 31.0, 5), gfbm(s * 2.1 + 67.0, 5));
  vec3 w2 = vec3(gfbm(s * 9.0 + w, 4), gfbm(s * 9.0 + 5.0 + w, 4), gfbm(s * 9.0 + 13.0 + w, 4));
  float cont = gfbm(s * 1.5 + w * 1.35, 8) + gfbm(s * 5.3 + w * 2.0, 7) * 0.3 - 0.015;
  cont += gfbm(s * 23.0 + w2 * 1.5, 6) * 0.07;
  float land = smoothstep(-0.015, 0.05, cont);
  float belt = smoothstep(-0.02, 0.3, gfbm(s * 2.7 + w * 1.8 + 7.0, 4));
  float ranges = ridged(s * 11.0 + w * 3.4 + w2 * 0.9, 8);
  float spurs = ridged(s * 41.0 + w2 * 3.0, 7);
  float high = belt * land * smoothstep(0.28, 0.95, ranges) * (0.35 + 0.8 * spurs);
  float plains = (gfbm(s * 60.0 + w2 * 4.0, 5) * 0.025 + ridged(s * 120.0, 4) * 0.012) * land;
  float elev = cont * 0.45 + high * 0.55 + plains;
  /* valleys cut down toward the sea */
  float valley = abs(gfbm(s * 17.0 + w2 * 3.4, 6));
  float river = pow(saturate(1.0 - valley * 22.0), 2.0) * land * (1.0 - smoothstep(0.1, 0.3, high));
  elev -= pow(saturate(1.0 - valley * 7.0), 2.0) * 0.022 * land * smoothstep(0.0, 0.1, cont);
  float moist = gfbm(s * 3.3 + w * 2.8 + 13.0, 6) + gfbm(s * 31.0 + w2 * 5.0, 5) * 0.3;
  float soil = gfbm(s * 140.0 + w2 * 11.0, 5) + gfbm(vec3(s.x * 40.0, s.y * 160.0, s.z * 55.0) + w2 * 8.0, 4) * 0.5;
  return vec4(elev, moist, soil, river);
}
`;

const REAL = `
uniform sampler2D uPhoto;
uniform sampler2D uBase;
uniform float uTexel;
float landIn(vec3 base) { return smoothstep(-0.012, 0.022, max(base.r, base.g) - base.b); }
/* cloud cover and height read from the satellite picture */
vec4 cloudBoth(vec3 n) {
  float inside;
  vec2 uv = geoUV(n, inside);
  if (inside <= 0.0) return cloudField(n);
  float lod = max(log2(uTexel / (radians(56.0) / 8192.0)), 0.0);
  vec3 c = textureLod(uPhoto, uv, lod).rgb, wide = textureLod(uPhoto, uv, lod + 4.0).rgb;
  vec3 soft = textureLod(uPhoto, uv, lod + 1.6).rgb, mass = textureLod(uPhoto, uv, lod + 3.0).rgb;
  vec3 base = pow(textureLod(uBase, uv, lod).rgb, vec3(0.4545));
  float white = min(c.r, min(c.g, c.b)), around = min(wide.r, min(wide.g, wide.b));
  float isLand = landIn(base);
  float floor_ = mix(0.085, max(min(base.r, min(base.g, base.b)) * 1.2 + 0.17, 0.3), isLand);
  float cover = smoothstep(0.0, 0.5, white - floor_);
  float thick = smoothstep(0.4, 0.97, white);
  /* only great masses of cloud stand tall; a small bright puff stays low */
  float bulk = smoothstep(0.25, 0.85, min(mass.r, min(mass.g, mass.b)));
  float rounded = min(soft.r, min(soft.g, soft.b));
  float hp = rounded - around;
  vec4 fine = cloudField(n);
  float height = cover * (0.07 + 0.1 * thick + 0.27 * bulk + clamp(hp, -0.12, 0.3) * 0.34);
  /* the storm stands far above everything around it, walled round a clear eye */
  float r = length(n - uCyc[0].xyz);
  height += cover * (0.27 * exp(-pow(r / 0.075, 2.0)) + 0.2 * exp(-pow((r - 0.012) / 0.008, 2.0)));
  height *= 0.95 + 0.1 * fine.a;
  float grain = saturate(0.5 + (white - around) * 2.6 + (fine.a - 0.5) * 0.5);
  float veil = saturate((white - floor_) * 1.2) * (1.0 - thick) * 0.3;
  vec4 real = vec4(saturate(cover * (0.94 + 0.12 * fine.a)), saturate(height), veil, grain);
  return inside >= 1.0 ? real : mix(fine, real, inside);
}
vec4 landBoth(vec3 n) {
  float inside;
  vec2 uv = geoUV(n, inside);
  if (inside <= 0.0) return landField(n);
  float lod = max(log2(uTexel / (radians(56.0) / 4096.0)), 0.0);
  vec3 base = pow(textureLod(uBase, uv, lod).rgb, vec3(0.4545)), wide = pow(textureLod(uBase, uv, lod + 3.5).rgb, vec3(0.4545));
  const vec3 L = vec3(0.3, 0.55, 0.15);
  float hp = dot(base - wide, L);
  float isLand = landIn(base);
  vec4 gen = landField(n);
  float rough = smoothstep(0.17, 0.4, dot(wide, L));
  float elev = mix(-0.035, 0.012 + max(hp, -0.02) * 0.22 + ridged(n * 190.0 + gen.b, 5) * 0.045 * rough, isLand);
  vec4 real = vec4(elev, gen.g, gen.b * 0.4, 0.0);
  return inside >= 1.0 ? real : mix(gen, real, inside);
}
`;

const bakeSource = (kind, field) => `${HEAD}${GNOISE}${kind === 'cube' ? CUBE_DIR : 'uniform vec2 uSize2;\nuniform vec3 uC;\nuniform vec3 uX;\nuniform vec3 uZ;'}
${GEO}${WEATHER}${REAL}
void main() {
  vec3 n = ${kind === 'cube' ? 'faceDir()' : `normalize(uC + (uX * (gl_FragCoord.x / uSize2.x * 2.0 - 1.0) + uZ * (gl_FragCoord.y / uSize2.y * 2.0 - 1.0)) * ${SPAN.toFixed(3)})`};
  fragColor = ${field}(n);
}`;

const FS = `${HEAD}${NOISE}${VIEW}${SKY}${GEO}
uniform sampler2D uDay;
uniform sampler2D uLights;
uniform sampler2D uCloudNear;
uniform sampler2D uLandNear;
uniform samplerCube uCloudFar;
uniform samplerCube uLandFar;
uniform vec3 uC;
uniform vec3 uX;
uniform vec3 uZ;
uniform float uNearSize;
uniform float uLandSize;
uniform float uFarSize;
uniform vec3 uSun;
uniform vec3 uSunVis;
/* how far the weather has slid during this passage */
uniform float uDrift;
uniform vec3 uLand;
uniform vec3 uVeg;
uniform vec3 uSea;
const float HR = ${HR};
const float HM = ${HM};
const vec3 BR = vec3(${BR.join(', ')});
const float BM = ${BM.toFixed(1)};
const vec3 BO = vec3(${BO.join(', ')});
const float TOP = 1.028;
const float SUNI = 7.0;
const float SPAN = ${SPAN.toFixed(3)};
const float CTOP = ${CLOUD_TOP};
const float CBASE = ${CLOUD_BASE};
const float RELIEF = 0.0062;

float chapman(float x, float mu) {
  float c = sqrt(1.5707963 * x);
  if (mu >= 0.0) return c / ((c - 1.0) * mu + 1.0);
  float x0 = sqrt(max(1.0 - mu * mu, 0.0)) * x;
  float c0 = sqrt(1.5707963 * x0);
  return 2.0 * c0 * exp(min(x - x0, 60.0)) - c / ((c - 1.0) * -mu + 1.0);
}
vec3 sunLight(vec3 p, vec3 s) {
  float r = length(p);
  float mu = dot(p, s) / r;
  float vis = 1.0;
  if (mu < 0.0) vis = smoothstep(0.9994, 1.0016, r * sqrt(max(1.0 - mu * mu, 0.0)));
  float h = max(r - 1.0, 0.0);
  float dr = HR * exp(-h / HR) * chapman(r / HR, mu);
  float dm = HM * exp(-h / HM) * chapman(r / HM, mu);
  return exp(-(BR * dr + BM * 1.1 * dm + BO * dr * 0.12)) * vis;
}

/* the detailed region where it applies, the coarse globe elsewhere */
vec4 region(sampler2D near, samplerCube far, float size, vec3 n, float foot) {
  float c = dot(n, uC);
  float w = 0.0;
  vec2 q = vec2(0.0);
  if (c > 0.5) {
    q = vec2(dot(n, uX), dot(n, uZ)) / (c * SPAN);
    w = smoothstep(0.995, 0.88, max(abs(q.x), abs(q.y)));
  }
  vec4 v = vec4(0.0);
  if (w < 1.0) v = textureLod(far, n, max(log2(foot * uFarSize / 1.571), 0.0));
  if (w > 0.0) v = mix(v, textureLod(near, q * 0.5 + 0.5, max(log2(foot * size / (2.0 * SPAN)), 0.0)), w);
  return v;
}

/* cover and the altitude of the tops, with billows finer than the bake */
vec2 cloud(vec3 n, float foot, out vec4 v) {
  vec3 m = normalize(n + uZ * uDrift);
  v = region(uCloudNear, uCloudFar, uNearSize, m, foot);
  float cover = v.r, h = v.g;
  if (cover > 0.002) {
    float k1 = 1.0 - smoothstep(0.2, 0.6, foot * 950.0), k2 = 1.0 - smoothstep(0.2, 0.6, foot * 2900.0);
    float puff = 0.0;
    if (k1 > 0.0) puff += k1 * (0.52 - worley(m * 950.0 + noise3(m * 430.0) * 0.9));
    if (k2 > 0.0) puff += k2 * (0.52 - worley(m * 2900.0 + noise3(m * 1300.0) * 0.8)) * 0.5;
    h = max(h + puff * 0.085 * saturate(h * 4.0), 0.0);
    cover = saturate(cover + puff * 0.55 * cover * (1.0 - cover) * 2.0);
  }
  return vec2(cover, CBASE + h * (CTOP - CBASE));
}

/* how much of the sun reaches a point, past every cloud between */
float cloudShadow(vec3 p, float foot) {
  float tau = 0.0;
  float t = max(foot, 0.00035) * (0.7 + 0.6 * jitterNoise());
  float step_ = t;
  for (int i = 0; i < 16; i++) {
    vec3 q = p + uSun * t;
    float r = length(q);
    float alt = r - 1.0;
    if (alt > CTOP) break;
    vec4 v;
    vec2 c = cloud(q / r, max(foot, step_ * 0.5), v);
    tau += c.x * smoothstep(c.y + 0.00022, c.y - 0.00032, alt) * smoothstep(CBASE * 0.2, CBASE, alt) * step_;
    step_ *= 1.27;
    t += step_;
  }
  return exp(-tau * 1900.0) * 0.9 + exp(-tau * 330.0) * 0.1;
}

float elevation(vec3 n, float foot, out vec4 v) {
  v = region(uLandNear, uLandFar, uLandSize, n, foot);
  return v.r + fbmLod(n * 640.0, foot * 640.0, 6, 0.57) * 0.03 * smoothstep(-0.005, 0.03, v.r);
}

vec3 ground(vec3 p, vec3 d, float t) {
  vec3 n = normalize(p);
  float mu = max(dot(n, -d), 0.001);
  float foot = uPix * t / max(mu, 0.18);
  vec4 v;
  float elev = elevation(n, foot, v);
  float mu0 = dot(n, uSun);
  vec3 sun = sunLight(n * 1.0006, uSun);
  vec3 sky = vec3(0.03, 0.064, 0.145) * smoothstep(-0.24, 0.25, mu0) + vec3(0.0036, 0.0058, 0.0115) + vec3(0.002, 0.0031, 0.0056) * smoothstep(0.05, -0.16, mu0);
  float shade = max(mu0, -0.02) > -0.019 ? cloudShadow(p * 1.00008, foot) : 1.0;
  float land = smoothstep(-0.0018, 0.0022, elev);
  float fine = fbmLod(n * 1500.0, foot * 1500.0, 4, 0.6);
  float real;
  vec2 geo = geoUV(n, real);
  vec3 day = vec3(0.0);
  if (real > 0.0) {
    day = textureLod(uDay, geo, max(log2(foot / (radians(56.0) / 4096.0)), 0.0)).rgb;
    land = mix(land, smoothstep(-0.0015, 0.004, max(day.r, day.g) - day.b * 0.95), real);
  }
  vec3 col = vec3(0.0);
  if (land > 0.0) {
    float e = max(foot, 0.00016);
    vec3 tx = normalize(cross(n, vec3(0.31, 0.2, 0.93))), ty = cross(n, tx);
    vec4 skip;
    float ex = elevation(normalize(n + tx * e), foot, skip);
    float ey = elevation(normalize(n + ty * e), foot, skip);
    vec3 nn = normalize(n - (tx * (ex - elev) + ty * (ey - elev)) * (RELIEF / e));
    /* ranges shade the country behind them */
    float vis = 1.0;
    if (mu0 > -0.05 && mu0 < 0.45) {
      vec3 flat_ = normalize(uSun - n * mu0);
      float rise = mu0 / max(sqrt(1.0 - mu0 * mu0), 0.05);
      float s = max(foot * 2.0, 0.0006);
      float base = max(elev, 0.0) * RELIEF;
      for (int i = 0; i < 9; i++) {
        float h = max(elevation(normalize(n + flat_ * s), max(foot, s * 0.2), skip), 0.0) * RELIEF;
        vis = min(vis, smoothstep(-0.00009, 0.00012, base + rise * s + s * s * 0.5 - h));
        s *= 1.45;
      }
    }
    float moist = v.g + fine * 0.25;
    float soil = v.b + fine * 0.6;
    float steep = saturate((1.0 - dot(nn, n)) * 4.0);
    vec3 desert = uLand * vec3(1.35, 1.16, 0.9) * (0.75 + 0.75 * saturate(0.5 + soil));
    desert = mix(desert, uLand * vec3(1.05, 0.55, 0.36), smoothstep(0.0, 0.3, v.b));
    vec3 forest = uVeg * (0.55 + 0.8 * saturate(0.5 + soil * 1.3));
    vec3 steppe = mix(uLand, uVeg * 2.2, 0.45) * (0.8 + 0.5 * saturate(0.5 + soil));
    vec3 albedo = mix(desert, steppe, smoothstep(-0.14, 0.02, moist));
    albedo = mix(albedo, forest, smoothstep(0.0, 0.16, moist));
    vec3 stone = mix(vec3(0.085, 0.065, 0.052), vec3(0.2, 0.17, 0.145), saturate(0.5 + soil * 1.6));
    albedo = mix(albedo, stone, saturate(smoothstep(0.07, 0.19, elev) + steep * 0.65));
    float snow = smoothstep(0.215, 0.29, elev + fine * 0.05 - steep * 0.04);
    albedo = mix(albedo, vec3(0.66, 0.69, 0.74), snow);
    /* beaches and river threads */
    albedo = mix(albedo, uLand * 1.9, smoothstep(0.006, 0.0, elev) * 0.6);
    albedo = mix(albedo, uSea * 2.4 + 0.006, saturate(v.a * (1.0 - foot * 1200.0) * 1.2));
    albedo = mix(albedo, day * 1.9 * max(1.0 + fine * 0.5, 0.4) + 0.004, real);
    float direct = max(dot(nn, uSun), 0.0) * vis;
    col = albedo / PI * (sun * direct * shade * SUNI * 1.55 + sky * (1.5 + 0.8 * dot(nn, n)));
  }
  if (land < 1.0) {
    float shelf = exp(min(elev, 0.0) * 190.0);
    vec3 water = mix(uSea * (0.75 + 0.5 * saturate(0.5 + v.g * 1.5)), uSea * 4.0 + vec3(0.002, 0.024, 0.022), shelf * 0.7);
    water = mix(water, day * 1.5 + vec3(0.0016, 0.0055, 0.014), real);
    /* wind lanes, slicks and the long swell all change how the sun glances off */
    float gust = fbmLod(n * 52.0 + vec3(v.g * 3.0), foot * 52.0, 5, 0.62);
    float slick = fbmLod(n * vec3(180.0, 330.0, 220.0) + noise3(n * 70.0) * 2.5, foot * 330.0, 5, 0.62);
    vec3 wave = noise3(n * 1500.0 + uTime * 0.05) * (1.0 - smoothstep(0.15, 0.5, foot * 1500.0));
    vec3 wn = normalize(n + wave * 0.012);
    vec3 h = normalize(uSun - d);
    float nh = max(dot(wn, h), 0.0);
    float rough = clamp(0.23 + gust * 0.075 + slick * 0.012, 0.16, 0.31);
    float a2 = rough * rough * rough * rough;
    float dd = nh * nh * (a2 - 1.0) + 1.0;
    float D = a2 / (PI * dd * dd);
    float F = 0.02 + 0.98 * pow(1.0 - max(dot(h, -d), 0.0), 5.0);
    float spec = D * F / (4.0 * max(mu, 0.07) * max(mu0, 0.07)) * max(mu0, 0.0);
    float Fv = 0.02 + 0.98 * pow(1.0 - mu, 5.0);
    vec3 sea = water / PI * (sun * max(mu0, 0.0) * shade * SUNI + sky * 3.0) + sky * Fv * 1.5 + sun * min(spec, 12.0) * SUNI * shade;
    col = mix(sea, col, land);
  }
  /* lamps strung along the coasts of the night side */
  float night = smoothstep(0.03, -0.1, mu0);
  if (night > 0.0) {
    float coast = land * exp(-max(elev, 0.0) * 40.0);
    float town = smoothstep(0.1, 0.5, fbmLod(n * 55.0 + 3.0, foot * 55.0, 4, 0.65) + v.g * 0.3);
    float grid = saturate(1.0 - worley(n * 760.0 + noise3(n * 290.0)) * 2.1);
    float roads = pow(saturate(1.0 - abs(noise(n * 260.0 + noise3(n * 90.0) * 1.4)) * 7.0), 3.0);
    float keep = 1.0 - smoothstep(0.4, 1.2, foot * 760.0);
    float inland = land * smoothstep(0.2, 0.55, fbmLod(n * 23.0 + 17.0, foot * 23.0, 4, 0.6));
    vec3 lamps = vec3(1.0, 0.56, 0.2) * ((coast * town + inland * 0.5) * mix(0.07, pow(grid, 2.2), keep) * 0.6 + roads * inland * town * 0.05);
    if (real > 0.0) {
      float lod = max(log2(foot / (radians(56.0) / 4096.0)), 0.0);
      vec3 seen = textureLod(uLights, geo, lod).rgb;
      float glow = max(dot(seen, vec3(0.5, 0.45, 0.05)) - 0.012, 0.0);
      float halo = max(dot(textureLod(uLights, geo, lod + 3.0).rgb, vec3(0.5, 0.45, 0.05)) - 0.013, 0.0);
      /* the satellite's pixels broken into clusters of lamps */
      float spark = mix(1.0, 0.35 + pow(grid, 1.6) * 3.2, keep);
      lamps = mix(lamps, vec3(1.0, 0.64, 0.3) * (glow * 1.9 * spark + halo * 0.55) + vec3(1.0, 0.86, 0.66) * pow(glow, 2.0) * 2.2, real);
    }
    col += lamps * night;
  }
  return col;
}

/* march the weather between the eye and whatever lies behind it */
void clouds(vec3 o, vec3 d, float tp, inout vec3 col, inout float depth) {
  vec2 shell = sphereHit(o, d, 1.0 + CTOP);
  if (shell.y <= 0.0) return;
  float t0 = max(shell.x, 0.0);
  float t1 = tp > 0.0 ? tp : shell.y;
  t1 = min(t1, t0 + 0.2);
  if (t1 <= t0) return;
  const int N = 38;
  float dt = (t1 - t0) / float(N);
  float t = t0 + dt * jitterNoise();
  float trans = 1.0, wsum = 0.0, tsum = 0.0;
  for (int i = 0; i < N; i++) {
    vec3 q = o + d * t;
    float r = length(q);
    float alt = r - 1.0;
    float mu = max(abs(dot(q / r, d)), 0.18);
    float foot = uPix * t / mu;
    vec4 v;
    vec2 c = cloud(q / r, foot, v);
    if (c.x > 0.003) {
      float soft = 0.00012 + dt * mu * 0.35;
      float inside = smoothstep(c.y + soft, c.y - soft, alt) * smoothstep(CBASE * 0.25, CBASE * 0.9, alt);
      float a = 1.0 - exp(-c.x * c.x * inside * dt * 3400.0);
      wsum += trans * a; tsum += trans * a * t;
      trans *= 1.0 - a;
      if (trans < 0.015) break;
    }
    t += dt;
  }
  if (wsum > 0.003) {
    float tc = tsum / wsum;
    vec3 p = o + d * tc;
    vec3 n = normalize(p);
    float mu = max(abs(dot(n, d)), 0.18);
    float foot = uPix * tc / mu;
    vec4 v, skip;
    vec2 c = cloud(n, foot, v);
    float e = max(foot * 1.3, 0.00022);
    vec3 tx = normalize(cross(n, vec3(0.31, 0.2, 0.93))), ty = cross(n, tx);
    vec2 cx = cloud(normalize(n + tx * e), foot, skip), cy = cloud(normalize(n + ty * e), foot, skip);
    vec3 nn = normalize(n - (tx * (cx.y * smoothstep(0.0, 0.3, cx.x) - c.y * smoothstep(0.0, 0.3, c.x)) + ty * (cy.y * smoothstep(0.0, 0.3, cy.x) - c.y * smoothstep(0.0, 0.3, c.x))) * (0.8 / e));
    float mu0 = dot(n, uSun);
    float shade = cloudShadow(p + n * 0.00016, foot);
    vec3 sun = sunLight(n * (1.0 + max(length(p) - 1.0, 0.0)), uSun);
    float wrap = saturate((dot(nn, uSun) + 0.35) / 1.35);
    float up = saturate((length(p) - 1.0) / CTOP);
    vec3 sky = vec3(0.036, 0.07, 0.15) * smoothstep(-0.24, 0.25, mu0) + vec3(0.0028, 0.0046, 0.0094);
    float albedo = 0.7 + 0.26 * v.a;
    float silver = pow(saturate(dot(d, uSun)), 6.0) * (1.0 - wsum * 0.7);
    /* a moon out of frame silvers the night side weather */
    sky += vec3(0.0027, 0.0043, 0.0086) * smoothstep(0.05, -0.16, mu0);
    vec3 lit = albedo / PI * (sun * shade * (wrap * 1.25 + max(mu0, 0.0) * 0.2 + silver * 2.2) * SUNI * 1.35 + sky * (1.6 + 3.4 * up) * (0.55 + 0.45 * nn.y * nn.y));
    {
      float inside;
      vec2 geo = geoUV(n, inside);
      if (inside > 0.0) {
        /* cities shine up into the weather above them */
        vec3 below = textureLod(uLights, geo, 5.6).rgb;
        vec3 wider = textureLod(uLights, geo, 7.4).rgb;
        float lamp = max(dot(below, vec3(0.5, 0.45, 0.05)) - 0.013, 0.0) + max(dot(wider, vec3(0.5, 0.45, 0.05)) - 0.013, 0.0) * 1.3;
        /* thin cloud passes more of it than the thick tops */
        lit += vec3(1.0, 0.52, 0.21) * lamp * (0.55 - 0.22 * v.a) * inside * smoothstep(0.03, -0.1, mu0);
      }
    }
    /* thunder flickering inside the dark side */
    float night = smoothstep(0.03, -0.12, mu0);
    if (night > 0.0) {
      vec3 cell = floor(n * 31.0);
      float beat = floor(uTime * 2.2 + hash13(cell) * 30.0);
      vec3 off = fract(n * 31.0) - 0.5;
      float flash = step(0.982, hash13(cell + beat * 0.173)) * exp(-dot(off, off) * 46.0);
      lit += vec3(0.4, 0.5, 1.0) * flash * v.g * night * 0.22 * (0.5 + 0.5 * sin(uTime * 37.0));
    }
    float opacity = 1.0 - trans;
    col = col * (1.0 - opacity) + lit * opacity;
    if (opacity > 0.5) depth = tc;
  }
  /* a thin veil of ice drawn out high above everything */
  vec2 high = sphereHit(o, d, 1.0 + CTOP * 1.12);
  if (high.x > 0.0) {
    vec3 p = o + d * high.x;
    vec3 n = normalize(p);
    float mu = max(abs(dot(n, d)), 0.16);
    vec4 v;
    cloud(n, uPix * high.x / mu, v);
    float foot_ = uPix * high.x / mu;
    float strand = fbmLod(n * vec3(210.0, 640.0, 260.0) + noise3(n * 55.0) * 1.1, foot_ * 640.0, 4, 0.62);
    float wisp = v.b * v.b * saturate(0.75 + strand * 0.9);
    float a = (1.0 - exp(-wisp * 0.22 / mu)) * 0.62;
    vec3 sun = sunLight(p, uSun);
    vec3 sky = vec3(0.036, 0.07, 0.15) * smoothstep(-0.24, 0.25, dot(n, uSun)) + vec3(0.002, 0.0033, 0.007);
    vec3 lit = 0.82 / PI * (sun * (0.3 + max(dot(n, uSun), 0.0) + 3.0 * pow(saturate(dot(d, uSun)), 9.0)) * SUNI + sky * 3.0);
    col = mix(col, lit, a);
  }
}

void main() {
  vec3 o = uCamPos;
  vec3 d = viewRay();
  vec2 ph = sphereHit(o, d, 1.0);
  float tp = ph.x > 0.0 ? ph.x : -1.0;
  vec3 col = tp > 0.0 ? ground(o + d * tp, d, tp) : skyColor(d);
  float depth = tp > 0.0 ? tp : FAR;
  float ang = atan(length(cross(d, uSun)), dot(d, uSun));
  if (tp < 0.0) col += (1.0 - smoothstep(0.0047 - uPix, 0.0047 + uPix, ang)) * SUNI * 260.0 * vec3(1.0, 0.96, 0.9);
  clouds(o, d, tp, col, depth);

  vec2 shell = sphereHit(o, d, TOP);
  if (shell.y > 0.0) {
    float a = max(shell.x, 0.0);
    float b = tp > 0.0 ? tp : shell.y;
    float mid = clamp(-dot(o, d), a, b);
    const int N = 36;
    float j = jitterNoise();
    vec3 sum = vec3(0.0), sumM = vec3(0.0);
    float odR = 0.0, odM = 0.0;
    float prev = a;
    for (int i = 0; i < N; i++) {
      /* samples crowd around the lowest point of the ray */
      float f = (float(i) + 1.0) / float(N);
      float split = saturate((mid - a) / max(b - a, 1e-6));
      float next;
      if (f < split) { float k = 1.0 - f / max(split, 1e-5); next = mid - (mid - a) * k * (0.35 + 0.65 * k); }
      else { float k = (f - split) / max(1.0 - split, 1e-5); next = mid + (b - mid) * k * (0.35 + 0.65 * k); }
      float ds = next - prev;
      vec3 q = o + d * (prev + ds * j);
      prev = next;
      float h = max(length(q) - 1.0, 0.0);
      float dr = exp(-h / HR) * ds, dm = exp(-h / HM) * ds;
      odR += dr * 0.5; odM += dm * 0.5;
      vec3 view = exp(-(BR * odR + BM * 1.1 * odM + BO * odR * 0.12));
      vec3 s = sunLight(q, uSun);
      sum += view * s * dr;
      sumM += view * s * dm;
      odR += dr * 0.5; odM += dm * 0.5;
    }
    vec3 T = exp(-(BR * odR + BM * 1.1 * odM + BO * odR * 0.12));
    /* the cloud tops stand above most of the air, so it veils them less */
    float over = depth < FAR && tp > 0.0 ? saturate((tp - depth) / max(tp - a, 1e-5) * 4.0) : 0.0;
    float c = dot(d, uSun);
    float pr = 3.0 / (16.0 * PI) * (1.0 + c * c);
    vec3 light = (sum * BR * pr + sumM * BM * (hg(c, 0.76) * 0.9 + hg(c, 0.2) * 0.1)) * SUNI;
    /* multiple scattering keeps the shadowed limb a deep blue rather than black */
    light += sum * BR * (0.0055 + 0.0055 * pow(saturate(c), 4.0)) * SUNI + vec3(0.0004, 0.0011, 0.0033) * (1.0 - T) * 0.6;
    /* a thin high haze fades the blue softly out into black */
    if (tp < 0.0) {
      float alt = length(o + d * mid) - 1.0;
      float fadeTop = smoothstep(0.0275, 0.017, alt);
      float lit = smoothstep(-0.2, 0.12, dot(normalize(o + d * mid), uSun));
      /* strongest by the sun, thinning quickly with height and around the limb */
      light += vec3(0.012, 0.034, 0.12) * exp(-max(alt - 0.012, 0.0) / 0.0062) * smoothstep(0.004, 0.016, alt) * fadeTop * lit * (0.07 + 0.35 * pow(saturate(c), 6.0) + 0.8 * pow(saturate(c), 30.0));
    }
    col = col * mix(T, vec3(1.0), over * 0.35) + light * (1.0 - over * 0.28);
    float low = length(o + d * mid) - 1.0;
    if (tp < 0.0) {
      float glow = exp(-pow((low - 0.0158) / 0.0011, 2.0));
      col += vec3(0.12, 0.45, 0.2) * glow * 0.0085;
      col += vec3(0.4, 0.14, 0.05) * exp(-pow((low - 0.0205) / 0.002, 2.0)) * 0.0016;
    }
  }
  float glare = 0.55 * exp(-ang / 0.006) + 0.075 * exp(-ang / 0.03) + 0.009 * exp(-ang / 0.12) + 0.0009 * exp(-ang / 0.55);
  vec3 sv = normalize(cross(uSun, vec3(0.0, 1.0, 0.0))), su = cross(sv, uSun);
  float az = atan(dot(d, su), dot(d, sv));
  float spikes = pow(abs(cos(az * 3.0 + 0.4)), 220.0) * exp(-ang / 0.035) * 0.0036 * (0.5 + 0.5 * sin(az * 5.0 + 1.0)) + pow(abs(cos(az * 7.0 + 1.9)), 80.0) * exp(-ang / 0.016) * 0.0028;
  glare *= 1.0 + 0.11 * noise(vec3(az * 7.0, ang * 30.0, 2.0)) * smoothstep(0.004, 0.03, ang);
  col += (glare + spikes * 0.7) * uSunVis * SUNI * 1.5;
  fragColor = vec4(col, depth);
}`;

const LOOKS = [
  { land: [0.2, 0.125, 0.068], veg: [0.028, 0.048, 0.02], sea: [0.0035, 0.012, 0.031] },
  { land: [0.2, 0.082, 0.048], veg: [0.085, 0.058, 0.028], sea: [0.004, 0.02, 0.027] },
  { land: [0.13, 0.115, 0.108], veg: [0.018, 0.043, 0.034], sea: [0.002, 0.008, 0.025] },
  { land: [0.25, 0.18, 0.1], veg: [0.043, 0.034, 0.05], sea: [0.008, 0.012, 0.035] },
];

/* a direction from the climb angle along the orbit and the angle off to the side */
const place = (climb, side) => normalize([Math.sin(side), Math.cos(climb) * Math.cos(side), -Math.sin(climb) * Math.cos(side)]);
/* the direction of flight at that point */
const forwardAt = (climb, side) => normalize([0, -Math.sin(climb) * Math.cos(side), -Math.cos(climb) * Math.cos(side)]);

/**
 * The rotation taking this world onto the Earth so that the point `here`, flown
 * over towards `ahead`, becomes [latitude, longitude] flown on a compass heading.
 */
function orient(here, ahead, [lat, lon], heading) {
  const rad = Math.PI / 180;
  const [a, o, h] = [lat * rad, lon * rad, heading * rad];
  const spot = [Math.cos(a) * Math.sin(o), Math.sin(a), Math.cos(a) * Math.cos(o)];
  const east = [Math.cos(o), 0, -Math.sin(o)];
  const north = [-Math.sin(a) * Math.sin(o), Math.cos(a), -Math.sin(a) * Math.cos(o)];
  const to = add(scale(east, Math.sin(h)), scale(north, Math.cos(h)));
  const local = [ahead, normalize(cross(ahead, here)), here];
  const earth = [to, normalize(cross(to, spot)), spot];
  const m = new Float32Array(9);
  for (let col = 0; col < 3; col++) for (let row = 0; row < 3; row++) m[col * 3 + row] = earth.reduce((sum, v, k) => sum + v[row] * local[k][col], 0);
  return m;
}

export class Terra extends Scene {
  constructor(engine, seed) {
    super(engine, seed);
    this.main = engine.program('terra', FS);
    this.cloudNear = engine.program('terracloudnear', bakeSource('near', 'cloudBoth'));
    this.landNear = engine.program('terralandnear', bakeSource('near', 'landBoth'));
    this.cloudFar = engine.program('terracloudfar', bakeSource('cube', 'cloudBoth'));
    this.landFar = engine.program('terralandfar', bakeSource('cube', 'landBoth'));
    const r = rng(seed + 131);
    this.look = LOOKS[seed % 4];
    this.mirror = seed === 0 ? 1 : r() < 0.5 ? -1 : 1;
    const m = this.mirror;
    this.centre = place(0.46, -m * 0.06);
    this.axisX = normalize(cross(this.centre, [0, 0, 1]));
    this.axisZ = cross(this.axisX, this.centre);
    const j = () => (seed === 0 ? 0 : (r() - 0.5) * 0.06);
    const eye = [0.405 + j(), -m * 0.062 + j()];
    /* the orbit heads north-east across the storm; the seed swings the heading a little */
    const heading = (m > 0 ? 48 : 66) + (seed === 0 ? 0 : (r() - 0.5) * 24);
    this.geo = orient(place(...eye), forwardAt(...eye), [23.4, -83.5], heading);
    this.cyclones = new Float32Array([
      ...place(...eye), 0.08,
      ...place(0.72 + j(), m * 0.2 + j()), 0.06,
      ...place(0.27 + j(), m * 0.27 + j()), 0.045,
    ]);
  }

  *bake() {
    const e = this.e;
    const photo = yield* e.assets.upload('earth_weather.jpg', { srgb: false });
    yield;
    this.day = this.own(yield* e.assets.upload('earth_land.jpg'));
    yield;
    this.lights = this.own(yield* e.assets.upload('earth_night.jpg'));
    yield;
    const common = { uSeed: (this.seed % 19) * 1.13 + 4, uCyc: this.cyclones, uSpinDir: this.mirror, uGeo: this.geo, uPhoto: photo, uBase: this.day };
    const frame = { ...common, uC: this.centre, uX: this.axisX, uZ: this.axisZ };
    this.nearSize = 6144;
    this.landSize = 4096;
    this.farSize = 1024;
    const texel = (size) => (2 * SPAN) / size;
    this.cloudMap = this.own(yield* bake2D(e, this.cloudNear, this.nearSize, this.nearSize, { ...frame, uTexel: texel(this.nearSize) }, { tile: 384, format: 'rgba8' }));
    this.landMap = this.own(yield* bake2D(e, this.landNear, this.landSize, this.landSize, { ...frame, uTexel: texel(this.landSize) }, { tile: 384 }));
    this.cloudCube = this.own(yield* bakeCube(e, this.cloudFar, this.farSize, { ...common, uTexel: 1.571 / this.farSize }, { tile: 256, format: 'rgba8' }));
    this.landCube = this.own(yield* bakeCube(e, this.landFar, this.farSize, { ...common, uTexel: 1.571 / this.farSize }, { tile: 256 }));
    e.gl.deleteTexture(photo.tex);
    this.skyTex = yield* this.sky({ pole: normalize([0.66, 0.7, 0.28]), core: normalize([-0.2, 0.45, -0.87]), seed: 31 + this.seed });
  }

  view(u) {
    const m = this.mirror;
    /* slow through first contact, then let the day come */
    const climb = u < 0.42 ? mix(4.3, 7.2, smooth(0.0, 0.42, u) * 0.6 + (u / 0.42) * 0.4) : mix(7.2, 14.6, glide((u - 0.42) / 0.58, 0.6));
    const orbit = (climb * Math.PI) / 180;
    const up = [0, Math.cos(orbit), -Math.sin(orbit)];
    const fwd = [0, -Math.sin(orbit), -Math.cos(orbit)];
    const pos = scale(up, 1 + ALT - 0.012 * glide(u));
    const pitch = (mix(-25.5, -20.5, glide(u, 0.3)) * Math.PI) / 180;
    const yaw = (m * mix(-21, -8, glide(u, 0.5)) * Math.PI) / 180;
    const right = cross(fwd, up);
    const flat = add(scale(fwd, Math.cos(yaw)), scale(right, Math.sin(yaw)));
    const look = add(pos, add(scale(flat, Math.cos(pitch)), scale(up, Math.sin(pitch))));
    return {
      pos,
      look,
      up,
      roll: m * mix(0.055, -0.015, glide(u)),
      fov: 46,
      sun: dirFrom(180 - m * 7, -23.4),
      exposure: mix(2.8, 1.78, smooth(0.18, 0.45, u)) - 0.26 * smooth(0.48, 0.88, u),
      bloom: 0.075,
      float: 0.0006,
    };
  }

  /** Colour and strength of the sun as seen from the camera through the limb. */
  sunVisibility(pos, sun) {
    const r = Math.hypot(...pos);
    const up = scale(pos, 1 / r);
    const mu = dot(up, sun);
    const seen = [0, 0, 0];
    for (let i = -3; i <= 3; i++) {
      const m = mu + i * 0.0015;
      const low = r * Math.sqrt(Math.max(1 - m * m, 0));
      const h = Math.max(low - 1, 0);
      if (m < 0 && low < 1) continue;
      const dr = 2 * HR * Math.exp(-h / HR) * Math.sqrt((Math.PI / 2) * (low / HR));
      const dm = 2 * HM * Math.exp(-h / HM) * Math.sqrt((Math.PI / 2) * (low / HM));
      BR.forEach((b, c) => {
        seen[c] += Math.exp(-(b * dr + BM * 1.1 * dm + BO[c] * dr * 0.12)) / 7;
      });
    }
    return seen.map((v) => clamp(v));
  }

  uniforms(f) {
    const v = f.shot.view;
    return {
      uSun: v.sun,
      uGeo: this.geo,
      uDay: this.day,
      uLights: this.lights,
      uDrift: f.shot.u * 52 * 0.000045,
      /* the eye lifts the first red sliver far above its true strength */
      /* while the sun still hugs the limb its light is reddened by the air it came through */
      uSunVis: (() => {
        const r = Math.hypot(...v.pos);
        const height = Math.asin(clamp(dot(v.pos, v.sun) / r, -1, 1)) + Math.acos(1 / r);
        const clear = smooth(0.012, 0.115, height);
        return this.sunVisibility(v.pos, v.sun).map((c, i) => Math.pow(c, 0.55) * mix([1.16, 0.7, 0.4][i], [1.02, 0.99, 0.95][i], clear));
      })(),
      uCloudNear: this.cloudMap,
      uLandNear: this.landMap,
      uCloudFar: this.cloudCube,
      uLandFar: this.landCube,
      uC: this.centre,
      uX: this.axisX,
      uZ: this.axisZ,
      uNearSize: this.nearSize,
      uLandSize: this.landSize,
      uFarSize: this.farSize,
      uLand: this.look.land,
      uVeg: this.look.veg,
      uSea: this.look.sea,
      uSky: this.skyTex,
      /* once the sun is up the exposure that holds it cannot hold the stars */
      uSkyGain: 0.7 * (1 - 0.88 * smooth(0.0, 0.2, this.sunVisibility(v.pos, v.sun)[1])),
      uStarGain: 0.6 * (1 - 0.94 * smooth(0.0, 0.2, this.sunVisibility(v.pos, v.sun)[1])),
    };
  }
}
