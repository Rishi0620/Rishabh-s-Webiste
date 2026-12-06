import * as THREE from 'three'
import { GLSL_NOISE } from './noise'
import { STAR, TYPES } from '../data/system'
import { AIR, airTau, createAir } from './air'
import { createRing, ringShadowProfile } from './ring'

export { createRing } from './ring'
export { createSun } from './sun'

// ── Planets and moons ─────────────────────────────────────────────────────────
// Each body starts out shaded procedurally from 3D noise on the sphere, with no textures to load.
// On desktop, real maps (spaceAssets.js) replace that when they arrive: setMaps() switches the
// shader over. Lighting comes from uSunPos, which in the star system is the star itself and on a
// planet's surface is a point far away in the sun's direction.

const TYPE_ID = { ocean: 0, mars: 1, volcanic: 2, ice: 3, moon: 4, desert: 5, gas: 6 }
const MAX_OCCLUDERS = 4

export const SUN_COLOR = new THREE.Color(1.0, 0.95, 0.88)

// the real maps, once loaded, so bodies made later (the sky over a landing site) use them too
let loadedMaps = null
export function setSpaceMaps(maps) {
  loadedMaps = maps
}

const planetVertex = /* glsl */ `
varying vec3 vObjN;
varying vec3 vWorldN;
varying vec3 vWorldPos;
varying vec2 vUv;
varying vec3 vWorldE;
void main() {
  vObjN = normal;
  vUv = uv;
  vWorldN = normalize(mat3(modelMatrix) * normal);
  // east on the sphere, the way u grows: for normal maps and cloud shadows
  vec3 east = vec3(normal.z, 0.0, -normal.x);
  vWorldE = mat3(modelMatrix) * (dot(east, east) < 1e-8 ? vec3(1.0, 0.0, 0.0) : normalize(east));
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

// shadows cast on a body: its moons (or its planet) eclipsing the star, with a penumbra as wide
// as the star looks from there; and the shadow of its own rings
const shadowGlsl = /* glsl */ `
uniform vec4 uOccluders[${MAX_OCCLUDERS}];
uniform float uSunRadius;
float eclipse(vec3 p, vec3 L, float dSun) {
  float s = 1.0;
  for (int i = 0; i < ${MAX_OCCLUDERS}; i++) {
    vec4 o = uOccluders[i];
    if (o.w <= 0.0) continue;
    vec3 oc = o.xyz - p;
    float t = dot(oc, L);
    if (t <= 0.0) continue;
    float d = length(oc - L * t);
    float pen = t * uSunRadius / dSun;
    float covered = 1.0 - smoothstep(o.w - pen, o.w + pen, d);
    // a small body in front of a large star only dims it (an annular or partial eclipse)
    s *= 1.0 - covered * min(1.0, (o.w * o.w) / max(pen * pen, 1e-8));
  }
  return s;
}
#ifdef USE_RING_SHADOW
uniform sampler2D uRingProfile;
uniform vec3 uRingNormal;
uniform vec3 uCenter;
uniform vec2 uRingSpan;
float ringShadow(vec3 p, vec3 L) {
  float den = dot(L, uRingNormal);
  if (abs(den) < 1e-4) return 1.0;
  float t = dot(uCenter - p, uRingNormal) / den;
  if (t <= 0.0) return 1.0;
  float x = (length(p + L * t - uCenter) - uRingSpan.x) / (uRingSpan.y - uRingSpan.x);
  if (x < 0.0 || x > 1.0) return 1.0;
  float tau = texture2D(uRingProfile, vec2(x, 0.5)).a * 4.0;
  return exp(-tau / max(abs(den), 0.05));
}
#endif
`

const planetFragment = /* glsl */ `
uniform vec3 uSunPos;
uniform vec3 uSunColor;
uniform float uTime;
uniform vec3 uSeed;
uniform vec4 uVeil;
uniform vec3 uTau;
uniform vec3 uC0, uC1, uC2, uC3, uC4, uC5;
#ifdef USE_MAP
uniform sampler2D uMap;
uniform float uGain;
#endif
#ifdef USE_NIGHT
uniform sampler2D uNight;
#endif
#ifdef USE_CLOUDS
uniform sampler2D uClouds;
uniform float uCloudShift;
#endif
#ifdef USE_NORMAL
uniform sampler2D uNormal;
#endif
varying vec3 vObjN;
varying vec3 vWorldN;
varying vec3 vWorldPos;
varying vec2 vUv;
varying vec3 vWorldE;
${GLSL_NOISE}
${shadowGlsl}

