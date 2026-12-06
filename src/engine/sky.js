import * as THREE from 'three'
import { GLSL_NOISE, mulberry32 } from './noise'

// ── Deep sky ──────────────────────────────────────────────────────────────────
// The Milky Way and nebulae are expensive to shade, so they are rendered once into a cube map at
// start-up and used as the background. Stars are real points on top, so they stay pin-sharp.

// normal of the galactic plane: the band crosses the default view on a diagonal
export const GALAXY_NORMAL = new THREE.Vector3(0.32, 0.88, -0.35).normalize()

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

  // the bright core of the galaxy sits in one direction along the band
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

// ── Stars ─────────────────────────────────────────────────────────────────────

const starVertex = /* glsl */ `
attribute float aSize;
attribute vec3 aColor;
attribute float aPhase;
uniform float uPixelRatio;
uniform float uTime;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uPixelRatio;
  float twinkle = 0.82 + 0.18 * sin(uTime * (0.7 + aPhase * 2.6) + aPhase * 40.0);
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

// A star field that follows the camera, so it always sits at infinity.
export function createStars(geometry, pixelRatio) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uPixelRatio: { value: pixelRatio },
      uTime: { value: 0 },
      uOpacity: { value: 1 },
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
