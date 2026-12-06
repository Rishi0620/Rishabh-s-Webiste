import * as THREE from 'three'
import { createNoise3D, makeFbm, makeRidged, mulberry32 } from './noise'

// ── Terrain ───────────────────────────────────────────────────────────────────
// Ground you can walk on is shaped on the CPU, so the same height function places the vertices
// and keeps the player's feet on them. Heights are scene units above the world's datum radius.

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const mix = (a, b, t) => a + (b - a) * t

function randomDirs(rand, count) {
  const out = []
  while (out.length < count) {
    const x = rand() * 2 - 1, y = rand() * 2 - 1, z = rand() * 2 - 1
    const l = Math.hypot(x, y, z)
    if (l > 1 || l < 1e-3) continue
    out.push([x / l, y / l, z / l])
  }
  return out
}

// bowl-shaped craters with a raised rim; r in radians, depth in units
function makeCraters(rand, count, minR, maxR, depthPerRadius) {
  return randomDirs(rand, count).map(c => {
    const r = minR + Math.pow(rand(), 2.5) * (maxR - minR)
    return { c, r, depth: r * depthPerRadius, reach: Math.cos(Math.min(Math.PI, r * 1.7)) }
  })
}

function craterHeight(craters, x, y, z) {
  let h = 0
  for (const k of craters) {
    const d = x * k.c[0] + y * k.c[1] + z * k.c[2]
    if (d < k.reach) continue
    const u = Math.acos(Math.min(1, d)) / k.r
    if (u < 1) h += (u * u - 1) * k.depth
    h += k.depth * 0.32 * Math.exp(-((u - 1) * (u - 1)) / 0.06)
  }
  return h
}

// The raw shape of each kind of world, before plazas are levelled for the beacons.
export function createHeightField(type, seed) {
  const noise = createNoise3D(seed)
  const fbm = makeFbm(noise)
  const ridged = makeRidged(noise)
  const rand = mulberry32(seed * 7919)

  switch (type) {
    case 'ocean':
      return {
        sea: 0,
        raw(x, y, z) {
          const c = fbm(x * 1.3, y * 1.3, z * 1.3, 5)
          let h = c * 18 + 2.2
          const land = smooth(-0.05, 0.25, c)
          h += fbm(x * 6 + 9, y * 6 + 9, z * 6 + 9, 4) * 3.4 * land
          h += ridged(x * 3.2 + 3, y * 3.2, z * 3.2, 4) * 12 * smooth(0.12, 0.42, c)
          h += fbm(x * 26, y * 26, z * 26, 2) * 0.35
          return h
        },
      }
    case 'mars': {
      const craters = makeCraters(rand, 14, 0.04, 0.2, 18)
      return {
        sea: null,
        raw(x, y, z) {
          let h = fbm(x * 1.6, y * 1.6, z * 1.6, 5) * 9
          h += fbm(x * 7 + 3, y * 7 + 3, z * 7 + 3, 3) * 2.4
          h += fbm(x * 26, y * 26, z * 26, 2) * 0.4
          const canyon = 1 - smooth(0, 0.09, Math.abs(noise(x * 1.1 + 2, y * 1.1, z * 1.1)))
          h -= canyon * 9
          return h + craterHeight(craters, x, y, z)
        },
      }
    }
    case 'volcanic': {
      const cones = randomDirs(rand, 5)
      return {
        sea: -1.6,
        raw(x, y, z) {
          let h = ridged(x * 2.4, y * 2.4, z * 2.4, 4) * 9 - 2
          h += fbm(x * 9, y * 9, z * 9, 3) * 1.3
          for (const c of cones) {
            const d = Math.acos(Math.min(1, x * c[0] + y * c[1] + z * c[2]))
            if (d < 0.42) h += Math.pow(1 - d / 0.42, 1.7) * 20
            if (d < 0.07) h -= Math.pow(1 - d / 0.07, 0.8) * 10
          }
          return h
        },
      }
    }
    case 'ice':
      return {
        sea: null,
        raw(x, y, z) {
          let h = fbm(x * 2, y * 2, z * 2, 5) * 5
          h += ridged(x * 5 + 1, y * 5, z * 5, 3) * 2.8
          h += fbm(x * 24, y * 24, z * 24, 2) * 0.3
          const crevasse = 1 - smooth(0, 0.025, Math.abs(noise(x * 6, y * 6 + 4, z * 6)))
          return h - crevasse * 2.8
        },
      }
    case 'moon': {
      const craters = makeCraters(rand, 70, 0.025, 0.3, 16)
      return {
        sea: null,
        raw(x, y, z) {
          let h = fbm(x * 2, y * 2, z * 2, 4) * 2.8
          h += fbm(x * 10, y * 10, z * 10, 3) * 0.9
          return h + craterHeight(craters, x, y, z)
        },
      }
    }
    case 'desert':
    default:
      return {
        sea: null,
        raw(x, y, z) {
          let h = fbm(x * 1.2, y * 1.2, z * 1.2, 4) * 6
          const u = (x * 0.8 + y * 0.2 + z * 0.56) * 30 + fbm(x * 3, y * 3, z * 3, 3) * 6
          const dune = Math.pow(1 - Math.abs(Math.sin(u)), 1.6) * 2.7
          h += dune * smooth(-0.3, 0.2, fbm(x * 2 + 5, y * 2, z * 2, 2))
          h += smooth(0.24, 0.31, fbm(x * 2.6 + 11, y * 2.6, z * 2.6, 3)) * 8
          h += fbm(x * 22, y * 22, z * 22, 2) * 0.25
          return h
        },
      }
  }
}