float craters(vec3 p) {
  vec3 cell = floor(p);
  vec3 f = fract(p);
  float best = 8.0;
  for (int x = -1; x <= 1; x++)
  for (int y = -1; y <= 1; y++)
  for (int z = -1; z <= 1; z++) {
    vec3 o = vec3(float(x), float(y), float(z));
    vec3 c = cell + o;
    vec3 jitter = vec3(hash13(c), hash13(c + 17.3), hash13(c + 41.9));
    best = min(best, length(o + jitter - f) / (0.35 + 0.4 * hash13(c + 7.1)));
  }
  // bright rim, darker floor
  return smoothstep(0.85, 1.0, best) * smoothstep(1.25, 1.0, best) - smoothstep(0.9, 0.3, best) * 0.5;
}

// east, north and up on the sphere in world space (the directions u, v and the normal grow in)
mat3 worldFrame(vec3 up) {
  vec3 east = normalize(vWorldE - up * dot(vWorldE, up));
  return mat3(east, cross(up, east), up);
}

void main() {
  vec3 n = normalize(vObjN);
  vec3 p = n + uSeed;
  vec3 Ng = normalize(vWorldN);
  vec3 N = Ng;
  vec3 L = normalize(uSunPos - vWorldPos);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndl = dot(Ng, L);
  vec3 albedo;
  vec3 emit = vec3(0.0);
  float spec = 0.0;
  float water = 0.0;
  float cover = 0.0;

#ifdef USE_MAP
  vec2 uv = vUv;
  #if PTYPE == 6
  // zonal winds: alternating jets, the fastest just north of the equator, so the bands slide
  // past each other, and the cloud tops churn where they shear
  float lat = (uv.y - 0.5) * 3.14159;
  uv.x += uTime * 0.00025 * (cos(lat * 14.0) * 0.6 + exp(-lat * lat * 40.0) * 0.8 + sin(lat * 23.0) * 0.25);
  uv += vec2(snoise(vec3(uv.x * 40.0, uv.y * 160.0, uTime * 0.02)), snoise(vec3(uv.x * 40.0 + 7.0, uv.y * 160.0, uTime * 0.02))) * vec2(0.0012, 0.0006);
  #endif
  vec4 tex = texture2D(uMap, uv);
  albedo = tex.rgb * uGain;
  #if PTYPE == 0
  water = tex.a;
  #elif PTYPE == 2
  // fresh lava where the mosaic has dark volcanic vents: dull red by day, glowing at night
  float flicker = 0.85 + 0.15 * sin(uTime * 1.7 + snoise(n * 40.0) * 6.0);
  emit = vec3(1.0, 0.3, 0.06) * tex.a * flicker * (0.6 + 2.6 * smoothstep(0.2, -0.25, ndl));
  #elif PTYPE == 3
  spec = 0.25;
  #endif
  #ifdef USE_NORMAL
  vec3 m = texture2D(uNormal, vUv).xyz * 2.0 - 1.0;
  N = normalize(worldFrame(Ng) * m);
  #endif
#else
#if PTYPE == 0
  // ocean world: continents, mountains, ice caps, cities at night
  float c = fbm(p * 1.6, 7);
  float land = smoothstep(0.015, 0.05, c);
  float lat = abs(n.y);
  float h = clamp((c - 0.03) * 3.2, 0.0, 1.0);
  vec3 sea = mix(uC0, uC1, smoothstep(-0.25, 0.04, c));
  float dry = smoothstep(0.42, 0.78, fbm(p * 2.6 + 3.0, 4) * 0.5 + 0.5 + (0.38 - lat) * 0.55);
  vec3 ground = mix(uC2, uC3, dry);
  ground = mix(ground, uC4, smoothstep(0.3, 0.75, h + ridged(p * 6.0, 3) * 0.15));
  float ice = smoothstep(0.74, 0.8, lat + fbm(p * 4.0, 3) * 0.08);
  ground = mix(ground, uC5, smoothstep(0.78, 0.95, h));
  albedo = mix(sea, ground, land);
  albedo = mix(albedo, uC5, ice);
  spec = (1.0 - land) * (1.0 - ice);
  float city = smoothstep(0.55, 0.85, snoise(p * 26.0) * 0.5 + 0.5)
             * smoothstep(0.5, 0.75, fbm(p * 5.0 + 9.0, 3) * 0.5 + 0.5)
             * land * (1.0 - ice) * (1.0 - h);
  emit = vec3(1.0, 0.7, 0.36) * city * 1.6 * smoothstep(0.08, -0.18, ndl);
#elif PTYPE == 1
  // red desert: dark plains, a canyon system, polar caps
  float c = fbm(p * 2.0, 7);
  float m = fbm(p * 1.1 + 4.0, 5);
  albedo = mix(uC0, uC1, smoothstep(-0.35, 0.45, c));
  albedo = mix(albedo, uC2, smoothstep(0.05, 0.45, m) * 0.75);
  albedo = mix(albedo, uC3, smoothstep(0.3, 0.6, fbm(p * 6.0, 3)) * 0.25);
  float canyon = 1.0 - smoothstep(0.0, 0.045, abs(snoise(p * 1.3 + 2.0) + fbm(p * 7.0, 2) * 0.05));
  albedo = mix(albedo, uC4, canyon * 0.8);
  albedo *= 1.0 + craters(p * 7.0) * 0.05 + craters(p * 17.0) * 0.03;
  float cap = smoothstep(0.84, 0.9, abs(n.y) + fbm(p * 5.0, 3) * 0.06);
  albedo = mix(albedo, uC5, cap);
#elif PTYPE == 2
  // volcanic: basalt, glowing rifts and lava lakes
  float r = ridged(p * 2.2, 6);
  float c = fbm(p * 3.0, 5);
  albedo = mix(uC0, uC1, smoothstep(0.15, 0.8, r));
  albedo = mix(albedo, uC5, smoothstep(0.55, 0.9, r) * 0.35);
  float rift = smoothstep(0.88, 0.985, 1.0 - abs(snoise(p * 3.6 + fbm(p * 8.0, 2) * 0.2)));
  float pools = smoothstep(0.32, 0.5, -c);
  float lava = max(rift * 0.95, pools);
  albedo = mix(albedo, uC2, lava * 0.7);
  float flicker = 0.85 + 0.15 * sin(uTime * 1.3 + c * 9.0);
  emit = mix(uC3, uC4, smoothstep(0.4, 1.0, lava)) * lava * 2.4 * flicker
       * (0.45 + 0.55 * smoothstep(0.35, -0.2, ndl));
#elif PTYPE == 3
  // ice: smooth sheets broken by long reddish cracks
  float c = fbm(p * 2.4, 6);
  albedo = mix(uC0, uC1, smoothstep(-0.45, 0.5, c));
  float crack = 1.0 - smoothstep(0.0, 0.03, abs(snoise(p * 3.2)));
  float crack2 = 1.0 - smoothstep(0.0, 0.02, abs(snoise(p * 7.0 + 5.0)));
  albedo = mix(albedo, uC2, max(crack, crack2 * 0.7) * 0.85);
  albedo = mix(albedo, uC3, smoothstep(0.2, 0.6, fbm(p * 1.2 + 6.0, 3)) * 0.3);
  spec = 0.3;
#elif PTYPE == 4
  // airless moon: highlands, dark maria, craters on craters
  float c = fbm(p * 2.2, 6);
  albedo = mix(uC0, uC1, smoothstep(-0.5, 0.5, c));
  float maria = smoothstep(0.1, 0.32, fbm(p * 0.9 + 7.0, 4));
  albedo = mix(albedo, uC2, maria * 0.65);
  float cr = craters(p * 5.0) * 0.6 + craters(p * 12.0) * 0.35 + craters(p * 27.0) * 0.2;
  albedo *= 1.0 + cr * 0.55;
#elif PTYPE == 5
  // dune seas, rocky mesas
  float c = fbm(p * 1.8, 6);
  float dunes = sin(dot(p, vec3(13.0, 4.0, 7.0)) + fbm(p * 3.0, 3) * 7.0) * 0.5 + 0.5;
  albedo = mix(uC0, uC1, smoothstep(-0.35, 0.5, c));
  albedo = mix(albedo, uC2, dunes * 0.3);
  float mesa = smoothstep(0.3, 0.42, fbm(p * 2.8 + 11.0, 4));
  albedo = mix(albedo, uC3, mesa * 0.8);
  albedo = mix(albedo, uC5, smoothstep(0.86, 0.92, abs(n.y)) * 0.6);
#else
  // gas giant: turbulent bands and a long-lived storm
  float w = fbm(vec3(n.x * 2.0, n.y * 10.0, n.z * 2.0) + vec3(uTime * 0.006, 0.0, 0.0), 6);
  float b = n.y * 7.5 + w * 0.8;
  float band = sin(b * 3.14159) * 0.5 + 0.5;
  float band2 = sin(b * 1.7 + 1.0) * 0.5 + 0.5;
  albedo = mix(uC0, uC1, band);
  albedo = mix(albedo, uC2, band2 * 0.45);
  albedo = mix(albedo, uC3, smoothstep(0.72, 1.0, abs(n.y)) * 0.6);
  vec3 sc = normalize(vec3(0.62, -0.3, 0.72));
  float sd = length((n - sc) * vec3(1.0, 2.4, 1.0)) + fbm(n * 14.0, 3) * 0.03;
  albedo = mix(albedo, uC4, smoothstep(0.2, 0.09, sd));
#endif
#endif

  float mu0 = max(dot(N, L), 0.0);
#if PTYPE == 4
  // airless and dusty: lunar-Lambert, so a full moon looks flat instead of shaded like a ball
  float muV = max(dot(N, V), 1e-3);
  float lit = mix(mu0, 2.0 * mu0 / (mu0 + muV), 0.7) * smoothstep(-0.02, 0.02, ndl);
#elif PTYPE == 6
  // no ground, only cloud decks: a soft terminator and a darker limb
  float lit = clamp((ndl + 0.04) / 1.04, 0.0, 1.0) * mix(0.62, 1.0, sqrt(max(dot(Ng, V), 0.0)));
#else
  float lit = clamp((dot(N, L) + 0.02) / 1.02, 0.0, 1.0) * smoothstep(-0.05, 0.02, ndl);
#endif
  // sunlight reddened by the air it crosses on the way down
  vec3 sun = uSunColor * exp(-uTau / (max(ndl, 0.0) + 0.04));
  float shade = eclipse(vWorldPos, L, length(uSunPos - vWorldPos));
#ifdef USE_RING_SHADOW
  shade *= ringShadow(vWorldPos, L);
#endif

#ifdef USE_CLOUDS
  // cloud shadows, displaced towards the sun by the height of the cloud deck
  mat3 tf = worldFrame(Ng);
  float coslat = max(length(n.xz), 0.05);
  float hgt = 0.012 / max(ndl, 0.12);
  vec2 cuv = vUv + vec2(-uCloudShift / 6.28318, 0.0);
  float cs = texture2D(uClouds, cuv + vec2(hgt * dot(L, tf[0]) / (6.28318 * coslat), hgt * dot(L, tf[1]) / 3.14159)).r;
  cover = texture2D(uClouds, cuv).r;
  shade *= 1.0 - cs * 0.6;
#endif
#ifdef USE_NIGHT
  // city lights on the night side, through whatever cloud is over them
  float night = texture2D(uNight, vUv).r;
  emit += vec3(1.0, 0.6, 0.28) * night * 2.4 * smoothstep(0.06, -0.14, ndl) * (1.0 - cover * 0.85);
#endif

  vec3 col = albedo * sun * lit * shade;
  vec3 H = normalize(L + V);
  float ndh = max(dot(N, H), 0.0);
#ifdef USE_MAP
  // sun glint off the sea: wind-roughened water (GGX) and its Fresnel reflectance
  float a2 = 0.022;
  float dd = ndh * ndh * (a2 - 1.0) + 1.0;
  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(H, V), 0.0), 5.0);
  float glint = a2 / (3.14159 * dd * dd) * fres / (4.0 * max(dot(N, V), 0.08)) * mu0;
  col += sun * glint * water * shade * (1.0 - cover);
  col += sun * pow(ndh, 40.0) * spec * 0.5 * shade * step(0.0, ndl);
