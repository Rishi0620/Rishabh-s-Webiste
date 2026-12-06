import * as THREE from 'three'
import { GLSL_NOISE, mulberry32 } from './noise'

// ── Grass ─────────────────────────────────────────────────────────────────────
// Tens of thousands of single blades round the walker, each bent by its own lean and by gusts that
// roll across the field, lit through from behind when you look towards the sun. The world is cut
// into cells on a cube wrapped round the sphere; a cell's blades are made once, the first time you
// come near it, and only the cells within reach are drawn (half as densely past the near ring).

// light passing through thin leaves and blades towards the camera (shared with the fir needles)
export const TRANSLUCENCY = /* glsl */ `
#if NUM_DIR_LIGHTS > 0
{
  DirectionalLight sunL = directionalLights[0];
  float sunVis = 1.0;
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    DirectionalLightShadow sunS = directionalLightShadows[0];
    sunVis = getShadow(directionalShadowMap[0], sunS.shadowMapSize, sunS.shadowBias, sunS.shadowRadius, vDirectionalShadowCoord[0]);
  #endif
  float back = clamp(dot(normalize(vViewPosition), -sunL.direction), 0.0, 1.0);
  float through = (pow(back, 4.0) * 0.85 + 0.1) * sunVis;
  reflectedLight.directDiffuse += diffuseColor.rgb * sunL.color * through * uTranslucency * vec3(0.9, 1.0, 0.55);
}
#endif
`

// wind blowing across a world, in world space; strength 0 still air, 1 a stiff breeze
export const WIND = /* glsl */ `
uniform float uTime;
uniform vec3 uWindDir;
uniform float uWind;
float gustAt(vec3 p) {
  return (snoise(p * 0.09 - uWindDir * uTime * 0.55) * 0.5 + 0.5) * uWind;
}
`

const CELLS = 16 // per cube face edge
const NEAR = 13 // metres: full density inside, half outside
const FAR = 26 // metres: no grass drawn beyond
const DENSITY = 50 // blades per square metre
const TUFT = 9 // blades per tuft

// a blade: five vertices tapering to a tip; y is height along the blade (0 root, 1 tip)
function bladeGeometry() {
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.5, 0, 0, 0.5, 0, 0, -0.36, 0.5, 0, 0.36, 0.5, 0, 0, 1, 0,
  ], 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(15).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
  g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4])
  return g
}

function grassMaterial(time, wind) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0, side: THREE.DoubleSide })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time
    shader.uniforms.uWindDir = wind.dir
    shader.uniforms.uWind = wind.strength
    shader.uniforms.uTranslucency = { value: 0.9 }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aBlade;
        attribute vec4 aShape;
        varying float vH;
        varying float vTone;
        ${GLSL_NOISE}
        ${WIND}`)
      .replace('#include <beginnormal_vertex>', `
        vec3 gUp = normalize(aBlade.xyz);
        vec3 gT0 = normalize(cross(gUp, abs(gUp.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
        vec3 gT1 = cross(gUp, gT0);
        vec3 gSide = gT0 * cos(aBlade.w) + gT1 * sin(aBlade.w);
        vec3 gFace = cross(gSide, gUp);
        // lit mostly as the ground it grows from, so a lawn doesn't sparkle blade by blade
        vec3 objectNormal = normalize(gUp * 0.75 + gFace * 0.25);`)
      .replace('#include <begin_vertex>', `
        float gH = position.y;
        float gDist = distance(cameraPosition, aBlade.xyz);
        // shrink away at the edge of the field instead of popping, and widen with distance so it stays full
        float gHeight = aShape.x * (1.0 - smoothstep(${(FAR * 0.72).toFixed(1)}, ${FAR.toFixed(1)}, gDist));
        float gWidth = aShape.y * (1.0 + gDist * 0.05);
        vec3 gWind = normalize(uWindDir - gUp * dot(uWindDir, gUp) + 1e-5);
        float gust = gustAt(aBlade.xyz);
        float flutter = sin(uTime * (2.0 + aShape.w * 1.5) + aShape.w * 31.0) * 0.06 * (0.3 + gust);
        float bend = aShape.z + gust * 0.7 + flutter;
        vec3 transformed = aBlade.xyz
          + gSide * position.x * gWidth
          + gUp * gHeight * gH * (1.0 - 0.35 * bend * bend * gH)
          + (gFace * aShape.z + gWind * (gust * 0.7 + flutter)) * gHeight * gH * gH * 0.9;
        vH = gH;
        vTone = aShape.w;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uTranslucency;
        varying float vH;
        varying float vTone;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // dark and shaded at the root, fresh green up the blade, some blades drying to straw
        vec3 gRoot = vec3(0.025, 0.045, 0.012);
        vec3 gTip = mix(vec3(0.16, 0.25, 0.05), vec3(0.24, 0.27, 0.07), vTone);
        vec3 gDry = vec3(0.36, 0.3, 0.12);
        vec3 gCol = mix(gTip, gDry, smoothstep(0.78, 0.98, vTone) * 0.8);
        diffuseColor.rgb = mix(gRoot, gCol, smoothstep(0.0, 0.7, vH));`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        ${TRANSLUCENCY}`)
  }
  material.customProgramCacheKey = () => 'grass-blades'
  return material
}

