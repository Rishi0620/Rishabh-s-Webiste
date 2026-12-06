import * as THREE from 'three'
import { AIR } from './air'
import { GLSL_NOISE } from './noise'

// ── The sky from the ground ───────────────────────────────────────────────────
// Single scattering, marched per pixel through an Earth-sized atmosphere made of the world's own air
// (air.js, the same air you see from orbit): the blue of Rayleigh scattering, the pale dust glow
// round the sun, a reddened low sun, the planet's shadow rising at dusk and a deck of clouds lit
// from the sun's side. The worlds are only ~60 m across, so their real horizon is ~12° below eye
// level; directions are stretched so that horizon is the sky's horizon too.
//
// The same shader, baked into a small cube map, lights the scene (reflections and ambient light)
// and tells the haze in post.js what colour distant ground fades into.

const RP = 6360e3
const RA = 6440e3
const HR = 8000
const HM = 1200
const CLOUD_ALT = 2200
// brightness of the sky relative to the sunlight the scene is lit with
const SKY_GAIN = 1.3

// what floats in each world's air: cover (0 clear to 1 overcast), tint of the cloud matter, and
// per-channel Mie asymmetry where dust makes the sky round the sun a different colour (Mars: blue)
const SKY = {
  ocean: { cover: 0.42, tint: [1, 1, 1] },
  mars: { cover: 0.06, tint: [1, 0.92, 0.84], g: [0.6, 0.66, 0.74] },
  volcanic: { cover: 0.38, tint: [0.42, 0.36, 0.33], g: [0.62, 0.62, 0.62] },
  ice: { cover: 0.18, tint: [0.96, 0.98, 1] },
  desert: { cover: 0.14, tint: [1, 0.97, 0.93], g: [0.68, 0.68, 0.68] },
}

const skyVertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const skyFragment = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uUp;
uniform vec3 uBetaR;
uniform vec3 uBetaM;
uniform vec3 uMieAlbedo;
uniform vec3 uG;
uniform vec3 uSunE;
uniform float uSinDip;
uniform float uCover;
uniform vec3 uCloudTint;
uniform float uTime;
uniform float uSunDisc;
uniform float uEnv;
uniform vec3 uGround;
uniform samplerCube uNebula;
varying vec3 vDir;

const float RP = ${RP.toFixed(1)};
const float RA = ${RA.toFixed(1)};
const float HR = ${HR.toFixed(1)};
const float HM = ${HM.toFixed(1)};
const float PI = 3.14159265;

${GLSL_NOISE}

// far intersection with a sphere round the origin, or -1
float rayOut(vec3 o, vec3 d, float r) {
  float b = dot(o, d);
  float h = b * b - dot(o, o) + r * r;
  return h < 0.0 ? -1.0 : -b + sqrt(h);
}
bool hitsGround(vec3 o, vec3 d) {
  float b = dot(o, d);
  return b < 0.0 && b * b - dot(o, o) + RP * RP > 0.0;
}
vec2 density(vec3 p) {
  float h = max(length(p) - RP, 0.0);
  return vec2(exp(-h / HR), exp(-h / HM));
}
// Chapman's grazing-incidence function (Schüler's approximation): the optical depth of an
// exponential atmosphere along a ray, in scale heights. X = RP / H, h = altitude / H.
// Within 14% of a fine march at any angle; the 6-step march it replaces missed the low haze.
float chapman(float X, float h, float mu) {
  float c = 1.2533 * sqrt(X + h);
  if (mu >= 0.0) return c / ((c - 1.0) * mu + 1.0) * exp(-h);
  float x0 = sqrt(1.0 - mu * mu) * (X + h);
  float c0 = 1.2533 * sqrt(x0);
  return 2.0 * c0 * exp(min(X - x0, 80.0)) - c / ((c - 1.0) * (-mu) + 1.0) * exp(-h);
}
// optical depth (Rayleigh, Mie) from p to space towards the sun; the planet's shadow is opaque
vec2 sunDepth(vec3 p, vec3 L) {
  if (hitsGround(p, L)) return vec2(1e7);
  float r = length(p);
  float mu = dot(p, L) / r;
  float h = max(r - RP, 0.0);
  return min(vec2(HR * chapman(RP / HR, h / HR, mu), HM * chapman(RP / HM, h / HM, mu)), vec2(1e7));
}
// the small world's horizon becomes the big atmosphere's horizon
vec3 stretch(vec3 d) {
  float mu = dot(d, uUp);
  float m = clamp((mu + uSinDip) / (1.0 + uSinDip), 0.0, 1.0);
  vec3 side = d - uUp * mu;
  side = dot(side, side) > 1e-10 ? normalize(side) : normalize(cross(uUp, vec3(0.31, 0.12, 0.94)));
  return uUp * m + side * sqrt(1.0 - m * m);
}
float phaseR(float c) { return 3.0 / (16.0 * PI) * (1.0 + c * c); }
vec3 phaseM(float c, vec3 g) {
  vec3 g2 = g * g;
  return 3.0 / (8.0 * PI) * (1.0 - g2) * (1.0 + c * c) / ((2.0 + g2) * pow(1.0 + g2 - 2.0 * g * c, vec3(1.5)));
}