#else
  col += uSunColor * pow(ndh, 70.0) * spec * 0.6 * step(0.0, ndl) * shade;
#endif
  // starlight and light from other worlds: barely anything
  col += albedo * 0.004;
  col += emit;
  col = mix(col, uVeil.rgb, uVeil.a);
  gl_FragColor = vec4(col, 1.0);
}
`

// thin haze over the disc, brightest at the limb on the day side (phones: no scattering)
const hazeFragment = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uSunPos;
uniform float uStrength;
uniform vec4 uVeil;
varying vec3 vWorldN;
varying vec3 vWorldPos;
void main() {
  vec3 N = normalize(vWorldN);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSunPos - vWorldPos);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 2.6);
  float lit = smoothstep(-0.3, 0.45, dot(N, L));
  gl_FragColor = vec4(uColor * fres * lit * uStrength * (1.0 - uVeil.a), 1.0);
}
`

// glow beyond the limb, drawn on the inside of a larger shell (phones)
const haloVertex = /* glsl */ `
varying vec3 vWorldN;
varying vec3 vWorldPos;
void main() {
  vWorldN = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

const haloFragment = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uSunPos;
uniform float uStrength;
uniform float uLimb;
uniform vec4 uVeil;
varying vec3 vWorldN;
varying vec3 vWorldPos;
void main() {
  vec3 V = normalize(cameraPosition - vWorldPos);
  float edge = clamp(-dot(normalize(vWorldN), V) / uLimb, 0.0, 1.0);
  float a = pow(edge, 3.0);
  vec3 L = normalize(uSunPos - vWorldPos);
  float lit = smoothstep(-0.35, 0.5, dot(normalize(vWorldN), L));
  gl_FragColor = vec4(uColor * a * lit * uStrength * (1.0 - uVeil.a), 1.0);
}
`