// Needle and leaf cards that sway in the same wind as the grass and glow when backlit. The swaying
// grows with height up the tree, so trunks stay put and crowns move.
export function withFoliage(material, wind) {
  material.alphaToCoverage = true
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = wind.time
    shader.uniforms.uWindDir = wind.dir
    shader.uniforms.uWind = wind.strength
    shader.uniforms.uTranslucency = { value: 0.7 }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        ${GLSL_NOISE}
        ${WIND}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 fRoot = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          vec3 fWind = normalize(transpose(mat3(instanceMatrix)) * uWindDir);
          float fGust = gustAt(fRoot);
          float fUp = max(transformed.y, 0.0) / 4.5;
          float fSway = (fGust * 0.6 + sin(uTime * 1.3 + fRoot.x * 0.7) * 0.12 * (0.4 + fGust)) * fUp * fUp * 0.32;
          transformed.xz += fWind.xz * fSway + vec2(sin(uTime * 3.1 + position.x * 4.0), cos(uTime * 2.7 + position.z * 4.0)) * 0.012 * fUp * (0.3 + fGust);
        #endif`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTranslucency;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        ${TRANSLUCENCY}`)
  }
  material.customProgramCacheKey = () => 'foliage-wind'
  return material
}

// the cube face a direction falls on, and its (u, v) on that face in [-1, 1]
export function toFace(n) {
  const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z)
  if (ax >= ay && ax >= az) return { f: n.x > 0 ? 0 : 1, u: n.y / ax, v: n.z / ax }
  if (ay >= az) return { f: n.y > 0 ? 2 : 3, u: n.x / ay, v: n.z / ay }
  return { f: n.z > 0 ? 4 : 5, u: n.x / az, v: n.y / az }
}
export function fromFace(f, u, v, out) {
  const s = f % 2 === 0 ? 1 : -1
  if (f < 2) out.set(s, u, v)
  else if (f < 4) out.set(u, s, v)
  else out.set(u, v, s)
  return out.normalize()
}

// the keys ('face:i:j') of the cells within `far` metres of the walker at `pos`, from a grid of
// probes over a disc round them
const nearUp = new THREE.Vector3(), nearN = new THREE.Vector3(), nearE = new THREE.Vector3()
const nearP = new THREE.Vector3(), nearD = new THREE.Vector3()
export function cellsNear(pos, R, far, out, cells = CELLS) {
  const up = nearUp.copy(pos).normalize()
  nearN.set(0, 1, 0).addScaledVector(up, -up.y)
  if (nearN.lengthSq() < 1e-6) nearN.set(0, 0, 1).addScaledVector(up, -up.z)
  nearN.normalize()
  nearE.crossVectors(nearN, up)
  out.clear()
  for (let a = -far; a <= far; a += 3) {
    for (let b = -far; b <= far; b += 3) {
      if (a * a + b * b > (far + 4) ** 2) continue
      const ang = Math.hypot(a, b) / R
      if (ang > Math.PI * 0.9) continue
      nearP.copy(nearN).multiplyScalar(a).addScaledVector(nearE, b).normalize()
      nearD.copy(up).multiplyScalar(Math.cos(ang)).addScaledVector(nearP, Math.sin(ang)).normalize()
      const { f, u, v } = toFace(nearD)
      const i = Math.min(cells - 1, Math.floor((u + 1) / 2 * cells))
      const j = Math.min(cells - 1, Math.floor((v + 1) / 2 * cells))
      out.add(`${f}:${i}:${j}`)
    }
  }
  return out
}

