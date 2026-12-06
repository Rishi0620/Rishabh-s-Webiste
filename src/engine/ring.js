import * as THREE from 'three'
import { mulberry32 } from './noise'

// ── Rings ─────────────────────────────────────────────────────────────────────
// Laid out like Saturn's, scaled to fit: the faint C ring, the dense B ring, the Cassini Division,
// the A ring with the Encke and Keeler gaps, and the narrow F ring (radii in Saturn radii, optical
// depths from Voyager and Cassini occultations). How opaque a ring looks depends on the angle it
// is seen at; sunlight through its unlit side picks out the thin parts and darkens the thick ones.

const SATURN = { from: 1.239, to: 2.35 }
// [inner, outer, optical depth, colour]
const BANDS = [
  [1.239, 1.527, 0.08, [0.44, 0.39, 0.34]], // C ring
  [1.527, 1.645, 1.1, [0.78, 0.66, 0.5]], // inner B ring
  [1.645, 1.951, 2.6, [0.86, 0.72, 0.54]], // central and outer B ring
  [1.951, 1.96, 0.0, [0.5, 0.48, 0.45]], // Huygens gap
  [1.96, 2.025, 0.12, [0.52, 0.5, 0.47]], // Cassini Division
  [2.025, 2.212, 0.6, [0.72, 0.64, 0.54]], // A ring
  [2.212, 2.217, 0.0, [0.7, 0.66, 0.6]], // Encke gap
  [2.217, 2.264, 0.5, [0.7, 0.63, 0.54]], // outer A ring
  [2.264, 2.266, 0.0, [0.7, 0.66, 0.6]], // Keeler gap
  [2.266, 2.27, 0.45, [0.72, 0.67, 0.6]],
  [2.323, 2.329, 0.4, [0.8, 0.76, 0.7]], // F ring
]
// plateaus in the C ring, where it thickens
const PLATEAUS = [[1.45, 1.47], [1.495, 1.505], [1.39, 1.4]]

let profile = null
// rgb: particle colour, a: optical depth / 4, about 33 km of Saturn's rings to a texel
function ringProfile() {
  if (profile) return profile
  const n = 2048
  const data = new Uint8Array(n * 4)
  const rand = mulberry32(5)
  // ringlets: the dense rings are made of thousands of narrow bands
  const wiggle = new Float32Array(n + 1).map(() => rand())
  for (let i = 0; i < n; i++) {
    const r = SATURN.from + ((i + 0.5) / n) * (SATURN.to - SATURN.from)
    const band = BANDS.find(b => r >= b[0] && r < b[1])
    let tau = band ? band[2] : 0
    const color = band ? band[3] : [0.6, 0.58, 0.55]
    if (PLATEAUS.some(([a, b]) => r >= a && r < b)) tau = 0.4
    const w = wiggle[i] * 0.6 + wiggle[(i * 7) % n] * 0.4
    tau *= tau > 1 ? 0.6 + 0.8 * w : 0.75 + 0.5 * w
    // ring particles are dirty water ice: the B ring reflects about half the light it catches
    const k = 255 * 0.55 * (0.92 + 0.16 * w)
    data.set([color[0] * k, color[1] * k, color[2] * k, Math.min(255, (tau / 4) * 255)], i * 4)
  }
  profile = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat, THREE.UnsignedByteType)
  profile.magFilter = THREE.LinearFilter
  profile.minFilter = THREE.LinearMipmapLinearFilter
  profile.generateMipmaps = true
  profile.needsUpdate = true
  return profile
}

const ringVertex = /* glsl */ `
varying vec3 vLocal;
varying vec3 vWorldPos;
varying vec3 vRingN;
void main() {
  vLocal = position;
  vRingN = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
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
uniform sampler2D uProfile;
uniform vec4 uVeil;
varying vec3 vLocal;
varying vec3 vWorldPos;
varying vec3 vRingN;
void main() {
  float x = (length(vLocal.xy) - uInner) / (uOuter - uInner);
  if (x < 0.0 || x > 1.0) discard;
  vec4 pr = texture2D(uProfile, vec2(x, 0.5));
  float tau = pr.a * 4.0;
  vec3 N = normalize(vRingN);
  vec3 L = normalize(uSunPos - vWorldPos);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float muL = max(abs(dot(N, L)), 0.03);
  float muV = max(abs(dot(N, V)), 0.03);
  // seen edge-on, light crosses more of the ring
  float opacity = 1.0 - exp(-tau / muV);
  float caught = 1.0 - exp(-tau / muL);
  bool litSide = dot(N, L) * dot(N, V) > 0.0;
  // from the unlit side, light diffuses through: thin parts glow, the thick B ring goes dark,
  // and looking towards the sun the particles scatter forwards
  float forward = 1.0 + 3.0 * pow(max(dot(-V, L), 0.0), 8.0);
  float bright = litSide ? caught : caught * exp(-tau * 0.9) * 0.8 * forward;
  // the planet's shadow across the rings, with a soft edge
  vec3 oc = vWorldPos - uPlanetPos;
  float b = dot(oc, L);
  float d = length(oc - L * b);
  float shadow = b < 0.0 ? smoothstep(uPlanetR * 0.97, uPlanetR * 1.03, d) : 1.0;
  vec3 col = pr.rgb * uSunColor * bright * (0.04 + 0.96 * shadow) * 0.95;
  col = mix(col, uVeil.rgb, uVeil.a);
  gl_FragColor = vec4(col, opacity * 0.97);
}
`

// A ring system in the planet's equatorial plane. shared: the body's sun, colour and veil uniforms.
export function createRing({ body, planetR, inner, outer, shared }) {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(inner, outer, 256, 1),
    new THREE.ShaderMaterial({
      uniforms: {
        uSunPos: shared.uSunPos,
        uSunColor: shared.uSunColor,
        uVeil: shared.uVeil,
        uInner: { value: inner },
        uOuter: { value: outer },
        uPlanetPos: { value: new THREE.Vector3() },
        uPlanetR: { value: planetR },
        uProfile: { value: ringProfile() },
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

// For a planet's own shader: the ring's opacity profile, to cast its shadow on the globe.
export const ringShadowProfile = ringProfile
