import * as THREE from 'three'
import { GLSL_NOISE } from './noise'

// ── Materials for the ground level ────────────────────────────────────────────

const BUMP = /* glsl */ `
// bump-maps a procedural height field (Mikkelsen's surface-gradient method, no tangents needed)
vec3 bumpProcedural(vec3 pos, vec3 n, float h) {
  vec3 dpdx = dFdx(pos);
  vec3 dpdy = dFdy(pos);
  float dhdx = dFdx(h);
  float dhdy = dFdy(h);
  vec3 r1 = cross(dpdy, n);
  vec3 r2 = cross(n, dpdx);
  float det = dot(dpdx, r1);
  vec3 grad = sign(det) * (dhdx * r1 + dhdy * r2);
  return normalize(abs(det) * n - grad);
}
`

// Adds close-up detail to a lit standard material: colour variation and bumpy relief, both from
// noise in world space, so ground and rocks hold up when you walk right up to them.
export function withSurfaceDetail(material, { bump = 0.35, freq = 1.2, colorVar = 0.28 } = {}) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBump = { value: bump }
    shader.uniforms.uFreq = { value: freq }
    shader.uniforms.uColorVar = { value: colorVar }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDetailPos;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        #ifdef USE_INSTANCING
          vDetailPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vDetailPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vDetailPos;
        uniform float uBump;
        uniform float uFreq;
        uniform float uColorVar;
        ${GLSL_NOISE}
        ${BUMP}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // fine detail fades out with distance, before it is small enough to shimmer
        float detailNear = 1.0 - smoothstep(12.0, 70.0, length(vViewPosition));
        float detailTone = fbm(vDetailPos * uFreq * 0.35, 3) * 0.5 + 0.5;
        float grit = mix(0.5, snoise(vDetailPos * uFreq * 2.5) * 0.5 + 0.5, detailNear);
        diffuseColor.rgb *= (1.0 - uColorVar * 0.5) + uColorVar * (detailTone * 0.8 + grit * 0.2);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float reliefH = (fbm(vDetailPos * uFreq, 2) + snoise(vDetailPos * uFreq * 3.0) * 0.15) * uBump * detailNear;
        normal = bumpProcedural(-vViewPosition, normal, reliefH);`)
  }
  material.customProgramCacheKey = () => `detail-${bump}-${freq}-${colorVar}`
  return material
}

export function waterMaterial(color) {
  const material = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.08,
    metalness: 0.05,
    transparent: true,
    opacity: 0.88,
  })
  const time = { value: 0 }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWaterPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWaterPos = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWaterPos;
        uniform float uTime;
        ${GLSL_NOISE}
        ${BUMP}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float waves = snoise(vWaterPos * 0.35 + vec3(0.0, uTime * 0.25, uTime * 0.1)) * 0.6
                    + snoise(vWaterPos * 1.1 - vec3(uTime * 0.3, 0.0, uTime * 0.2)) * 0.25
                    + snoise(vWaterPos * 3.2 + vec3(uTime * 0.6)) * 0.08;
        normal = bumpProcedural(-vViewPosition, normal, waves * 0.22);`)
  }
  material.customProgramCacheKey = () => 'water'
  return { material, time }
}

