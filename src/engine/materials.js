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

// Photo-scanned ground for a world with assets, projected from three sides in world space because
// the terrain has no UVs. Each world has three scans: base (most of the land), low (beaches, dust
// pooled in hollows, dunes, rubble by the lava) and steep (cliffs, outcrops, glacier ice). Which one
// shows follows the world's landforms, much as its vertex colours do in terrain.js.
const TRIPLANAR = /* glsl */ `
vec3 triWeights(vec3 n) {
  vec3 w = pow(abs(n), vec3(4.0));
  return w / (w.x + w.y + w.z);
}
vec3 triColor(sampler2D t, vec3 p, vec3 w) {
  return texture2D(t, p.zy).rgb * w.x + texture2D(t, p.xz).rgb * w.y + texture2D(t, p.xy).rgb * w.z;
}
// whiteout-blended normal maps (Ben Golus), returned in world space
vec3 triNormal(sampler2D t, vec3 p, vec3 n, vec3 w) {
  vec3 tx = texture2D(t, p.zy).xyz * 2.0 - 1.0;
  vec3 ty = texture2D(t, p.xz).xyz * 2.0 - 1.0;
  vec3 tz = texture2D(t, p.xy).xyz * 2.0 - 1.0;
  vec3 s = sign(n);
  tx.z *= s.x; ty.z *= s.y; tz.z *= s.z;
  tx = vec3(tx.xy + n.zy, abs(tx.z) * n.x);
  ty = vec3(ty.xy + n.xz, abs(ty.z) * n.y);
  tz = vec3(tz.xy + n.xy, abs(tz.z) * n.z);
  return normalize(tx.zyx * w.x + ty.xzy * w.y + tz.xyz * w.z);
}
`

// Per world: metres one copy of each scan covers, its roughness, GLSL for where the low and steep
// ground is (from gh: height above the datum, gSlope: 0 flat to 1 vertical, gWobble: noise to fray
// the edges), where the world's own vertex colours stay instead, and how much of the base ground
// settles on top of boulders.
const GROUND_RULES = {
  ocean: {
    tile: { base: 7, low: 6, steep: 9 },
    rough: { base: 0.93, low: 0.82, steep: 0.9 },
    low: 'smoothstep(1.9, 0.9, gh + gWobble * 0.6)',
    steep: 'smoothstep(0.17, 0.36, gSlope + gWobble * 0.06) + smoothstep(9.0, 12.5, gh + gWobble * 2.0)',
    // the seabed and the snow
    own: 'max(smoothstep(0.35, -1.2, gh), smoothstep(13.0, 15.0, gh + gWobble * 2.0))',
    dust: 0,
    // the soil under the meadow (grass.js grows on it): dead thatch and moss between the blades
    meadow: 'w_base * smoothstep(1.3, 2.3, gh) * (1.0 - smoothstep(8.0, 10.5, gh))',
  },
  mars: {
    tile: { base: 5, low: 7, steep: 9 },
    rough: { base: 0.95, low: 0.97, steep: 0.9 },
    low: 'smoothstep(-1.2, -3.5, gh + gWobble * 1.5)',
    steep: 'smoothstep(0.15, 0.36, gSlope + gWobble * 0.05)',
    own: '0.0',
    dust: 0.8,
  },
  volcanic: {
    tile: { base: 6, low: 4, steep: 8 },
    rough: { base: 0.88, low: 0.95, steep: 0.84 },
    low: 'smoothstep(-0.3, -1.3, gh + gWobble * 0.5)',
    steep: 'smoothstep(0.12, 0.32, gSlope + gWobble * 0.05) + smoothstep(7.0, 11.0, gh + gWobble * 2.0)',
    own: '0.0',
    dust: 0.3,
  },
  ice: {
    tile: { base: 6, low: 5, steep: 14 },
    rough: { base: 0.78, low: 0.9, steep: 0.16 },
    low: 'smoothstep(-0.5, -1.8, gh + gWobble * 0.4)',
    steep: 'smoothstep(0.14, 0.34, gSlope + gWobble * 0.05)',
    own: '0.0',
    dust: 1.0,
  },
  moon: {
    tile: { base: 4, low: 4, steep: 6 },
    rough: { base: 0.97, low: 0.98, steep: 0.94 },
    low: 'smoothstep(-1.0, -2.6, gh + gWobble * 0.5)',
    steep: 'smoothstep(0.2, 0.45, gSlope + gWobble * 0.05)',
    own: '0.0',
    dust: 0.85,
  },
  desert: {
    tile: { base: 5, low: 9, steep: 8 },
    rough: { base: 0.94, low: 0.9, steep: 0.88 },
    low: 'smoothstep(-0.4, -1.8, gh + gWobble * 0.8)',
    steep: 'smoothstep(0.2, 0.42, gSlope + gWobble * 0.05) + smoothstep(5.5, 7.0, gh + gWobble * 1.5)',
    own: '0.0',
    dust: 0.7,
  },
}
const LAYERS = ['base', 'low', 'steep']