// height(n): ground height; growth(n, h, slope): 0 (bare) to 1 (full), from the world's rules;
// paths: [a, b] unit-vector segments of trodden trail; clearings: [{ n, r }] bare discs (pad, plinths)
export function createGrass({ R, height, growth, paths = [], clearings = [], seed }) {
  const time = { value: 0 }
  const wind = { dir: { value: new THREE.Vector3(1, 0, 0.4).normalize() }, strength: { value: 0.55 } }
  const geometry = bladeGeometry()
  let capacity = 60000
  const allocate = () => {
    const blade = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
    const shape = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
    blade.setUsage(THREE.DynamicDrawUsage)
    shape.setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('aBlade', blade)
    geometry.setAttribute('aShape', shape)
  }
  allocate()
  geometry.instanceCount = 0
  const mesh = new THREE.Mesh(geometry, grassMaterial(time, wind))
  mesh.frustumCulled = false
  mesh.receiveShadow = true
  mesh.castShadow = false

  const cells = new Map()
  const n = new THREE.Vector3()
  const corner = new THREE.Vector3()

  // blades for one cell, in random order so a prefix of them is an even, sparser field
  function makeCell(f, i, j) {
    const rand = mulberry32(seed * 7919 + f * 104729 + i * 1031 + j * 31 + 1)
    const u0 = (i / CELLS) * 2 - 1
    const v0 = (j / CELLS) * 2 - 1
    const du = 2 / CELLS
    // ground height on a 5 x 5 grid over the cell, interpolated for each blade
    const G = 5
    const grid = new Float32Array(G * G)
    for (let a = 0; a < G; a++) {
      for (let b = 0; b < G; b++) {
        fromFace(f, u0 + (du * a) / (G - 1), v0 + (du * b) / (G - 1), corner)
        grid[a * G + b] = height(corner)
      }
    }
    fromFace(f, u0, v0, corner)
    const c2 = fromFace(f, u0 + du, v0 + du, new THREE.Vector3())
    const side = (R * Math.acos(Math.min(1, corner.dot(c2)))) / Math.SQRT2
    const step = side / (G - 1)
    const count = Math.round(side * side * DENSITY)
    // the trail and clearings near this cell
    const mid = fromFace(f, u0 + du / 2, v0 + du / 2, new THREE.Vector3())
    const reach = (side * 0.75 + 4) / R
    const near = paths.filter(([a, b]) => Math.min(a.distanceTo(mid), b.distanceTo(mid)) < reach + a.distanceTo(b))
    const bare = clearings.filter(c => c.n.distanceTo(mid) < reach + c.r / R)
    const ab = new THREE.Vector3()
    const an = new THREE.Vector3()
    const blade = new Float32Array(count * 4)
    const shape = new Float32Array(count * 4)
    let k = 0
    // blades grow in tufts round a shared root, a few centimetres apart
    const spread = 0.09 / side
    let cu = 0
    let cv = 0
    for (let b = 0; b < count; b++) {
      if (b % TUFT === 0) {
        cu = rand()
        cv = rand()
      }
      const ang = rand() * Math.PI * 2
      const rad = Math.sqrt(rand()) * spread
      const su = Math.min(1, Math.max(0, cu + Math.cos(ang) * rad))
      const sv = Math.min(1, Math.max(0, cv + Math.sin(ang) * rad))
      fromFace(f, u0 + du * su, v0 + du * sv, n)
      const x = su * (G - 1)
      const y = sv * (G - 1)
      const xa = Math.min(G - 2, Math.floor(x))
      const ya = Math.min(G - 2, Math.floor(y))
      const tx = x - xa
      const ty = y - ya
      const h00 = grid[xa * G + ya], h10 = grid[(xa + 1) * G + ya]
      const h01 = grid[xa * G + ya + 1], h11 = grid[(xa + 1) * G + ya + 1]
      const h = (h00 * (1 - tx) + h10 * tx) * (1 - ty) + (h01 * (1 - tx) + h11 * tx) * ty
      const slope = Math.hypot(h10 - h00, h01 - h00) / step
      let grow = growth(n, h, slope)
      // trodden trails stay bare down the middle, short and thin at the edges
      for (const [a, b2] of near) {
        ab.subVectors(b2, a)
        const t = Math.max(0, Math.min(1, an.subVectors(n, a).dot(ab) / ab.lengthSq()))
        const d = an.copy(a).addScaledVector(ab, t).distanceTo(n) * R
        grow *= Math.min(1, Math.max(0, (d - 0.55) / 1.1))
      }
      for (const c of bare) grow *= c.n.distanceTo(n) * R > c.r ? 1 : 0
      const keep = rand()
      if (grow <= keep * 0.999) continue
      const tall = (0.18 + Math.pow(rand(), 1.6) * 0.5) * (0.5 + 0.5 * grow)
      const r = R + h - 0.06
      blade[k * 4] = n.x * r
      blade[k * 4 + 1] = n.y * r
      blade[k * 4 + 2] = n.z * r
      blade[k * 4 + 3] = rand() * Math.PI * 2
      shape[k * 4] = tall
      shape[k * 4 + 1] = 0.03 + rand() * 0.035
      // the outer blades of a tuft lean out from its root
      shape[k * 4 + 2] = (rad / spread) * 0.55 + (rand() - 0.5) * 0.25
      shape[k * 4 + 3] = rand()
      k++
    }
    // shuffled already by being random; keep only what grew
    return { blade: blade.subarray(0, k * 4), shape: shape.subarray(0, k * 4), center: mid }
  }

  const lastCenter = new THREE.Vector3(2, 0, 0)
  const wanted = new Set()
  let pending = []

  function rebuild(pos) {
    const blade = geometry.getAttribute('aBlade')
    const shape = geometry.getAttribute('aShape')
    let total = 0
    const parts = []
    for (const key of wanted) {
      const cell = cells.get(key)
      if (!cell) continue
      const dist = cell.center.distanceTo(n.copy(pos).normalize()) * R
      // the near ring at full density, the rest at half
      const take = dist < NEAR + 6 ? cell.blade.length / 4 : Math.floor(cell.blade.length / 8)
      parts.push([cell, take])
      total += take
    }
    if (total > capacity) {
      capacity = Math.ceil(total * 1.25)
      allocate()
      return rebuild(pos)
    }
    let o = 0
    for (const [cell, take] of parts) {
      blade.array.set(cell.blade.subarray(0, take * 4), o * 4)
      shape.array.set(cell.shape.subarray(0, take * 4), o * 4)
      o += take
    }
    blade.clearUpdateRanges()
    shape.clearUpdateRanges()
    blade.addUpdateRange(0, total * 4)
    shape.addUpdateRange(0, total * 4)
    blade.needsUpdate = shape.needsUpdate = true
    geometry.instanceCount = total
  }

  return {
    mesh,
    wind: { ...wind, time },
    update(t, camera) {
      time.value = t
      // re-gather every couple of metres walked
      if (lastCenter.distanceTo(camera.position) > 2 || pending.length) {
        if (!pending.length) {
          lastCenter.copy(camera.position)
          cellsNear(camera.position, R, FAR, wanted)
          pending = [...wanted].filter(k => !cells.has(k))
        }
        // a few new cells a frame, so walking into fresh ground never stalls a frame
        for (const key of pending.splice(0, 6)) {
          const [f, i, j] = key.split(':').map(Number)
          cells.set(key, makeCell(f, i, j))
        }
        rebuild(camera.position)
      }
    },
    dispose() {
      geometry.dispose()
      mesh.material.dispose()
      cells.clear()
    },
  }
}