const lavaVertex = /* glsl */ `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

const lavaFragment = /* glsl */ `
uniform float uTime;
varying vec3 vWorldPos;
${GLSL_NOISE}
void main() {
  vec3 p = vWorldPos * 0.16;
  float flow = fbm(p + vec3(0.0, uTime * 0.06, uTime * 0.03), 5);
  float veins = ridged(p * 1.6 + vec3(uTime * 0.02, 0.0, 0.0) + flow * 0.6, 4);
  vec3 crust = vec3(0.045, 0.02, 0.014);
  vec3 hot = mix(vec3(2.4, 0.45, 0.06), vec3(4.5, 2.2, 0.5), smoothstep(0.65, 0.95, veins));
  float heat = smoothstep(0.38, 0.8, veins + flow * 0.35);
  float pulse = 0.88 + 0.12 * sin(uTime * 1.7 + flow * 7.0);
  gl_FragColor = vec4(mix(crust, hot * pulse, heat), 1.0);
}
`

export function lavaMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: lavaVertex,
    fragmentShader: lavaFragment,
  })
}

// a column of light rising from a beacon, fading with height
const beamVertex = /* glsl */ `
varying float vH;
varying vec3 vViewN;
varying vec3 vViewDir;
void main() {
  vH = uv.y;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewN = normalize(normalMatrix * normal);
  vViewDir = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`

const beamFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
uniform float uTime;
varying float vH;
varying vec3 vViewN;
varying vec3 vViewDir;
void main() {
  float core = pow(abs(dot(normalize(vViewN), normalize(vViewDir))), 2.0);
  float fade = pow(1.0 - vH, 2.2) * smoothstep(0.0, 0.01, vH);
  float flow = 0.75 + 0.25 * sin(vH * 220.0 - uTime * 6.0);
  gl_FragColor = vec4(uColor * core * fade * flow * uIntensity, 1.0);
}
`

export function beamMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uIntensity: { value: 1 },
      uTime: { value: 0 },
    },
    vertexShader: beamVertex,
    fragmentShader: beamFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  })
}

// ── Weather ───────────────────────────────────────────────────────────────────
// Particles in a box around the player that wraps as they walk: snow, dust, ash or embers.

const weatherVertex = /* glsl */ `
uniform float uTime;
uniform vec3 uShift;
uniform float uBox;
uniform vec3 uVelocity;
uniform float uSize;
uniform float uPixelRatio;
attribute float aSeed;
varying float vFade;
void main() {
  vec3 p = position + uVelocity * uTime * (0.7 + aSeed * 0.6) - uShift;
  p.x += sin(uTime * 0.7 + aSeed * 30.0) * 0.6;
  p.z += cos(uTime * 0.5 + aSeed * 20.0) * 0.6;
  p = mod(p, uBox) - uBox * 0.5;
  p.y += uBox * 0.25;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = -mv.z;
  // small and soft: a speck right in front of the lens would otherwise fill the screen
  gl_PointSize = clamp(uSize * uPixelRatio * (0.6 + aSeed) * (9.0 / max(dist, 1.0)), 1.0, 7.0 * uPixelRatio);
  vFade = smoothstep(uBox * 0.5, uBox * 0.2, length(p.xz)) * smoothstep(1.5, 5.0, dist);
}
`

const weatherFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uAdditive;
varying float vFade;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.1, d) * vFade * uOpacity;
  gl_FragColor = vec4(uColor * mix(1.0, a, uAdditive), a);
}
`

export function createWeather({ kind, count, pixelRatio }) {
  const presets = {
    snow:   { color: '#ffffff', velocity: [0.4, -2.4, 0.2], size: 2.6, opacity: 0.85, additive: false },
    dust:   { color: '#ffcf9e', velocity: [2.6, 0.15, 0.8], size: 1.4, opacity: 0.22, additive: true },
    embers: { color: '#ff8a3a', velocity: [0.3, 1.8, 0.2], size: 2.0, opacity: 1.0, additive: true },
    ash:    { color: '#9a8c84', velocity: [0.5, -0.9, 0.3], size: 1.8, opacity: 0.5, additive: false },
  }
  const preset = presets[kind]
  const box = 60
  const pos = new Float32Array(count * 3)
  const seed = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    pos[i * 3] = Math.random() * box
    pos[i * 3 + 1] = Math.random() * box
    pos[i * 3 + 2] = Math.random() * box
    seed[i] = Math.random()
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1))
  const color = new THREE.Color(preset.color)
  if (kind === 'embers') color.multiplyScalar(3)
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uShift: { value: new THREE.Vector3() },
      uBox: { value: box },
      uVelocity: { value: new THREE.Vector3(...preset.velocity) },
      uSize: { value: preset.size },
      uPixelRatio: { value: pixelRatio },
      uColor: { value: color },
      uOpacity: { value: preset.opacity },
      uAdditive: { value: preset.additive ? 1 : 0 },
    },
    vertexShader: weatherVertex,
    fragmentShader: weatherFragment,
    transparent: true,
    depthWrite: false,
    blending: preset.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  })
  const points = new THREE.Points(geometry, material)
  points.frustumCulled = false
  return points
}
