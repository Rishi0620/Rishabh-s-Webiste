import * as THREE from 'three'
import { GLSL_NOISE } from './noise'
import { TYPES } from '../data/system'

// ── Planets, moons and the star ───────────────────────────────────────────────
// Every surface is shaded procedurally from 3D noise on the sphere, so there are no textures to
// load and no seams. Lighting comes from uSunPos, which in the star system is the star itself and
// on a planet's surface is a point far away in the sun's direction.

const TYPE_ID = { ocean: 0, mars: 1, volcanic: 2, ice: 3, moon: 4, desert: 5, gas: 6 }

export const SUN_COLOR = new THREE.Color(1.0, 0.95, 0.88)

const planetVertex = /* glsl */ `
varying vec3 vObjN;
varying vec3 vWorldN;
varying vec3 vWorldPos;
void main() {
  vObjN = normal;
  vWorldN = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

const planetFragment = /* glsl */ `
uniform vec3 uSunPos;
uniform vec3 uSunColor;
uniform float uTime;
uniform vec3 uSeed;
uniform vec4 uVeil;
uniform vec3 uC0, uC1, uC2, uC3, uC4, uC5;
varying vec3 vObjN;
varying vec3 vWorldN;
varying vec3 vWorldPos;
${GLSL_NOISE}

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

