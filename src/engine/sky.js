import * as THREE from 'three'
import { GLSL_NOISE, mulberry32 } from './noise'

// ── Deep sky ──────────────────────────────────────────────────────────────────
// The Milky Way and nebulae are expensive to shade, so they are rendered once into a cube map at
// start-up and used as the background. Stars are real points on top, so they stay pin-sharp.

// normal of the galactic plane: the band crosses the default view on a diagonal
export const GALAXY_NORMAL = new THREE.Vector3(0.32, 0.88, -0.35).normalize()
// where the bright core of the galaxy sits along the band
const CORE_DIR = new THREE.Vector3().crossVectors(GALAXY_NORMAL, new THREE.Vector3(0.2, 0.1, 1.0)).normalize()
// Galactic coordinates (x toward the centre, z toward the north galactic pole) to the scene, so the
// real sky lines up with the procedural one it replaces.
export const GALACTIC_TO_SCENE = new THREE.Matrix3().set(
  CORE_DIR.x, GALAXY_NORMAL.y * CORE_DIR.z - GALAXY_NORMAL.z * CORE_DIR.y, GALAXY_NORMAL.x,
  CORE_DIR.y, GALAXY_NORMAL.z * CORE_DIR.x - GALAXY_NORMAL.x * CORE_DIR.z, GALAXY_NORMAL.y,
  CORE_DIR.z, GALAXY_NORMAL.x * CORE_DIR.y - GALAXY_NORMAL.y * CORE_DIR.x, GALAXY_NORMAL.z,
)

const nebulaVertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const nebulaFragment = /* glsl */ `
uniform vec3 uGalaxy;
varying vec3 vDir;
${GLSL_NOISE}
void main() {
  vec3 d = normalize(vDir);
  float lat = dot(d, uGalaxy);
  float band = exp(-lat * lat / 0.022);
  float halo = exp(-lat * lat / 0.16);

  // the bright core of the galaxy sits in one direction along the band (CORE_DIR)
  vec3 coreDir = normalize(cross(uGalaxy, vec3(0.2, 0.1, 1.0)));
  float core = pow(max(dot(d, coreDir), 0.0), 5.0);

  float clouds = fbm(d * 3.2, 6) * 0.5 + 0.5;
  float grain = fbm(d * 11.0 + 4.0, 4) * 0.5 + 0.5;
  // dark dust lanes cutting along the middle of the band
  float dust = smoothstep(0.48, 0.72, fbm(d * vec3(5.0, 5.0, 5.0) + vec3(2.0, 7.0, 1.0), 5) * 0.5 + 0.5 + (0.06 - abs(lat)) * 2.2);

  vec3 warm = vec3(1.0, 0.8, 0.6);
  vec3 cool = vec3(0.58, 0.68, 1.0);
  vec3 milky = mix(cool, warm, clamp(core * 1.4 + 0.15, 0.0, 1.0));
  vec3 col = milky * band * (0.25 + 0.75 * clouds * grain) * (0.09 + core * 0.42);
  col += milky * halo * 0.018 * (0.6 + 0.4 * clouds);
  col *= 1.0 - dust * 0.88 * band;

  // faint emission and reflection nebulae away from the band
  float n1 = smoothstep(0.58, 0.95, fbm(d * 1.7 + vec3(11.0, 2.0, 5.0), 6) * 0.5 + 0.5);
  float n2 = smoothstep(0.62, 1.0, fbm(d * 2.3 + vec3(-7.0, 3.0, 5.0), 6) * 0.5 + 0.5);
  float wisps = fbm(d * 6.0 + 9.0, 4) * 0.5 + 0.5;
  col += vec3(0.5, 0.1, 0.32) * n1 * wisps * 0.07;
  col += vec3(0.06, 0.28, 0.42) * n2 * wisps * 0.06;

  col += vec3(0.0035, 0.004, 0.0075);
  gl_FragColor = vec4(col, 1.0);
}
`

export function bakeNebula(renderer, size) {
  const target = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType })
  const scene = new THREE.Scene()
  const geometry = new THREE.SphereGeometry(10, 96, 48)
  const material = new THREE.ShaderMaterial({
    uniforms: { uGalaxy: { value: GALAXY_NORMAL } },
    vertexShader: nebulaVertex,
    fragmentShader: nebulaFragment,
    side: THREE.BackSide,
    depthWrite: false,
  })
  scene.add(new THREE.Mesh(geometry, material))
  const camera = new THREE.CubeCamera(0.1, 100, target)
  camera.update(renderer, scene)
  geometry.dispose()
  material.dispose()
  return target
}

// The real sky: NASA's Deep Star Maps 2020 (1.7 billion stars from Hipparcos, Tycho-2 and Gaia,
// in galactic coordinates) drawn into the same cube, so everything that reads it switches over.
const starMapFragment = /* glsl */ `
uniform sampler2D uMap;
uniform mat3 uToGalactic;
uniform float uExposure;
varying vec3 vDir;
void main() {
  vec3 g = normalize(uToGalactic * vDir);
  // galactic longitude runs leftwards from the centre of the map, as seen from inside the sphere
  vec2 uv = vec2(0.5 - atan(g.y, g.x) / 6.2831853, 0.5 + asin(clamp(g.z, -1.0, 1.0)) / 3.1415927);
  vec3 col = texture2D(uMap, uv).rgb * uExposure;
  gl_FragColor = vec4(col + vec3(0.0006, 0.0007, 0.001), 1.0);
}
`

