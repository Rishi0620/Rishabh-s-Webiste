import * as THREE from 'three'
import { BODIES, BELT, STAR, orbitPosition } from '../data/system'
import { createPlanet, createSun } from './bodies'
import { createStars } from './sky'
import { mulberry32 } from './noise'

// ── The star system as seen from space ────────────────────────────────────────

function orbitLine(body) {
  const pts = []
  const tmp = { x: 0, y: 0, z: 0 }
  for (let i = 0; i <= 256; i++) {
    orbitPosition({ ...body, angle: (i / 256) * 360 }, tmp)
    pts.push(new THREE.Vector3(tmp.x, tmp.y, tmp.z))
  }
  const mat = new THREE.LineBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.07, depthWrite: false })
  return new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat)
}

function asteroidBelt(count) {
  const rand = mulberry32(99)
  const geo = new THREE.IcosahedronGeometry(1, 1)
  const pos = geo.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const s = 0.75 + rand() * 0.5
    pos.setXYZ(i, pos.getX(i) * s, pos.getY(i) * s * 0.8, pos.getZ(i) * s)
  }
  geo.computeVertexNormals()
  const mat = new THREE.MeshStandardMaterial({ color: 0x7a6d62, roughness: 0.95, metalness: 0.05, flatShading: true })
  const mesh = new THREE.InstancedMesh(geo, mat, count)
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const e = new THREE.Euler()
  const p = new THREE.Vector3()
  const s = new THREE.Vector3()
  const c = new THREE.Color()
  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2
    // more rocks in the middle of the belt than at its edges
    const t = (rand() + rand() + rand()) / 3
    const r = BELT.inner + (BELT.outer - BELT.inner) * t
    p.set(Math.cos(a) * r, (rand() - 0.5) * 2.6 + Math.sin(a) * r * 0.05, Math.sin(a) * r)
    e.set(rand() * 6.28, rand() * 6.28, rand() * 6.28)
    q.setFromEuler(e)
    const k = 0.05 + Math.pow(rand(), 5) * 0.55
    s.set(k * (0.7 + rand() * 0.6), k * (0.6 + rand() * 0.5), k * (0.7 + rand() * 0.6))
    m.compose(p, q, s)
    mesh.setMatrixAt(i, m)
    c.setHSL(0.07 + rand() * 0.04, 0.08 + rand() * 0.1, 0.42 + rand() * 0.2)
    mesh.setColorAt(i, c)
  }
  mesh.frustumCulled = false
  return mesh
}

export function buildSystem({ nebula, starGeometry, pixelRatio, quality }) {
  const scene = new THREE.Scene()
  scene.background = nebula.texture

  const stars = createStars(starGeometry, pixelRatio)
  scene.add(stars)

  const sun = createSun(STAR.radius)
  sun.surface.userData.nodeId = STAR.id
  scene.add(sun.group)

  const bodies = {}
  const pickables = [sun.surface]
  const planets = []
  const tmp = { x: 0, y: 0, z: 0 }
  for (const body of BODIES) {
    const planet = createPlanet(body, { detail: quality === 'low' ? 0.6 : 1 })
    orbitPosition(body, tmp)
    planet.group.position.set(tmp.x, tmp.y, tmp.z)
    scene.add(planet.group)
    planets.push(planet)
    if (body.id) {
      planet.surface.userData.nodeId = body.id
      bodies[body.id] = planet
      pickables.push(planet.surface)
    }
    const orbit = orbitLine(body)
    scene.add(orbit)
    planet.orbit = orbit
  }

  const belt = asteroidBelt(quality === 'low' ? 700 : 1800)
  scene.add(belt)

  const origin = new THREE.Vector3()

  return {
    scene,
    sun,
    bodies,
    pickables,
    stars,
    // world position of a section's body (the star for 'core')
    positionOf(id, out = new THREE.Vector3()) {
      if (id === STAR.id) return out.set(0, 0, 0)
      return bodies[id] ? out.copy(bodies[id].group.position) : out.set(0, 0, 0)
    },
    radiusOf(id) {
      return id === STAR.id ? STAR.radius : bodies[id]?.radius ?? 1
    },
    highlightOrbit(id) {
      for (const p of planets) p.orbit.material.opacity = p.body.id && p.body.id === id ? 0.22 : 0.07
    },
    update(t, dt, camera) {
      stars.position.copy(camera.position)
      stars.material.uniforms.uTime.value = t
      sun.update(t, camera)
      for (const p of planets) p.update(t, dt, origin, null)
      belt.rotation.y = t * 0.004
    },
  }
}