const cloudFragment = /* glsl */ `
uniform vec3 uSunPos;
uniform vec3 uSunColor;
uniform float uTime;
uniform vec3 uSeed;
uniform vec4 uVeil;
uniform vec3 uTau;
#ifdef USE_MAP
uniform sampler2D uMap;
#endif
varying vec3 vObjN;
varying vec3 vWorldN;
varying vec3 vWorldPos;
varying vec2 vUv;
${GLSL_NOISE}
${shadowGlsl}
void main() {
  vec3 n = normalize(vObjN);
#ifdef USE_MAP
  float a = clamp(texture2D(uMap, vUv).r * 1.08 - 0.03, 0.0, 1.0);
#else
  vec3 p = n * 2.6 + uSeed * 1.7;
  // swirl the clouds a little with a warped domain
  p += vec3(fbm(p * 0.8, 3), fbm(p * 0.8 + 5.0, 3), 0.0) * 0.6;
  float c = fbm(p, 6) * 0.5 + 0.5;
  float a = smoothstep(0.5, 0.78, c) * (1.0 - smoothstep(0.85, 0.98, abs(n.y)) * 0.6);
#endif
  vec3 N = normalize(vWorldN);
  vec3 L = normalize(uSunPos - vWorldPos);
  float ndl = dot(N, L);
  float lit = clamp((ndl + 0.05) / 1.05, 0.0, 1.0);
  // cloud tops sit above most of the air, so their light is less reddened
  vec3 sun = uSunColor * exp(-uTau * 0.5 / (max(ndl, 0.0) + 0.04));
  vec3 col = sun * lit * eclipse(vWorldPos, L, length(uSunPos - vWorldPos)) * 1.02 + vec3(0.006);
  col = mix(col, uVeil.rgb, uVeil.a);
  gl_FragColor = vec4(col, a * 0.95);
}
`

