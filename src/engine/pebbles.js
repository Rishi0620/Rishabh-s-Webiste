import * as THREE from 'three'
import { mulberry32 } from './noise'
import { cellsNear, fromFace } from './grass'

// ── Pebbles ───────────────────────────────────────────────────────────────────
// Loose stones round the walker's feet on the rocky worlds: mostly gravel, now and then one the
// size of a fist, lying flat-ish and half sunk, in loose drifts. Like the grass, they are made a
// cell at a time the first time you come near and only the cells within reach are drawn.

const CELLS = 16 // per cube face edge
const FAR = 24 // metres: none drawn beyond
const DRIFT = 5 // stones per drift

// accept(n, h): false where no stone should lie (under water or lava, on the pad, by a beacon)
export function createPebbles({ R, height, accept, geometry, material, seed, density = 0.9 }) {
  let capacity = 3000
  const mesh = new THREE.InstancedMesh(geometry, material, capacity)
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.frustumCulled = false
  mesh.count = 0

  const cells = new Map()
  const wanted = new Set()
  const lastCenter = new THREE.Vector3(2, 0, 0)
  let pending = []
  const n = new THREE.Vector3()
  const corner = new THREE.Vector3()
  const up = new THREE.Vector3(0, 1, 0)
  const q = new THREE.Quaternion()
  const yaw = new THREE.Quaternion()
  const pos = new THREE.Vector3()
  const size = new THREE.Vector3()
  const m4 = new THREE.Matrix4()

  function makeCell(f, i, j) {
    const rand = mulberry32(seed * 6151 + f * 92821 + i * 1153 + j * 47 + 3)
    const du = 2 / CELLS
    const u0 = (i / CELLS) * 2 - 1
    const v0 = (j / CELLS) * 2 - 1
    fromFace(f, u0, v0, corner)
    const side = (R * Math.acos(Math.min(1, corner.dot(fromFace(f, u0 + du, v0 + du, n))))) / Math.SQRT2
    const count = Math.round(side * side * density)
    const spread = 0.6 / side
    const out = new Float32Array(count * 17)
    let k = 0
    let cu = 0
    let cv = 0
    for (let b = 0; b < count; b++) {
      if (b % DRIFT === 0) {
        cu = rand()
        cv = rand()
      }
      const ang = rand() * Math.PI * 2
      const rad = Math.sqrt(rand()) * spread
      const su = Math.min(1, Math.max(0, cu + Math.cos(ang) * rad))
      const sv = Math.min(1, Math.max(0, cv + Math.sin(ang) * rad))
      fromFace(f, u0 + du * su, v0 + du * sv, n)
      const h = height(n)
      // the dice are thrown either way, so a cell's stones never depend on what was skipped
      const s = 0.03 + Math.pow(rand(), 3.2) * 0.2
      const sx = 0.85 + rand() * 0.45, sy = 0.45 + rand() * 0.35, sz = 0.85 + rand() * 0.45
      const turn = rand() * Math.PI * 2
      const shade = 0.7 + rand() * 0.45
      if (!accept(n, h)) continue
      q.setFromUnitVectors(up, n).multiply(yaw.setFromAxisAngle(up, turn))
      size.set(s * sx, s * sy, s * sz)
      pos.copy(n).multiplyScalar(R + h - size.y * 0.3)
      m4.compose(pos, q, size).toArray(out, k * 17)
      out[k * 17 + 16] = shade
      k++
    }
    return out.subarray(0, k * 17)
  }

  function rebuild() {
    let total = 0
    for (const key of wanted) total += (cells.get(key)?.length ?? 0) / 17
    if (total > capacity) {
      capacity = Math.ceil(total * 1.25)
      mesh.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 16), 16)
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3)
    }
    mesh.instanceColor ??= new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3)
    const mats = mesh.instanceMatrix.array
    const cols = mesh.instanceColor.array
    let o = 0
    for (const key of wanted) {
      const cell = cells.get(key)
      if (!cell) continue
      for (let p = 0; p < cell.length; p += 17, o++) {
        mats.set(cell.subarray(p, p + 16), o * 16)
        cols[o * 3] = cols[o * 3 + 1] = cols[o * 3 + 2] = cell[p + 16]
      }
    }
    mesh.count = o
    mesh.instanceMatrix.needsUpdate = true
    mesh.instanceColor.needsUpdate = true
  }

  return {
    mesh,
    update(camera) {
      if (lastCenter.distanceTo(camera.position) < 2 && !pending.length) return
      if (!pending.length) {
        lastCenter.copy(camera.position)
        cellsNear(camera.position, R, FAR, wanted, CELLS)
        pending = [...wanted].filter(k => !cells.has(k))
      }
      // a few new cells a frame, so walking into fresh ground never stalls a frame
      for (const key of pending.splice(0, 4)) {
        const [f, i, j] = key.split(':').map(Number)
        cells.set(key, makeCell(f, i, j))
      }
      rebuild()
    },
    // the material is the world's shared asset: the scene's own dispose decides about it
    dispose() {
      mesh.dispose()
      cells.clear()
    },
  }
}