// Wraps a raw field with flat, round plazas at the given sites (unit vectors), blending back into
// the land around them. A site's floor sits at `level` if given, else its raw height, and always
// just above the sea.
export function withPlazas(field, sites, R) {
  const plazas = sites.map(({ n, radius, level }) => {
    const inner = radius / R
    const outer = inner * 2.4
    let h = level ?? field.raw(n.x, n.y, n.z)
    if (field.sea !== null) h = Math.max(h, field.sea + 1.4)
    return { x: n.x, y: n.y, z: n.z, h, cosIn: Math.cos(inner), cosOut: Math.cos(outer) }
  })
  return function height(x, y, z) {
    let h = field.raw(x, y, z)
    for (const p of plazas) {
      const d = x * p.x + y * p.y + z * p.z
      if (d <= p.cosOut) continue
      h = mix(h, p.h, smooth(p.cosOut, p.cosIn, d))
    }
    return h
  }
}

// ── Geometry ──────────────────────────────────────────────────────────────────

// A geodesic sphere with shared vertices, so normals are smooth and there are no seams.
function icosphere(level) {
  const t = (1 + Math.sqrt(5)) / 2
  const pos = [
    -1, t, 0, 1, t, 0, -1, -t, 0, 1, -t, 0,
    0, -1, t, 0, 1, t, 0, -1, -t, 0, 1, -t,
    t, 0, -1, t, 0, 1, -t, 0, -1, -t, 0, 1,
  ]
  for (let i = 0; i < pos.length; i += 3) {
    const l = Math.hypot(pos[i], pos[i + 1], pos[i + 2])
    pos[i] /= l; pos[i + 1] /= l; pos[i + 2] /= l
  }
  let faces = [
    0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11,
    1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8,
    3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9,
    4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1,
  ]
  for (let l = 0; l < level; l++) {
    const cache = new Map()
    const mid = (a, b) => {
      const key = a < b ? a * 1048576 + b : b * 1048576 + a
      const hit = cache.get(key)
      if (hit !== undefined) return hit
      let x = pos[a * 3] + pos[b * 3]
      let y = pos[a * 3 + 1] + pos[b * 3 + 1]
      let z = pos[a * 3 + 2] + pos[b * 3 + 2]
      const len = Math.hypot(x, y, z)
      const i = pos.length / 3
      pos.push(x / len, y / len, z / len)
      cache.set(key, i)
      return i
    }
    const next = []
    for (let f = 0; f < faces.length; f += 3) {
      const a = faces[f], b = faces[f + 1], c = faces[f + 2]
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a)
      next.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca)
    }
    faces = next
  }
  // make sure triangles wind counter-clockwise seen from outside
  const [a, b, c] = [faces[0], faces[1], faces[2]]
  const A = new THREE.Vector3(pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2])
  const B = new THREE.Vector3(pos[b * 3], pos[b * 3 + 1], pos[b * 3 + 2])
  const C = new THREE.Vector3(pos[c * 3], pos[c * 3 + 1], pos[c * 3 + 2])
  if (B.clone().sub(A).cross(C.clone().sub(A)).dot(A) < 0) {
    for (let f = 0; f < faces.length; f += 3) {
      const tmp = faces[f + 1]; faces[f + 1] = faces[f + 2]; faces[f + 2] = tmp
    }
  }
  return { dirs: new Float32Array(pos), index: new Uint32Array(faces) }
}