void main() {
  vec3 d = normalize(vDir);
  float below = dot(d, uUp) + uSinDip;
  // the cube map that lights the scene sees ground below the horizon, not more sky
  if (uEnv > 0.5 && below < 0.0) {
    gl_FragColor = vec4(uGround, 1.0);
    return;
  }
  vec3 v = stretch(d);
  vec3 L = stretch(uSunDir);
  vec3 o = uUp * (RP + 2.0);

  float tMax = rayOut(o, v, RA);
  vec3 sumR = vec3(0.0);
  vec3 sumM = vec3(0.0);
  vec2 od = vec2(0.0);
  float prev = 0.0;
  for (int i = 0; i < 16; i++) {
    // steps bunch up low down, where the air is thickest
    float t = tMax * pow((float(i) + 1.0) / 16.0, 2.2);
    float ds = t - prev;
    vec3 p = o + v * (prev + ds * 0.5);
    prev = t;
    vec2 dens = density(p) * ds;
    od += dens * 0.5;
    vec2 ld = sunDepth(p, L);
    vec3 T = exp(-(uBetaR * (od.x + ld.x) + uBetaM * (od.y + ld.y)));
    od += dens * 0.5;
    sumR += dens.x * T;
    sumM += dens.y * T;
  }
  float c = dot(v, L);
  vec3 scatR = sumR * uBetaR;
  vec3 scatM = sumM * uBetaM * uMieAlbedo;
  vec3 sky = uSunE * (scatR * phaseR(c) + scatM * phaseM(c, uG));
  // light scattered more than once: a soft fill that keeps the dusty skies from going grey
  sky += uSunE * (scatR + scatM) * 0.05;
  sky *= ${SKY_GAIN.toFixed(2)};
  vec3 Tview = exp(-(uBetaR * od.x + uBetaM * od.y));

  // a deck of cumulus, lit by the sun through the air above and the sky round it
  if (uCover > 0.0) {
    float tc = rayOut(o, v, RP + ${CLOUD_ALT.toFixed(1)});
    vec3 hc = o + v * tc;
    vec3 flat0 = (hc - o) - uUp * dot(hc - o, uUp);
    vec3 q = flat0 * 1.4e-4 + uUp * 9.0 + vec3(uTime * 0.012, 0.0, uTime * 0.005);
    float shape = fbm(q, 5) * 0.5 + 0.5;
    float detail = fbm(q * 3.3 + 11.0, 3) * 0.5 + 0.5;
    float n = shape * 0.82 + detail * 0.18;
    float cover = smoothstep(1.0 - uCover - 0.05, 1.0 - uCover + 0.22, n);
    // thin with distance, like real cloud decks seen edge-on
    float far = smoothstep(0.0, 0.08, dot(v, uUp));
    float alpha = cover * mix(0.55, 1.0, far);
    vec2 ldc = sunDepth(hc, L);
    vec3 sunAtCloud = uSunE * exp(-(uBetaR * ldc.x + uBetaM * ldc.y));
    float thick = smoothstep(0.0, 1.0, cover) * mix(0.6, 1.0, detail);
    float fwd = pow(max(c, 0.0), 8.0);
    // bright tops, a darker underside, and a silver edge on the thin parts nearest the sun
    vec3 lit = sunAtCloud * (0.16 + 0.22 * (1.0 - thick) + 1.4 * fwd * (1.0 - thick * 0.85));
    lit += sky * 0.55 / ${SKY_GAIN.toFixed(2)} + uSunE * 0.012;
    lit *= uCloudTint * ${SKY_GAIN.toFixed(2)};
    vec3 Tc = exp(-(uBetaR * od.x * 0.25 + uBetaM * od.y * 0.8));
    sky = mix(sky, lit * Tc + sky * (1.0 - Tc), alpha);
    Tview *= 1.0 - alpha;
  }

  // highlight roll-off, as a camera's would: the glow round a low sun stays bright without
  // flooding the frame with bloom; only the disc itself is far brighter
  float peak = max(max(sky.r, sky.g), sky.b);
  if (peak > 0.8) sky *= (0.8 + (peak - 0.8) / (1.0 + (peak - 0.8) / 0.7)) / peak;

  // the sun's disc, limb-darkened and seen through the air
  float mu = dot(d, uSunDir);
  float disc = smoothstep(0.999958, 0.999972, mu);
  float limb = sqrt(max(0.0, 1.0 - (1.0 - mu) / (1.0 - 0.999958)));
  sky += uSunE * Tview * disc * (0.4 + 0.6 * limb) * 60.0 * uSunDisc;

  // the stars, where the sky is dark enough to see them
  float lum = dot(sky, vec3(0.2126, 0.7152, 0.0722));
  sky += textureCube(uNebula, d).rgb * 1.5 * (1.0 - smoothstep(0.0, 0.04, lum)) * (1.0 - uEnv);
  gl_FragColor = vec4(sky, 1.0);
}
`

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

// Mie extinction a beam loses, forward peak kept in it (as in air.js)
const mieLoss = (a) => a.tauM.map((t, i) => t * (1 - a.ssa[i] * a.g * a.g))

export function createSurfaceSky({ type, sunDir, up, R, nebula, renderer, groundColor }) {
  const a = AIR[type]
  const look = SKY[type] ?? { cover: 0, tint: [1, 1, 1] }
  const zero = [0, 0, 0]
  const g = look.g ?? (a ? [a.g, a.g, a.g] : [0, 0, 0])
  const uniforms = {
    uSunDir: { value: sunDir.clone() },
    uUp: { value: up.clone() },
    uBetaR: { value: new THREE.Vector3(...(a ? a.tauR : zero)).divideScalar(HR) },
    uBetaM: { value: new THREE.Vector3(...(a ? a.tauM : zero)).divideScalar(HM) },
    uMieAlbedo: { value: new THREE.Vector3(...(a ? a.ssa : zero)) },
    uG: { value: new THREE.Vector3(...g) },
    uSunE: { value: new THREE.Vector3(3.1, 3.05, 2.95) },
    // the horizon dip of a world of radius R seen from eye height
    uSinDip: { value: Math.sin(Math.acos(R / (R + 1.7))) },
    uCover: { value: look.cover },
    uCloudTint: { value: new THREE.Vector3(...look.tint) },
    uTime: { value: 0 },
    uSunDisc: { value: 1 },
    uEnv: { value: 0 },
    uGround: { value: new THREE.Color() },
    uNebula: { value: nebula.texture },
  }
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: skyVertex,
    fragmentShader: skyFragment,
    side: THREE.BackSide,
    depthWrite: false,
  })
  const dome = new THREE.Mesh(new THREE.SphereGeometry(2400, 64, 32), material)
  dome.frustumCulled = false

  // the sky, without its sun, in a cube map: lighting for the scene and the colour of the haze
  const envUniforms = { ...uniforms, uUp: { value: up.clone() }, uSunDisc: { value: 0 }, uEnv: { value: 1 } }
  const envScene = new THREE.Scene()
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16),
    new THREE.ShaderMaterial({ uniforms: envUniforms, vertexShader: skyVertex, fragmentShader: skyFragment, side: THREE.BackSide, depthWrite: false })))
  const cube = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType, generateMipmaps: false })
  const cubeCamera = new THREE.CubeCamera(1, 1000, cube)
  const pmrem = new THREE.PMREMGenerator(renderer)
  let env = null
  const baked = new THREE.Vector3(2, 0, 0)
  const sunColor = new THREE.Color()

  // sunlight at the ground after crossing the air: the same march the shader makes, on the CPU
  const loss = a ? mieLoss(a) : zero
  function sunTransmittance(sunH, out) {
    const dip = uniforms.uSinDip.value
    const m = Math.min(1, Math.max(0, (sunH + dip) / (1 + dip)))
    // the sun sets when it crosses the small world's own horizon
    const up = smooth(0, 0.03, m)
    if (!a || up === 0) return out.setRGB(up, up, up)
    // optical depth along a slanted path, from the zenith depth (Kasten and Young's air mass)
    const z = Math.acos(m) * 180 / Math.PI
    const air = 1 / (m + 0.50572 * Math.pow(Math.max(96.07995 - z, 0.5), -1.6364))
    const airM = 1 / (m + 0.15 * Math.pow(Math.max(93.885 - z, 0.5), -1.253))
    return out.setRGB(...[0, 1, 2].map(i => up * Math.exp(-(a.tauR[i] * air + loss[i] * airM))))
  }

  function bake(upNow, groundTint) {
    envUniforms.uUp.value.copy(upNow)
    envUniforms.uGround.value.copy(groundTint)
    cubeCamera.update(renderer, envScene)
    const next = pmrem.fromCubemap(cube.texture)
    env?.dispose()
    env = next
    baked.copy(upNow)
    return env.texture
  }

  return {
    dome,
    cube: cube.texture,
    uniforms,
    sunTransmittance,
    // re-light the scene once the walker has gone far enough round the world to change the sky
    environment(upNow, groundTint) {
      if (env && baked.dot(upNow) > Math.cos(0.07)) return null
      return bake(upNow, groundTint)
    },
    update(t, upNow) {
      uniforms.uTime.value = t
      uniforms.uUp.value.copy(upNow)
      envUniforms.uTime.value = t
    },
    sunColor(sunH) { return sunTransmittance(sunH, sunColor) },
    dayLight: (sunH) => smooth(-uniforms.uSinDip.value - 0.12, -uniforms.uSinDip.value + 0.15, sunH),
    dispose() {
      dome.geometry.dispose()
      material.dispose()
      envScene.traverse(o => { o.geometry?.dispose(); o.material?.dispose() })
      cube.dispose()
      env?.dispose()
      pmrem.dispose()
    },
  }
}