export function bakeStarMap(renderer, target, texture) {
  texture.generateMipmaps = false
  texture.minFilter = THREE.LinearFilter
  const scene = new THREE.Scene()
  const geometry = new THREE.SphereGeometry(10, 128, 64)
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: texture },
      uToGalactic: { value: GALACTIC_TO_SCENE.clone().transpose() },
      uExposure: { value: 1.6 },
    },
    vertexShader: nebulaVertex,
    fragmentShader: starMapFragment,
    side: THREE.BackSide,
    depthWrite: false,
  })
  scene.add(new THREE.Mesh(geometry, material))
  new THREE.CubeCamera(0.1, 100, target).update(renderer, scene)
  geometry.dispose()
  material.dispose()
  texture.dispose()
}

// ── Stars ─────────────────────────────────────────────────────────────────────

const starVertex = /* glsl */ `
attribute float aSize;
attribute vec3 aColor;
attribute float aPhase;
uniform float uPixelRatio;
uniform float uTime;
uniform float uTwinkle;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uPixelRatio;
  // scintillation is the air's doing: none in space
  float twinkle = 1.0 - uTwinkle * (0.18 - 0.18 * sin(uTime * (0.7 + aPhase * 2.6) + aPhase * 40.0));
  vColor = aColor * twinkle;
}
`

const starFragment = /* glsl */ `
uniform float uOpacity;
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  a *= a;
  gl_FragColor = vec4(vColor * a * uOpacity, 1.0);
}
`

// star colours by temperature, hot to cool
const STAR_COLORS = [
  [0.66, 0.76, 1.0],
  [0.85, 0.9, 1.0],
  [1.0, 1.0, 1.0],
  [1.0, 0.94, 0.82],
  [1.0, 0.82, 0.6],
  [1.0, 0.68, 0.45],
]

export function createStarGeometry(count) {
  const rand = mulberry32(42)
  const pos = new Float32Array(count * 3)
  const col = new Float32Array(count * 3)
  const size = new Float32Array(count)
  const phase = new Float32Array(count)
  const v = new THREE.Vector3()
  for (let i = 0; i < count; i++) {
    v.set(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1)
    if (v.lengthSq() > 1 || v.lengthSq() < 1e-4) { i--; continue }
    v.normalize()
    // crowd about half of the stars into the galactic band
    if (rand() < 0.45) {
      v.addScaledVector(GALAXY_NORMAL, -v.dot(GALAXY_NORMAL) * (0.75 + rand() * 0.25)).normalize()
    }
    pos.set([v.x, v.y, v.z], i * 3)
    const c = STAR_COLORS[Math.floor(Math.pow(rand(), 0.8) * STAR_COLORS.length)]
    const bright = 0.25 + Math.pow(rand(), 4) * 1.8
    col.set([c[0] * bright, c[1] * bright, c[2] * bright], i * 3)
    size[i] = 1.1 + Math.pow(rand(), 9) * 4.2
    phase[i] = rand()
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geometry.setAttribute('aColor', new THREE.BufferAttribute(col, 3))
  geometry.setAttribute('aSize', new THREE.BufferAttribute(size, 1))
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1))
  return geometry
}

// A blackbody's colour, normalised to its brightest channel (after Tanner Helland's fit).
function kelvinToRGB(kelvin) {
  const t = kelvin / 100
  const r = t <= 66 ? 255 : 329.7 * Math.pow(t - 60, -0.1332)
  const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * Math.pow(t - 60, -0.0755)
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04
  const c = [r, g, b].map(v => Math.min(255, Math.max(0, v)) / 255)
  const m = Math.max(...c)
  return c.map(v => v / m)
}

// The real stars, from the Yale Bright Star Catalogue (blender/space.py: 8 bytes a star), in
// place of the random ones: brightness and size from magnitude, colour from temperature.
export function fillCatalogueStars(geometry, buffer) {
  const view = new DataView(buffer)
  const count = buffer.byteLength / 8
  const pos = new Float32Array(count * 3)
  const col = new Float32Array(count * 3)
  const size = new Float32Array(count)
  const phase = new Float32Array(count)
  const v = new THREE.Vector3()
  const rand = mulberry32(7)
  for (let i = 0; i < count; i++) {
    const o = i * 8
    v.set(view.getInt16(o, true), view.getInt16(o + 2, true), view.getInt16(o + 4, true)).applyMatrix3(GALACTIC_TO_SCENE).normalize()
    pos.set([v.x, v.y, v.z], i * 3)
    const mag = view.getUint8(o + 6) / 20 - 2
    const c = kelvinToRGB(view.getUint8(o + 7) * 100)
    // flux relative to a magnitude 1.5 star; the faint end is lifted a little so the sky is not empty
    const flux = Math.pow(10, -0.4 * (mag - 1.5))
    const bright = Math.min(3, 0.1 + flux * 0.9)
    col.set([c[0] * bright, c[1] * bright, c[2] * bright], i * 3)
    size[i] = Math.min(6, 1.2 + Math.max(0, 4 - mag) * 0.75)
    phase[i] = rand()
  }
  geometry.dispose()
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geometry.setAttribute('aColor', new THREE.BufferAttribute(col, 3))
  geometry.setAttribute('aSize', new THREE.BufferAttribute(size, 1))
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1))
}

// A star field that follows the camera, so it always sits at infinity.
export function createStars(geometry, pixelRatio) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uPixelRatio: { value: pixelRatio },
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uTwinkle: { value: 0 },
    },
    vertexShader: starVertex,
    fragmentShader: starFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const points = new THREE.Points(geometry, material)
  points.scale.setScalar(1500)
  points.frustumCulled = false
  points.renderOrder = -1
  return points
}