// Colour of the ground for each kind of world, from height, slope (0 flat … 1 cliff) and noise.
function groundColor(type, pal, h, slope, v, out) {
  const set = (c) => out.copy(c)
  const lerp = (c, t) => out.lerp(c, Math.min(1, Math.max(0, t)))
  switch (type) {
    case 'ocean': {
      const sand = pal[6]
      if (h < 0.9) {
        set(sand)
        lerp(pal[1], smooth(0.2, -2.5, h) * 0.8)
        return out
      }
      set(pal[2])
      lerp(pal[3], smooth(0.35, 0.8, v + h * 0.02))
      out.multiplyScalar(0.8 + 0.35 * v)
      lerp(sand, smooth(1.6, 0.9, h))
      lerp(pal[4], smooth(0.2, 0.42, slope) + smooth(9, 13, h))
      lerp(pal[5], smooth(13.5, 15.5, h + v * 2))
      return out
    }
    case 'mars':
      set(pal[1])
      lerp(pal[0], smooth(0.3, 0.75, v))
      lerp(pal[3], smooth(0.62, 0.9, v) * (1 - slope * 3))
      lerp(pal[4], smooth(0.15, 0.4, slope) + smooth(-3, -7, h))
      lerp(pal[2], smooth(0.35, 0.6, slope) * 0.6)
      return out
    case 'volcanic':
      set(pal[1])
      lerp(pal[5], smooth(0.55, 0.85, v) * 0.5)
      lerp(pal[0], smooth(0.12, 0.35, slope))
      lerp(pal[2], smooth(-0.2, -1.4, h))
      return out
    case 'ice':
      set(pal[1])
      lerp(pal[5], smooth(0.5, 0.8, v) * 0.6)
      lerp(pal[0], smooth(0.14, 0.38, slope))
      lerp(pal[2], smooth(-0.8, -2.2, h))
      return out
    case 'moon':
      set(pal[4])
      lerp(pal[1], smooth(0.35, 0.8, v))
      lerp(pal[2], smooth(0.4, 0.15, v) * 0.6)
      lerp(pal[3], smooth(0.25, 0.5, slope) * 0.5)
      return out
    case 'desert':
    default:
      set(pal[1])
      lerp(pal[0], smooth(0.35, 0.75, v))
      lerp(pal[5], smooth(0.75, 0.95, v) * 0.4)
      lerp(pal[3], smooth(0.2, 0.42, slope) + smooth(5.5, 7, h))
      lerp(pal[4], smooth(0.42, 0.7, slope))
      return out
  }
}

export function buildTerrain({ type, seed, palette, height, R, level }) {
  const { dirs, index } = icosphere(level)
  const count = dirs.length / 3
  const position = new Float32Array(count * 3)
  const heights = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const x = dirs[i * 3], y = dirs[i * 3 + 1], z = dirs[i * 3 + 2]
    const h = height(x, y, z)
    heights[i] = h
    position[i * 3] = x * (R + h)
    position[i * 3 + 1] = y * (R + h)
    position[i * 3 + 2] = z * (R + h)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
  geometry.setIndex(new THREE.BufferAttribute(index, 1))
  geometry.computeVertexNormals()

  const normal = geometry.attributes.normal
  const color = new Float32Array(count * 3)
  const pal = palette.map(c => new THREE.Color(c))
  pal.push(pal[3].clone().multiplyScalar(1.25)) // beach sand
  const fbm = makeFbm(createNoise3D(seed + 1))
  const c = new THREE.Color()
  for (let i = 0; i < count; i++) {
    const x = dirs[i * 3], y = dirs[i * 3 + 1], z = dirs[i * 3 + 2]
    const slope = 1 - (normal.getX(i) * x + normal.getY(i) * y + normal.getZ(i) * z)
    const v = fbm(x * 14, y * 14, z * 14, 3) * 0.9 + 0.5
    groundColor(type, pal, heights[i], slope, v, c)
    color[i * 3] = c.r
    color[i * 3 + 1] = c.g
    color[i * 3 + 2] = c.b
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3))
  geometry.computeBoundingSphere()
  return geometry
}

// steepness at a point, 0 flat … 1 vertical, from the height function
export function slopeAt(height, R, n) {
  const e = 0.004
  const t1 = new THREE.Vector3(0, 1, 0).cross(n)
  if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0)
  t1.normalize()
  const t2 = n.clone().cross(t1)
  const p = (v) => v.clone().normalize().multiplyScalar(R + height(...v.clone().normalize().toArray()))
  const p0 = p(n)
  const p1 = p(n.clone().addScaledVector(t1, e))
  const p2 = p(n.clone().addScaledVector(t2, e))
  const nn = p1.sub(p0).cross(p2.sub(p0)).normalize()
  return 1 - Math.abs(nn.dot(n))
}