export function groundMaterial({ ground, R, type }) {
  const rule = GROUND_RULES[type]
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 })
  const w = k => `w_${k}`
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRadius = { value: R }
    for (const k of LAYERS) {
      shader.uniforms[`uCol_${k}`] = { value: ground[k].color }
      shader.uniforms[`uNor_${k}`] = { value: ground[k].normal }
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGroundPos;\nvarying vec3 vGroundNormal;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vGroundPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vGroundNormal = normalize(mat3(modelMatrix) * objectNormal);`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vGroundPos;
        varying vec3 vGroundNormal;
        uniform float uRadius;
        ${LAYERS.map(k => `uniform sampler2D uCol_${k};\nuniform sampler2D uNor_${k};`).join('\n')}
        vec3 groundN;
        float w_base, w_low, w_steep;
        ${GLSL_NOISE}
        ${TRIPLANAR}`)
      .replace('#include <color_fragment>', `
        vec3 gn = normalize(vGroundNormal);
        vec3 gUp = normalize(vGroundPos);
        float gh = length(vGroundPos) - uRadius;
        float gSlope = 1.0 - dot(gn, gUp);
        float gWobble = fbm(vGroundPos * 0.12, 2);
        w_low = clamp(${rule.low}, 0.0, 1.0);
        w_steep = clamp(${rule.steep}, 0.0, 1.0);
        w_base = (1.0 - w_low) * (1.0 - w_steep);
        w_low *= 1.0 - w_steep;
        vec3 tw = triWeights(gn);
        vec3 albedo = vec3(0.0);
        groundN = vec3(0.0);
        ${LAYERS.map(k => `if (${w(k)} > 0.002) {
          vec3 p = vGroundPos / ${rule.tile[k].toFixed(1)};
          albedo += triColor(uCol_${k}, p, tw) * ${w(k)};
          groundN += triNormal(uNor_${k}, p, gn, tw) * ${w(k)};
        }`).join('\n')}
        groundN = normalize(groundN + gn * 1e-3);
        // large, soft patches of lighter and darker ground, so the tiling doesn't show
        albedo *= 0.82 + 0.36 * (fbm(vGroundPos * 0.035, 3) * 0.5 + 0.5);
        ${rule.meadow ? `albedo = mix(albedo, albedo * vec3(0.55, 0.78, 0.32), clamp(${rule.meadow}, 0.0, 1.0) * 0.75);` : ''}
        float own = clamp(${rule.own}, 0.0, 1.0);
        diffuseColor.rgb *= mix(albedo, vColor, own);
        groundN = normalize(mix(groundN, gn, own));`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = ${LAYERS.map(k => `${w(k)} * ${rule.rough[k].toFixed(2)}`).join(' + ')};`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize((viewMatrix * vec4(groundN, 0.0)).xyz);`)
  }
  material.customProgramCacheKey = () => `ground-photo-${type}`
  return material
}

// Boulders with the world's ground settled on their tops: dust on Mars and the Moon, sand in the
// desert, ash by the volcanoes, snow on the ice. Up is away from the planet's centre.
export function dustedRock(material, { type, ground }) {
  const rule = GROUND_RULES[type]
  if (!rule?.dust || material.userData.dusted) return material
  material.userData.dusted = true
  const tile = rule.tile.base.toFixed(1)
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDust = { value: ground.base.color }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDustPos;\nvarying vec3 vDustNormal;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        #ifdef USE_INSTANCING
          vDustPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
          vDustNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
        #else
          vDustPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vDustNormal = normalize(mat3(modelMatrix) * objectNormal);
        #endif`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vDustPos;
        varying vec3 vDustNormal;
        uniform sampler2D uDust;
        float dustMask;
        ${GLSL_NOISE}
        ${TRIPLANAR}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 dn = normalize(vDustNormal);
        float dUp = dot(dn, normalize(vDustPos));
        dustMask = smoothstep(0.35, 0.85, dUp + snoise(vDustPos * 1.7) * 0.25) * ${rule.dust.toFixed(2)};
        diffuseColor.rgb = mix(diffuseColor.rgb, triColor(uDust, vDustPos / ${tile}, triWeights(dn)), dustMask);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.95, dustMask);`)
  }
  material.customProgramCacheKey = () => `dusted-${type}`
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