function paletteUniforms(type) {
  const p = TYPES[type].palette.map(c => new THREE.Color(c))
  return {
    uC0: { value: p[0] }, uC1: { value: p[1] }, uC2: { value: p[2] },
    uC3: { value: p[3] }, uC4: { value: p[4] }, uC5: { value: p[5] },
  }
}

// Shared by every material on a body, so one write per frame updates them all.
function sharedUniforms(seed, type) {
  return {
    uSunPos: { value: new THREE.Vector3() },
    uSunColor: { value: SUN_COLOR },
    uTime: { value: 0 },
    uSeed: { value: new THREE.Vector3(seed * 1.37, seed * 2.11, seed * 0.73) },
    uVeil: { value: new THREE.Vector4(0, 0, 0, 0) },
    uTau: { value: airTau(type) },
    uSunRadius: { value: STAR.radius },
    uOccluders: { value: Array.from({ length: MAX_OCCLUDERS }, () => new THREE.Vector4()) },
  }
}

function planetMaterial(type, shared) {
  return new THREE.ShaderMaterial({
    defines: { PTYPE: TYPE_ID[type] },
    uniforms: { ...shared, ...paletteUniforms(type), uMap: { value: null }, uGain: { value: 1 } },
    vertexShader: planetVertex,
    fragmentShader: planetFragment,
  })
}