void main() {
  vec3 n = normalize(vObjN);
  vec3 p = n + uSeed;
  vec3 N = normalize(vWorldN);
  vec3 L = normalize(uSunPos - vWorldPos);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndl = dot(N, L);
  float lit = clamp((ndl + 0.03) / 1.03, 0.0, 1.0);
  vec3 albedo;
  vec3 emit = vec3(0.0);
  float spec = 0.0;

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

  vec3 col = albedo * uSunColor * lit;
  vec3 H = normalize(L + V);
  col += uSunColor * pow(max(dot(N, H), 0.0), 70.0) * spec * 0.6 * step(0.0, ndl);
  col += albedo * 0.01;
  col += emit;
  col = mix(col, uVeil.rgb, uVeil.a);
  gl_FragColor = vec4(col, 1.0);
}
`

// thin haze over the disc, brightest at the limb on the day side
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

// glow beyond the limb, drawn on the inside of a larger shell
const haloVertex = /* glsl */ `
varying vec3 vViewN;
varying vec3 vWorldN;
varying vec3 vWorldPos;
void main() {
  vViewN = normalize(normalMatrix * normal);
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
varying vec3 vViewN;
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
varying vec3 vObjN;
varying vec3 vWorldN;
varying vec3 vWorldPos;
${GLSL_NOISE}
void main() {
  vec3 n = normalize(vObjN);
  vec3 p = n * 2.6 + uSeed * 1.7;
  // swirl the clouds a little with a warped domain
  p += vec3(fbm(p * 0.8, 3), fbm(p * 0.8 + 5.0, 3), 0.0) * 0.6;
  float c = fbm(p, 6) * 0.5 + 0.5;
  float a = smoothstep(0.5, 0.78, c) * (1.0 - smoothstep(0.85, 0.98, abs(n.y)) * 0.6);
  vec3 N = normalize(vWorldN);
  vec3 L = normalize(uSunPos - vWorldPos);
  float lit = clamp((dot(N, L) + 0.05) / 1.05, 0.0, 1.0);
  vec3 col = uSunColor * lit * 1.05 + vec3(0.01);
  col = mix(col, uVeil.rgb, uVeil.a);
  gl_FragColor = vec4(col, a * 0.92);
}
`

const ringVertex = /* glsl */ `
varying vec3 vLocal;
varying vec3 vWorldPos;
void main() {
  vLocal = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

const ringFragment = /* glsl */ `
uniform float uInner;
uniform float uOuter;
uniform vec3 uPlanetPos;
uniform float uPlanetR;
uniform vec3 uSunPos;
uniform vec3 uSunColor;
uniform vec3 uC0, uC1;
uniform vec4 uVeil;
varying vec3 vLocal;
varying vec3 vWorldPos;
${GLSL_NOISE}
void main() {
  float r = (length(vLocal.xy) - uInner) / (uOuter - uInner);
  if (r < 0.0 || r > 1.0) discard;
  float bands = snoise(vec3(r * 34.0, 0.5, 0.0)) * 0.5 + 0.5;
  float fine = snoise(vec3(r * 150.0, 3.0, 0.0)) * 0.5 + 0.5;
  float gap = smoothstep(0.018, 0.0, abs(r - 0.63)) + smoothstep(0.008, 0.0, abs(r - 0.86)) * 0.7;
  float a = (0.3 + 0.7 * bands) * (0.55 + 0.45 * fine)
          * smoothstep(0.0, 0.05, r) * smoothstep(1.0, 0.88, r) * (1.0 - clamp(gap, 0.0, 1.0) * 0.95);
  vec3 col = mix(uC0, uC1, bands * 0.8 + fine * 0.2);
  // the planet's shadow falls across the rings
  vec3 L = normalize(uSunPos - vWorldPos);
  vec3 oc = vWorldPos - uPlanetPos;
  float b = dot(oc, L);
  float h = b * b - (dot(oc, oc) - uPlanetR * uPlanetR);
  float shadow = (h > 0.0 && b < 0.0) ? 0.06 : 1.0;
  col = col * uSunColor * shadow * 0.95;
  col = mix(col, uVeil.rgb, uVeil.a);
  gl_FragColor = vec4(col, a * 0.88);
}
`

const sunFragment = /* glsl */ `
uniform float uTime;
varying vec3 vObjN;
varying vec3 vWorldN;
varying vec3 vWorldPos;
${GLSL_NOISE}
void main() {
  vec3 n = normalize(vObjN);
  float t = uTime * 0.025;
  float cells = fbm(n * 5.0 + vec3(0.0, t, t * 0.6), 6);
  float granules = snoise(n * 34.0 + vec3(t * 4.0));
  float spots = smoothstep(0.42, 0.58, fbm(n * 2.2 + vec3(t * 0.3), 4));
  vec3 hot = vec3(3.0, 2.2, 1.25);
  vec3 cool = vec3(1.7, 0.72, 0.2);
  vec3 col = mix(cool, hot, smoothstep(-0.45, 0.55, cells + granules * 0.18));
  col *= 1.0 - spots * 0.55;
  vec3 V = normalize(cameraPosition - vWorldPos);
  float mu = max(dot(normalize(vWorldN), V), 0.0);
  col *= 0.42 + 0.58 * pow(mu, 0.45);
  gl_FragColor = vec4(col, 1.0);
}
`

// soft glow and streamers around the star, on a camera-facing quad
const coronaVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv * 2.0 - 1.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const coronaFragment = /* glsl */ `
uniform float uTime;
uniform float uDisc;
varying vec2 vUv;
${GLSL_NOISE}
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float ang = atan(vUv.y, vUv.x);
  vec3 dir = vec3(cos(ang), sin(ang), 0.0);
  float streak = fbm(dir * 2.4 + vec3(0.0, 0.0, uTime * 0.04), 4) * 0.5 + 0.5;
  float x = max(r - uDisc, 0.0) / (1.0 - uDisc);
  float glow = exp(-x * 8.0) * 0.55 + exp(-x * 2.6) * 0.1;
  float rays = pow(streak, 3.0) * exp(-x * 3.6) * 0.45;
  float a = (glow + rays) * smoothstep(1.0, 0.7, r);
  vec3 col = mix(vec3(1.6, 0.75, 0.25), vec3(2.2, 1.7, 1.1), exp(-x * 5.0));
  gl_FragColor = vec4(col * a, 1.0);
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
function sharedUniforms(seed) {
  return {
    uSunPos: { value: new THREE.Vector3() },
    uSunColor: { value: SUN_COLOR },
    uTime: { value: 0 },
    uSeed: { value: new THREE.Vector3(seed * 1.37, seed * 2.11, seed * 0.73) },
    uVeil: { value: new THREE.Vector4(0, 0, 0, 0) },
  }
}

function planetMaterial(type, shared) {
  return new THREE.ShaderMaterial({
    defines: { PTYPE: TYPE_ID[type] },
    uniforms: { ...shared, ...paletteUniforms(type) },
    vertexShader: planetVertex,
    fragmentShader: planetFragment,
  })
}

// Builds a world as seen from space: surface, clouds, atmosphere, rings and moons.
// `detail` scales the sphere tessellation; `moons: false` leaves them out (the view from another world).
export function createPlanet(body, { detail = 1, moons = true } = {}) {
  const type = TYPES[body.type]
  const shared = sharedUniforms(body.seed)
  const group = new THREE.Group()
  const r = body.radius
  const seg = Math.round(96 * detail)

  const surface = new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.round(seg * 0.66)), planetMaterial(body.type, shared))
  // axial tilt, then spin about the tilted axis
  surface.rotation.order = 'ZYX'
  surface.rotation.z = 0.2
  group.add(surface)

  let clouds = null
  if (body.clouds) {
    clouds = new THREE.Mesh(
      new THREE.SphereGeometry(r * 1.012, seg, Math.round(seg * 0.66)),
      new THREE.ShaderMaterial({
        uniforms: shared,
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

  if (type.atmosphere) {
    const color = new THREE.Color(type.atmosphere.color)
    const haze = new THREE.Mesh(
      new THREE.SphereGeometry(r * 1.018, seg, Math.round(seg * 0.66)),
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
      new THREE.SphereGeometry(r * k, seg, Math.round(seg * 0.66)),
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
  }

  const moonList = []
  if (moons && body.moons) {
    for (let i = 0; i < body.moons; i++) {
      const mr = r * (body.type === 'gas' ? 0.12 + i * 0.05 : 0.18 + i * 0.06)
      const mShared = sharedUniforms(body.seed + 100 + i)
      mShared.uSunPos = shared.uSunPos
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(mr, 40, 28), planetMaterial(i % 2 && body.type !== 'gas' ? 'mars' : 'moon', mShared))
      group.add(mesh)
      moonList.push({
        mesh,
        shared: mShared,
        dist: r * (2.2 + i * 1.1),
        speed: 0.18 / (1 + i * 0.8),
        phase: i * 2.1 + body.seed,
        tilt: 0.15 + i * 0.12,
      })
    }
  }

  const worldPos = new THREE.Vector3()

  return {
    body,
    group,
    surface,
    radius: r,
    shared,
    // sunPos: world position of the light; veil: sky colour and amount to wash the body out by
    update(t, dt, sunPos, veil) {
      group.getWorldPosition(worldPos)
      shared.uSunPos.value.copy(sunPos)
      shared.uTime.value = t
      if (veil) shared.uVeil.value.copy(veil)
      surface.rotation.y += dt * (body.spin ?? 0.02)
      if (clouds) clouds.rotation.y += dt * ((body.spin ?? 0.02) * 1.35)
      if (ring) ring.material.uniforms.uPlanetPos.value.copy(worldPos)
      for (const m of moonList) {
        const a = m.phase + t * m.speed
        m.mesh.position.set(Math.cos(a) * m.dist, Math.sin(a) * m.dist * m.tilt, Math.sin(a) * m.dist)
        m.mesh.rotation.y = a
        m.shared.uTime.value = t
        if (veil) m.shared.uVeil.value.copy(veil)
      }
    },
  }
}

// A ring system in the planet's equatorial plane; the planet's shadow falls across it.
export function createRing({ body, planetR, inner, outer, shared }) {
  const pal = TYPES[body.type].palette
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(inner, outer, 240, 1),
    new THREE.ShaderMaterial({
      uniforms: {
        ...shared,
        uInner: { value: inner },
        uOuter: { value: outer },
        uPlanetPos: { value: new THREE.Vector3() },
        uPlanetR: { value: planetR },
        uC0: { value: new THREE.Color(pal[2]) },
        uC1: { value: new THREE.Color(pal[5]) },
      },
      vertexShader: ringVertex,
      fragmentShader: ringFragment,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
    })
  )
  ring.rotation.x = -Math.PI / 2 + body.ring.tilt
  ring.rotation.y = 0.25
  return ring
}

export function createSun(radius) {
  const group = new THREE.Group()
  const uniforms = { uTime: { value: 0 } }
  const surface = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 96, 64),
    new THREE.ShaderMaterial({ uniforms, vertexShader: planetVertex, fragmentShader: sunFragment })
  )
  group.add(surface)

  const coronaSize = radius * 7
  const corona = new THREE.Mesh(
    new THREE.PlaneGeometry(coronaSize, coronaSize),
    new THREE.ShaderMaterial({
      uniforms: { uTime: uniforms.uTime, uDisc: { value: (radius * 0.96) / (coronaSize / 2) } },
      vertexShader: coronaVertex,
      fragmentShader: coronaFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  )
  group.add(corona)

  // lights the asteroids, which use a standard material
  const light = new THREE.PointLight(0xfff0dd, 5, 0, 0)
  group.add(light)

  return {
    group,
    surface,
    update(t, camera) {
      uniforms.uTime.value = t
      surface.rotation.y = t * 0.01
      corona.quaternion.copy(camera.quaternion)
    },
  }
}
