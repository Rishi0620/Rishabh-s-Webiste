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

// Each rock orbits at its own Keplerian speed, so the inner edge of the belt overtakes the outer,
// and tumbles about its own axis; both on the GPU, from the instance's position and index.
const BELT_SPIN = 0.004 // radians a second at the middle of the belt
const BELT_MID = (BELT.inner + BELT.outer) / 2
function orbiting(material, time) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time
    const motion = /* glsl */ `
      float bId = float(gl_InstanceID);
      vec3 bAxis = normalize(vec3(fract(sin(bId * 12.99) * 43758.5), fract(sin(bId * 78.23) * 12345.6), fract(sin(bId * 39.42) * 24634.6)) - 0.5 + 1e-3);
      float bSpin = uTime * (0.03 + 0.4 * fract(sin(bId * 3.17) * 9182.3));
      float bR = length(instanceMatrix[3].xz);
      float bA = uTime * ${BELT_SPIN.toFixed(4)} * pow(${BELT_MID.toFixed(1)} / bR, 1.5);
      mat4 iM = mat4(cos(bA), 0.0, -sin(bA), 0.0,  0.0, 1.0, 0.0, 0.0,  sin(bA), 0.0, cos(bA), 0.0,  0.0, 0.0, 0.0, 1.0) * instanceMatrix;
    `
    const spin = (v) => `${v} = ${v} * cos(bSpin) + cross(bAxis, ${v}) * sin(bSpin) + bAxis * dot(bAxis, ${v}) * (1.0 - cos(bSpin));`
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${motion}\n${spin('objectNormal')}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${spin('transformed')}`)
      .replace('#include <defaultnormal_vertex>', THREE.ShaderChunk.defaultnormal_vertex.replaceAll('instanceMatrix', 'iM'))
      .replace('#include <project_vertex>', THREE.ShaderChunk.project_vertex.replaceAll('instanceMatrix', 'iM'))
      .replace('#include <worldpos_vertex>', THREE.ShaderChunk.worldpos_vertex.replaceAll('instanceMatrix', 'iM'))
  }
  material.customProgramCacheKey = () => 'belt-orbit'
  return material
}

function asteroidBelt(count, time) {
  const rand = mulberry32(99)
  const geo = new THREE.IcosahedronGeometry(1, 1)
  const pos = geo.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const s = 0.75 + rand() * 0.5
    pos.setXYZ(i, pos.getX(i) * s, pos.getY(i) * s * 0.8, pos.getZ(i) * s)
  }
  geo.computeVertexNormals()
  const mat = orbiting(new THREE.MeshStandardMaterial({ color: 0x7a6d62, roughness: 0.95, metalness: 0.05, flatShading: true }), time)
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
    // far more small rocks than large ones, as in a real belt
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
  const time = { value: 0 }
  const air = quality === 'low' ? 'glow' : 'scatter'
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
    const planet = createPlanet(body, { detail: quality === 'low' ? 0.6 : 1, air })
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

  const belt = asteroidBelt(quality === 'low' ? 700 : 1800, time)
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
    // the real maps and the scanned asteroid (spaceAssets.js), once they have arrived
    applyAssets({ maps, asteroid }) {
      for (const p of planets) p.setMaps(maps)
      const old = [belt.geometry, belt.material]
      belt.geometry = asteroid.geometry
      belt.material = orbiting(new THREE.MeshStandardMaterial({
        map: asteroid.material.map,
        normalMap: asteroid.material.normalMap,
        roughness: 0.97,
        metalness: 0,
      }), time)
      // asteroids are dark: most reflect a tenth or less of the light that falls on them
      const c = new THREE.Color()
      for (let i = 0; i < belt.count; i++) {
        belt.getColorAt(i, c)
        belt.setColorAt(i, c.multiplyScalar(0.55))
      }
      belt.instanceColor.needsUpdate = true
      old.forEach(o => o.dispose())
    },
    update(t, dt, camera) {
      time.value = t
      stars.position.copy(camera.position)
      stars.material.uniforms.uTime.value = t
      sun.update(t, camera)
      for (const p of planets) p.update(t, dt, origin, null, camera)
    },
  }
}