// Switches a body's material to its real maps (see spaceAssets.js).
function applyMaps(material, maps, gain = 1) {
  if (!maps?.map) return
  material.defines.USE_MAP = ''
  material.uniforms.uMap.value = maps.map
  material.uniforms.uGain.value = gain
  for (const [key, define] of [['night', 'USE_NIGHT'], ['normal', 'USE_NORMAL']]) {
    if (!maps[key]) continue
    material.defines[define] = ''
    material.uniforms['u' + key[0].toUpperCase() + key.slice(1)] = { value: maps[key] }
  }
  material.needsUpdate = true
}

// What its moons look like: a gas giant's are a volcanic, an icy and a cratered one; a rocky
// world's are cratered rock, darker than our Moon.
function moonType(body, i) {
  if (body.type === 'gas') return ['volcanic', 'ice', 'moon'][i % 3]
  return i % 2 ? 'mars' : 'moon'
}

// Builds a world as seen from space: surface, clouds, atmosphere, rings and moons.
// `detail` scales the sphere tessellation; `moons: false` leaves them out (the view from another
// world); `air: 'scatter'` marches light through its atmosphere, 'glow' fakes it cheaply (phones).
export function createPlanet(body, { detail = 1, moons = true, air = 'scatter' } = {}) {
  const type = TYPES[body.type]
  const shared = sharedUniforms(body.seed, body.type)
  const group = new THREE.Group()
  const r = body.radius
  const seg = Math.round(96 * detail)
  const sphere = (radius) => new THREE.SphereGeometry(radius, seg, Math.round(seg * 0.66))

  const surface = new THREE.Mesh(sphere(r), planetMaterial(body.type, shared))
  // axial tilt, then spin about the tilted axis
  surface.rotation.order = 'ZYX'
  surface.rotation.z = 0.2
  group.add(surface)

  let clouds = null
  if (body.clouds) {
    clouds = new THREE.Mesh(
      sphere(r * 1.012),
      new THREE.ShaderMaterial({
        uniforms: { ...shared, uMap: { value: null } },
        vertexShader: planetVertex,
        fragmentShader: cloudFragment,
        transparent: true,
        depthWrite: false,
      })
    )
    clouds.rotation.order = 'ZYX'
    clouds.rotation.z = 0.2
    group.add(clouds)
  }

  let atmosphere = null
  if (type.atmosphere && air === 'scatter' && AIR[body.type]) {
    atmosphere = createAir(body.type, r, shared)
    group.add(atmosphere.mesh)
  } else if (type.atmosphere) {
    const color = new THREE.Color(type.atmosphere.color)
    const haze = new THREE.Mesh(
      sphere(r * 1.018),
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: color }, uStrength: { value: type.atmosphere.strength * 1.3 }, uSunPos: shared.uSunPos, uVeil: shared.uVeil },
        vertexShader: planetVertex,
        fragmentShader: hazeFragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    )
    const k = 1.16
    const halo = new THREE.Mesh(
      sphere(r * k),
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: color },
          uStrength: { value: type.atmosphere.strength * 1.6 },
          uLimb: { value: Math.sqrt(1 - 1 / (k * k)) },
          uSunPos: shared.uSunPos,
          uVeil: shared.uVeil,
        },
        vertexShader: haloVertex,
        fragmentShader: haloFragment,
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    )
    group.add(haze, halo)
  }

  let ring = null
  if (body.ring) {
    ring = createRing({ body, planetR: r, inner: r * body.ring.inner, outer: r * body.ring.outer, shared })
    group.add(ring)
    // and the ring's shadow across the globe
    const m = surface.material
    m.defines.USE_RING_SHADOW = ''
    Object.assign(m.uniforms, {
      uRingProfile: { value: ringShadowProfile() },
      uRingNormal: { value: new THREE.Vector3() },
      uCenter: { value: new THREE.Vector3() },
      uRingSpan: { value: new THREE.Vector2() },
    })
  }

  const moonList = []
  if (moons && body.moons) {
    for (let i = 0; i < body.moons; i++) {
      const mr = r * (body.type === 'gas' ? 0.12 + i * 0.05 : 0.18 + i * 0.06)
      const mt = moonType(body, i)
      const mShared = sharedUniforms(body.seed + 100 + i, 'moon')
      mShared.uSunPos = shared.uSunPos
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(mr, 48, 32), planetMaterial(mt, mShared))
      group.add(mesh)
      moonList.push({
        mesh,
        type: mt,
        radius: mr,
        shared: mShared,
        dist: r * (2.2 + i * 1.1),
        speed: 0.18 / (1 + i * 0.8),
        phase: i * 2.1 + body.seed,
        tilt: 0.15 + i * 0.12,
      })
    }
  }

  function setMaps(maps) {
    applyMaps(surface.material, maps?.[body.type])
    if (clouds && maps?.[body.type]?.clouds) {
      clouds.material.defines.USE_MAP = ''
      clouds.material.uniforms.uMap.value = maps[body.type].clouds
      clouds.material.needsUpdate = true
      surface.material.defines.USE_CLOUDS = ''
      surface.material.uniforms.uClouds = { value: maps[body.type].clouds }
      surface.material.uniforms.uCloudShift = { value: 0 }
    }
    // a gas giant's moons are the real ones' maps; a rocky world's are our Moon's, darkened
    for (const m of moonList) applyMaps(m.mesh.material, maps?.[m.type], body.type === 'gas' ? 1 : 0.55)
  }
  if (loadedMaps) setMaps(loadedMaps)

  const worldPos = new THREE.Vector3()
  const worldScale = new THREE.Vector3()
  const tmp = new THREE.Vector3()
  const occ = shared.uOccluders.value

  return {
    body,
    group,
    surface,
    radius: r,
    shared,
    setMaps,
    // sunPos: world position of the light; veil: sky colour and amount to wash the body out by
    update(t, dt, sunPos, veil, camera) {
      group.getWorldPosition(worldPos)
      group.getWorldScale(worldScale)
      const scale = worldScale.x
      shared.uSunPos.value.copy(sunPos)
      shared.uTime.value = t
      if (veil) shared.uVeil.value.copy(veil)
      surface.rotation.y += dt * (body.spin ?? 0.02)
      if (clouds) {
        clouds.rotation.y += dt * ((body.spin ?? 0.02) * 1.35)
        if (surface.material.uniforms.uCloudShift) surface.material.uniforms.uCloudShift.value = clouds.rotation.y - surface.rotation.y
      }
      if (ring) {
        ring.material.uniforms.uPlanetPos.value.copy(worldPos)
        ring.material.uniforms.uPlanetR.value = r * scale
        const u = surface.material.uniforms
        u.uCenter.value.copy(worldPos)
        u.uRingNormal.value.set(0, 0, 1).transformDirection(ring.matrixWorld)
        u.uRingSpan.value.set(r * body.ring.inner * scale, r * body.ring.outer * scale)
      }
      if (atmosphere && camera) atmosphere.update(camera)
      for (let i = 0; i < MAX_OCCLUDERS; i++) occ[i].w = 0
      moonList.forEach((m, i) => {
        const a = m.phase + t * m.speed
        m.mesh.position.set(Math.cos(a) * m.dist, Math.sin(a) * m.dist * m.tilt, Math.sin(a) * m.dist)
        m.mesh.rotation.y = a
        m.shared.uTime.value = t
        if (veil) m.shared.uVeil.value.copy(veil)
        // moons eclipse the planet, and the planet eclipses them
        tmp.copy(m.mesh.position).multiplyScalar(scale).add(worldPos)
        if (i < MAX_OCCLUDERS) occ[i].set(tmp.x, tmp.y, tmp.z, m.radius * scale)
        m.shared.uOccluders.value[0].set(worldPos.x, worldPos.y, worldPos.z, r * scale)
      })
    },
  }
}
