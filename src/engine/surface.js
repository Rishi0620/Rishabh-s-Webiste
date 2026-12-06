import * as THREE from 'three'
import { BODIES, TYPES, orbitPosition, surfaceRadius } from '../data/system'
import { createHeightField, withPlazas, buildTerrain, slopeAt } from './terrain'
import { createPlanet, createRing } from './bodies'
import { createStars } from './sky'
import { createSurfaceSky } from './surfaceSky'
import { AIR } from './air'
import { withSurfaceDetail, groundMaterial, dustedRock, waterMaterial, lavaMaterial, beamMaterial, createWeather } from './materials'
import { loadWorldAssets } from './assets'
import { createGrass, withFoliage } from './grass'
import { createPebbles } from './pebbles'
import { createNoise3D, mulberry32 } from './noise'

// ── A world's surface ─────────────────────────────────────────────────────────
// A small planet you can walk all the way round. The landing site is placed in the late
// afternoon, with the beacons in a ring around it. The scene uses the star system's own
// directions, so the sun and the other worlds hang in the sky where they really are.

export const EYE_HEIGHT = 1.7
// half the walker's width, kept clear of anything solid
const BODY_RADIUS = 0.35
const UP = new THREE.Vector3(0, 1, 0)
const SUN_ELEVATION = 0.29 // ~17° above the horizon at the landing site

const skyVertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const skyFragment = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uUp;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunset;
uniform float uDensity;
uniform float uSunDisc;
uniform samplerCube uNebula;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float sunH = dot(uUp, uSunDir);
  float h = dot(d, uUp);
  float day = smoothstep(-0.22, 0.16, sunH);
  float hp = max(h, 0.0);

  vec3 sky = mix(uHorizon, uZenith, pow(hp, 0.45));
  // warm the sky around the sun when it is low
  float low = 1.0 - smoothstep(0.0, 0.5, abs(sunH + 0.04));
  vec3 flatD = normalize(d - uUp * h + 1e-4);
  vec3 flatSun = normalize(uSunDir - uUp * sunH + 1e-4);
  float towardSun = pow(max(dot(flatD, flatSun), 0.0), 3.0);
  float band = pow(1.0 - hp, 5.0);
  sky = mix(sky, uSunset, low * band * (0.2 + 0.8 * towardSun));
  sky = mix(sky, uHorizon * 0.5, smoothstep(0.0, -0.2, h));
  sky *= day * uDensity;

  float mu = max(dot(d, uSunDir), 0.0);
  vec3 sunCol = vec3(1.0, 0.93, 0.82);
  vec3 glowTint = mix(vec3(1.0), uSunset * 1.3, low * 0.6);
  sky += sunCol * glowTint * (pow(mu, 28.0) * 0.16 + pow(mu, 400.0) * 0.9) * max(uDensity, 0.15) * (0.3 + 0.7 * day);
  sky += sunCol * smoothstep(0.99955, 0.99972, mu) * 6.0 * uSunDisc;

  // with no air the sky stays black by day, but eyes adapted to sunlit ground lose the faint glow
  float night = 1.0 - day * mix(0.8, 1.0, uDensity);
  sky += textureCube(uNebula, d).rgb * night * 1.5;
  gl_FragColor = vec4(sky, 1.0);
}
`

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

// local north and east at a point on the sphere (north = towards the world's +Y pole)
export function tangentFrame(n, north = new THREE.Vector3(), east = new THREE.Vector3()) {
  north.copy(UP).addScaledVector(n, -n.dot(UP))
  if (north.lengthSq() < 1e-6) north.set(0, 0, 1).addScaledVector(n, -n.z)
  north.normalize()
  east.crossVectors(north, n).normalize()
  return { north, east }
}

// the point at `angle` radians from n, heading `azimuth` (0 = north, +π/2 = east)
function travel(n, azimuth, angle) {
  const { north, east } = tangentFrame(n)
  const t = north.multiplyScalar(Math.cos(azimuth)).addScaledVector(east, Math.sin(azimuth))
  return n.clone().multiplyScalar(Math.cos(angle)).addScaledVector(t, Math.sin(angle)).normalize()
}

function alignTo(n, yaw, q = new THREE.Quaternion()) {
  q.setFromUnitVectors(UP, n)
  return q.multiply(new THREE.Quaternion().setFromAxisAngle(UP, yaw))
}

function labelTexture(kicker, title, accent) {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.shadowColor = 'rgba(0,0,0,.65)'
  ctx.shadowBlur = 18
  ctx.font = "500 38px 'JetBrains Mono', monospace"
  ctx.fillStyle = accent
  ctx.fillText(kicker.split('').join(String.fromCharCode(8202)), 512, 62)
  let size = 96
  ctx.font = `600 ${size}px 'Space Grotesk', sans-serif`
  while (ctx.measureText(title).width > 960 && size > 40) {
    size -= 4
    ctx.font = `600 ${size}px 'Space Grotesk', sans-serif`
  }
  ctx.fillStyle = '#ffffff'
  ctx.fillText(title, 512, 160)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

// the landing pad's console screen
function consoleTexture(planetName, accent) {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 600
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#03080c'
  ctx.fillRect(0, 0, 1024, 600)
  ctx.globalAlpha = 0.12
  ctx.strokeStyle = accent
  ctx.lineWidth = 1
  for (let x = 0; x <= 1024; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 600); ctx.stroke() }
  for (let y = 0; y <= 600; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(1024, y); ctx.stroke() }
  ctx.globalAlpha = 1
  ctx.lineWidth = 6
  ctx.strokeRect(14, 14, 996, 572)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = accent
  ctx.font = "500 34px 'JetBrains Mono', monospace"
  ctx.fillText(`LANDING PAD  ·  ${planetName}`, 512, 92)
  ctx.fillStyle = '#ffffff'
  ctx.font = "600 104px 'Space Grotesk', sans-serif"
  ctx.fillText('RETURN TO', 512, 236)
  ctx.fillText('ORBIT', 512, 348)
  ctx.fillStyle = accent
  ctx.font = "600 42px 'JetBrains Mono', monospace"
  ctx.fillText('▲  CLICK TO LAUNCH', 512, 462)
  ctx.globalAlpha = 0.6
  ctx.font = "400 26px 'JetBrains Mono', monospace"
  ctx.fillText('ASCENT VECTOR LOCKED  ·  FUEL 100%', 512, 536)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

function rockGeometry(seed) {
  const noise = createNoise3D(seed)
  const geo = new THREE.IcosahedronGeometry(1, 2)
  const pos = geo.attributes.position
  const v = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i)
    const k = 1 + noise(v.x * 1.3, v.y * 1.3, v.z * 1.3) * 0.32 + noise(v.x * 3.1, v.y * 3.1, v.z * 3.1) * 0.12
    v.multiplyScalar(k)
    v.y *= 0.68
    pos.setXYZ(i, v.x, v.y, v.z)
  }
  geo.computeVertexNormals()
  return geo
}

export function buildSurface({ renderer, body, stations, accent, nebula, starGeometry, pixelRatio, quality }) {
  const type = TYPES[body.type]
  const sky = type.sky
  const R = surfaceRadius(body)
  const rand = mulberry32(body.seed * 131)
  const low = quality === 'low'
  const scene = new THREE.Scene()
  const disposables = []

  // ── where things are ──────────────────────────────────────────────────────
  const tmp = orbitPosition(body)
  const planetPos = new THREE.Vector3(tmp.x, tmp.y, tmp.z)
  const sunDir = planetPos.clone().negate().normalize()

  const field = createHeightField(body.type, body.seed)
  const sea = field.sea
  const dry = (h, margin) => sea === null || h > sea + margin

  // a ringed world's ring plane, so the landing site can be where the rings arch across the sky
  const ringNormal = body.ring
    ? new THREE.Vector3(0, 0, 1).applyEuler(new THREE.Euler(-Math.PI / 2 + body.ring.tilt, 0.25, 0))
    : null

  // landing site: on the ring where the sun is low, on dry, gentle ground away from the poles
  const u = new THREE.Vector3().crossVectors(sunDir, UP).normalize()
  const w = new THREE.Vector3().crossVectors(sunDir, u).normalize()
  const ringAngle = (20 + stations.length * 0.9) / R
  let best = null
  for (let k = 0; k < 48; k++) {
    const th = (k / 48) * Math.PI * 2
    const n = sunDir.clone().multiplyScalar(SUN_ELEVATION)
      .addScaledVector(u, Math.cos(th) * Math.sqrt(1 - SUN_ELEVATION ** 2))
      .addScaledVector(w, Math.sin(th) * Math.sqrt(1 - SUN_ELEVATION ** 2))
      .normalize()
    const h = field.raw(n.x, n.y, n.z)
    let score = dry(h, 2.5) ? 0 : -50
    // lowland, not a snowy summit
    if (sea !== null) score -= Math.max(0, h - 8) * 1.5
    score -= slopeAt(field.raw, R, n) * 6 + Math.abs(n.y) * 2
    if (ringNormal) score -= Math.abs(Math.abs(n.dot(ringNormal)) - 0.5) * 6
    for (let j = 0; j < 8; j++) {
      const m = travel(n, (j / 8) * Math.PI * 2, ringAngle)
      if (dry(field.raw(m.x, m.y, m.z), 0.5)) score += 1.5
    }
    if (!best || score > best.score) best = { n, score }
  }
  const spawnN = best.n

  // beacons: evenly round the landing site, the first one with the sun ahead and to the right
  const { north: sN, east: sE } = tangentFrame(spawnN)
  const sunT = sunDir.clone().addScaledVector(spawnN, -sunDir.dot(spawnN))
  const sunAz = Math.atan2(sunT.dot(sE), sunT.dot(sN))
  const count = stations.length
  let bestAz = sunAz - 0.9
  let bestScore = -Infinity
  for (let k = 0; k < 24; k++) {
    const az0 = sunAz - 0.9 + (k / 24) * ((Math.PI * 2) / count)
    let score = -Math.abs(k / 24) * 2
    for (let j = 0; j < count; j++) {
      const m = travel(spawnN, az0 + (j / count) * Math.PI * 2, ringAngle)
      if (dry(field.raw(m.x, m.y, m.z), 0.5)) score += 3
      score -= slopeAt(field.raw, R, m) * 4
    }
    if (score > bestScore) { bestScore = score; bestAz = az0 }
  }
  const siteDirs = stations.map((_, j) => travel(spawnN, bestAz + (j / count) * Math.PI * 2, ringAngle))
  // the landing pad sits just behind where you touch down, so you start out facing the beacons
  const padN = travel(spawnN, bestAz + Math.PI, 7 / R)
  const spawnLevel = field.raw(spawnN.x, spawnN.y, spawnN.z)

  const height = withPlazas(field, [
    { n: spawnN, radius: 6, level: spawnLevel },
    { n: padN, radius: 7, level: spawnLevel },
    ...siteDirs.map(n => ({ n, radius: 5 })),
  ], R)

  const groundAt = (n) => {
    const h = height(n.x, n.y, n.z)
    if (sea === null) return h
    return Math.max(h, sea - (type.sea === 'water' ? 0.55 : -0.05))
  }

  // ── sky ───────────────────────────────────────────────────────────────────
  // desktop: the world's air, marched per pixel (surfaceSky.js); phones: a painted gradient
  const groundTint = new THREE.Color(type.sea === 'lava' ? '#ff5a20' : type.palette[1])
  const physical = !low
  const air = physical ? createSurfaceSky({ type: body.type, sunDir, up: spawnN, R, nebula, renderer }) : null
  const skyUniforms = {
    uSunDir: { value: sunDir },
    uUp: { value: spawnN.clone() },
    uZenith: { value: new THREE.Color(sky.zenith) },
    uHorizon: { value: new THREE.Color(sky.horizon) },
    uSunset: { value: new THREE.Color(sky.sunset) },
    uDensity: { value: sky.density },
    uSunDisc: { value: 1 },
    uNebula: { value: nebula.texture },
  }
  const skyDome = air ? air.dome : new THREE.Mesh(
    new THREE.SphereGeometry(2400, 64, 32),
    new THREE.ShaderMaterial({ uniforms: skyUniforms, vertexShader: skyVertex, fragmentShader: skyFragment, side: THREE.BackSide, depthWrite: false })
  )
  // drawn after the ground (it is further than anything on it), so its shader only runs where sky shows
  skyDome.renderOrder = 1
  skyDome.frustumCulled = false
  scene.add(skyDome)

  const stars = createStars(starGeometry, pixelRatio)
  // stars twinkle through air, and the thicker the air the more
  stars.material.uniforms.uTwinkle.value = Math.min(1, sky.density)
  scene.add(stars)

  // reflections and ambient light: the landing site's own sky, so metal, water and shade take its colours
  let envTarget = null
  // what the ground below the horizon sends back up: its colour, lit by the sun and the sky
  const bounce = new THREE.Color()
  const groundBounce = (sunH, sunCol) => bounce.copy(groundTint).convertSRGBToLinear()
    .multiplyScalar(0.06).multiply(new THREE.Color(sunCol).multiplyScalar(Math.max(sunH, 0) * 3.1 / Math.PI + 0.25))
  if (air) {
    const sunH0 = spawnN.dot(sunDir)
    scene.environment = air.environment(spawnN, groundBounce(sunH0, air.sunColor(sunH0)))
  } else {
    const pmrem = new THREE.PMREMGenerator(renderer)
    const envScene = new THREE.Scene()
    const envSky = new THREE.Mesh(
      new THREE.SphereGeometry(100, 48, 24),
      new THREE.ShaderMaterial({
        uniforms: { ...skyUniforms, uUp: { value: spawnN.clone() }, uSunDisc: { value: 0 } },
        vertexShader: skyVertex,
        fragmentShader: skyFragment,
        side: THREE.BackSide,
        depthWrite: false,
      })
    )
    envScene.add(envSky)
    envTarget = pmrem.fromScene(envScene, 0.02, 0.1, 1000)
    envSky.geometry.dispose()
    envSky.material.dispose()
    pmrem.dispose()
    scene.environment = envTarget.texture
  }

  // haze: on desktop the post pass fades distant ground into the sky behind it (post.js)
  if (type.fog > 0 && !air) scene.fog = new THREE.FogExp2(new THREE.Color(sky.horizon), type.fog)
  const airParams = AIR[body.type]
  const atmosphere = air ? {
    sky: air.cube,
    // per colour, distant things go blue in clear air and the colour of the dust in dusty air
    ext: airParams
      ? new THREE.Vector3(...[0, 1, 2].map(i => airParams.tauR[i] + airParams.tauM[i] * (1 - airParams.ssa[i] * airParams.g ** 2)))
        .multiplyScalar(0.45 * type.fog / (airParams.tauR[1] + airParams.tauM[1] * (1 - airParams.ssa[1] * airParams.g ** 2)))
      : new THREE.Vector3(),
    haze: type.fog > 0 ? 1 : 0,
    sunDir,
    sunColor: new THREE.Color(),
    mieG: airParams?.g ?? 0.76,
    mieK: { ocean: 0.08, mars: 0.12, volcanic: 0.12, ice: 0.06, desert: 0.1 }[body.type] ?? 0,
    shafts: { ocean: 0.2, mars: 0.16, volcanic: 0.2, ice: 0.12, desert: 0.16 }[body.type] ?? 0,
    ao: 0.85,
  } : null

  // other worlds where they really are, drawn larger than life
  const skyBodies = []
  for (const other of BODIES) {
    if (other === body) continue
    const op = orbitPosition(other)
    const rel = new THREE.Vector3(op.x, op.y, op.z).sub(planetPos)
    const dist = rel.length()
    const dir = rel.normalize()
    const planet = createPlanet(other, { detail: 0.45, moons: false, air: low ? 'glow' : 'scatter' })
    const place = 1500
    const scale = Math.min(60, Math.max(7, (other.radius / dist) * place * 5)) / other.radius
    planet.group.position.copy(dir).multiplyScalar(place)
    planet.group.scale.setScalar(scale)
    const sunFromIt = new THREE.Vector3(op.x, op.y, op.z).normalize().multiplyScalar(-1e6).add(planet.group.position)
    scene.add(planet.group)
    skyBodies.push({ planet, sunPos: sunFromIt })
  }
  const veil = new THREE.Vector4()

  // this world's own rings, arching across the sky
  let ownRing = null
  if (body.ring) {
    const ringShared = {
      uSunPos: { value: sunDir.clone().multiplyScalar(1e6) },
      uSunColor: { value: new THREE.Color(1, 0.95, 0.88) },
      uTime: { value: 0 },
      uSeed: { value: new THREE.Vector3() },
      uVeil: { value: new THREE.Vector4() },
    }
    ownRing = createRing({ body, planetR: R, inner: R * 3.2, outer: R * 5.6, shared: ringShared })
    scene.add(ownRing)
  }

  // ── light ─────────────────────────────────────────────────────────────────
  const sunLight = new THREE.DirectionalLight(0xffffff, 3)
  sunLight.castShadow = true
  sunLight.shadow.mapSize.setScalar(low ? 1024 : 2048)
  const sc = sunLight.shadow.camera
  sc.left = -42; sc.right = 42; sc.top = 42; sc.bottom = -42; sc.near = 1; sc.far = 260
  sunLight.shadow.bias = -0.0004
  sunLight.shadow.normalBias = 0.05
  scene.add(sunLight, sunLight.target)

  const hemi = new THREE.HemisphereLight(new THREE.Color(sky.zenith), groundTint, 0.3)
  scene.add(hemi)

  // ── ground ────────────────────────────────────────────────────────────────
  const terrainGeo = buildTerrain({ type: body.type, seed: body.seed, palette: type.palette, height, R, level: low ? 6 : 7 })
  const terrainMat = withSurfaceDetail(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: body.type === 'ice' ? 0.55 : 0.94, metalness: 0 }),
    { bump: body.type === 'desert' ? 0.18 : 0.38, freq: 0.9, colorVar: 0.3 }
  )
  const terrain = new THREE.Mesh(terrainGeo, terrainMat)
  terrain.receiveShadow = true
  scene.add(terrain)

  let water = null
  let lava = null
  if (type.sea === 'water') {
    water = waterMaterial(new THREE.Color('#0e4a68'))
    const m = new THREE.Mesh(new THREE.SphereGeometry(R + sea, low ? 128 : 192, low ? 96 : 144), water.material)
    m.receiveShadow = true
    scene.add(m)
  } else if (type.sea === 'lava') {
    lava = lavaMaterial()
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(R + sea, low ? 128 : 192, low ? 96 : 144), lava))
  }

  // ── scenery ───────────────────────────────────────────────────────────────
  const sites = [{ n: spawnN, r: 8 }, { n: padN, r: 9 }, ...siteDirs.map(n => ({ n, r: 7 }))]
  // trails: the way from the landing site to every beacon, and between neighbouring beacons, stays clear
  const trail = []
  const trailSegments = []
  const lay = (a, b) => {
    const ang = Math.acos(Math.min(1, a.dot(b)))
    const steps = Math.ceil((ang * R) / 2)
    for (let k = 0; k <= steps; k++) {
      const t = k / steps
      trail.push(a.clone().multiplyScalar(Math.sin((1 - t) * ang)).addScaledVector(b, Math.sin(t * ang)).divideScalar(Math.sin(ang)))
      if (k > 0) trailSegments.push([trail[trail.length - 2], trail[trail.length - 1]])
    }
  }
  siteDirs.forEach((n, i) => {
    lay(spawnN, n)
    if (count > 2) lay(n, siteDirs[(i + 1) % count])
  })
  const trailCos = Math.cos(3 / R)
  // how big something here can be without spilling onto a trail, the landing site, the pad or a plinth
  const keep = [{ n: spawnN, r: 3 }, { n: padN, r: 6.5 }, ...siteDirs.map(n => ({ n, r: 4.5 }))]
  const roomAt = (n) => {
    let room = Infinity
    for (const t of trail) room = Math.min(room, R * Math.acos(Math.min(1, t.dot(n))) - 2)
    for (const k of keep) room = Math.min(room, R * Math.acos(Math.min(1, k.n.dot(n))) - k.r)
    return room
  }

  // things you can't walk through: a footprint radius around a direction from the centre
  const colliders = []
  const solid = (n, r) => {
    const a = (r + BODY_RADIUS) / R
    colliders.push({ n: n.clone(), cos: Math.cos(a), sin: Math.sin(a) })
  }
  const capDir = (center, maxAngle) => {
    const ct = 1 - rand() * (1 - Math.cos(maxAngle))
    const st = Math.sqrt(1 - ct * ct)
    const phi = rand() * Math.PI * 2
    const { north, east } = tangentFrame(center)
    return center.clone().multiplyScalar(ct)
      .addScaledVector(north, Math.cos(phi) * st)
      .addScaledVector(east, Math.sin(phi) * st)
      .normalize()
  }
  const scatter = (count, opts, place) => {
    let placed = 0
    for (let tries = 0; placed < count && tries < count * 14; tries++) {
      const n = capDir(spawnN, rand() < 0.75 ? 1.0 : Math.PI)
      const h = height(n.x, n.y, n.z)
      if (!dry(h, opts.above ?? 0.4)) continue
      if (opts.maxH !== undefined && h > opts.maxH) continue
      if (opts.minH !== undefined && h < opts.minH) continue
      if (sites.some(s => s.n.dot(n) > Math.cos(s.r / R))) continue
      if (trail.some(t => t.dot(n) > trailCos)) continue
      if (opts.maxSlope !== undefined && slopeAt(height, R, n) > opts.maxSlope) continue
      place(n, h, placed++)
    }
    return placed
  }

  const m4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const sv = new THREE.Vector3()
  const pv = new THREE.Vector3()
  const col = new THREE.Color()

  // boulders, everywhere
  const rockMat = withSurfaceDetail(
    new THREE.MeshStandardMaterial({ color: new THREE.Color(type.palette[body.type === 'ice' ? 2 : 4]).multiplyScalar(1.1), roughness: 0.92 }),
    { bump: 0.25, freq: 2.2, colorVar: 0.35 }
  )
  const rockCount = low ? 140 : (body.type === 'moon' ? 420 : 300)
  const rocks = new THREE.InstancedMesh(rockGeometry(body.seed), rockMat, rockCount)
  rocks.castShadow = true
  rocks.receiveShadow = true
  const placedRocks = scatter(rockCount, { above: 0.3 }, (n, h, i) => {
    // big boulders out in the open, only stones by the paths
    const s = Math.max(0.2, Math.min(0.25 + Math.pow(rand(), 3.5) * 2.6, roomAt(n) / 1.3))
    pv.copy(n).multiplyScalar(R + h - s * 0.25)
    alignTo(n, rand() * 6.28, q)
    sv.set(s * (0.8 + rand() * 0.5), s * (0.7 + rand() * 0.6), s * (0.8 + rand() * 0.5))
    rocks.setMatrixAt(i, m4.compose(pv, q, sv))
    // a stone you can step over is no obstacle; anything above knee height is
    if (sv.y * 0.66 - s * 0.25 > 0.4) solid(n, Math.max(sv.x, sv.z) * 0.85)
    rocks.setColorAt(i, col.setScalar(0.75 + rand() * 0.4))
  })
  rocks.count = placedRocks
  scene.add(rocks)

  // forests on the ocean world
  let forest = null
  if (body.type === 'ocean') {
    const treeCount = low ? 260 : 700
    const canopyGeo = new THREE.ConeGeometry(1, 2.8, 7, 1).translate(0, 2.4, 0)
    const trunkGeo = new THREE.CylinderGeometry(0.13, 0.2, 1.3, 5).translate(0, 0.6, 0)
    const canopy = new THREE.InstancedMesh(canopyGeo, withSurfaceDetail(new THREE.MeshStandardMaterial({ color: '#2f5a2a', roughness: 0.85 }), { bump: 0.35, freq: 1.4, colorVar: 0.25 }), treeCount)
    const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: '#4a3424', roughness: 0.95 }), treeCount)
    canopy.castShadow = trunks.castShadow = true
    canopy.receiveShadow = true
    const placed = scatter(treeCount, { above: 1.4, maxH: 9.5, maxSlope: 0.2 }, (n, h, i) => {
      const s = 0.7 + rand() * 0.9
      pv.copy(n).multiplyScalar(R + h - 0.15)
      alignTo(n, rand() * 6.28, q)
      sv.set(s, s * (0.85 + rand() * 0.5), s)
      m4.compose(pv, q, sv)
      canopy.setMatrixAt(i, m4)
      trunks.setMatrixAt(i, m4)
      canopy.setColorAt(i, col.setHSL(0.27 + rand() * 0.07, 0.35 + rand() * 0.2, 0.42 + rand() * 0.16))
      // the trunk and the stiff lower boughs
      solid(n, s * 0.75)
    })
    canopy.count = trunks.count = placed
    scene.add(canopy, trunks)
    forest = { canopy, trunks }
  }

  // ice spires
  let spires = null
  if (body.type === 'ice') {
    const crystalCount = low ? 80 : 180
    const crystals = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ color: '#cfefff', emissive: '#2a8cc8', emissiveIntensity: 0.45, roughness: 0.12, metalness: 0.1 }),
      crystalCount
    )
    crystals.castShadow = crystals.receiveShadow = true
    const spots = []
    const placed = scatter(crystalCount, {}, (n, h, i) => {
      // sized so even the photo-real clusters (1.5 times as wide) stay off the trails
      const s = Math.max(0.25, Math.min(0.3 + Math.pow(rand(), 2) * 1.4, roomAt(n) / 1.5))
      const tall = 2.2 + rand() * 1.6
      pv.copy(n).multiplyScalar(R + h + s * 0.6)
      alignTo(n, rand() * 6.28, q)
      q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler((rand() - 0.5) * 0.6, 0, (rand() - 0.5) * 0.6)))
      sv.set(s * 0.45, s * tall, s * 0.45)
      crystals.setMatrixAt(i, m4.compose(pv, q, sv))
      spots.push({ n: n.clone(), h, s, tall, collider: colliders.length })
      solid(n, s * 0.45)
    })
    crystals.count = placed
    scene.add(crystals)
    spires = { mesh: crystals, spots }
  }

  // a meadow on the ocean world: grass wherever the ground is grassy (see GROUND_RULES.ocean)
  const grass = body.type === 'ocean' && !low ? createGrass({
    R,
    height: (n) => height(n.x, n.y, n.z),
    seed: body.seed,
    growth: (n, h, slope) => {
      const tilt = 1 - 1 / Math.sqrt(1 + slope * slope)
      return smooth(1.3, 2.3, h) * (1 - smooth(0.08, 0.2, tilt)) * (1 - smooth(8, 10.5, h))
    },
    paths: trailSegments,
    clearings: [{ n: padN, r: 6 }, ...siteDirs.map(n => ({ n, r: 3.8 }))],
  }) : null
  if (grass) scene.add(grass.mesh)
  let pebbles = null // the rocky worlds' loose stones, once their model arrives (see applyAssets)

  const weatherKind = { ice: 'snow', mars: 'dust', desert: 'dust', volcanic: 'embers' }[body.type]
  const weather = weatherKind ? createWeather({ kind: weatherKind, count: low ? 700 : 1600, pixelRatio }) : null
  const weatherGroup = new THREE.Group()
  if (weather) {
    weatherGroup.add(weather)
    scene.add(weatherGroup)
  }
  const ash = body.type === 'volcanic' ? createWeather({ kind: 'ash', count: low ? 400 : 900, pixelRatio }) : null
  if (ash) weatherGroup.add(ash)

  // ── landing pad ───────────────────────────────────────────────────────────
  const metal = new THREE.MeshStandardMaterial({ color: '#56616d', roughness: 0.34, metalness: 0.75 })
  const glow = (hex, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), toneMapped: true })
  const accentGlow = glow(accent, 1.3)
  const padGround = groundAt(padN)
  const pad = new THREE.Group()
  pad.position.copy(padN).multiplyScalar(R + padGround)
  pad.quaternion.copy(alignTo(padN, 0))
  const deck = new THREE.MeshStandardMaterial({ color: '#2b333b', roughness: 0.62, metalness: 0.5 })
  const padDeck = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.6, 0.36, 8), deck)
  padDeck.position.y = 0.12
  padDeck.receiveShadow = padDeck.castShadow = true
  const padRing = new THREE.Mesh(new THREE.TorusGeometry(4.4, 0.035, 6, 64), accentGlow)
  padRing.rotation.x = Math.PI / 2
  padRing.position.y = 0.32
  const padH = new THREE.Mesh(new THREE.RingGeometry(1.2, 1.45, 6), accentGlow)
  padH.rotation.x = -Math.PI / 2
  padH.position.y = 0.31
  pad.add(padDeck, padRing, padH)
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.2, 6), metal)
    post.position.set(Math.cos(a) * 5, 0.8, Math.sin(a) * 5)
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), glow('#ff4a3a', 4))
    bulb.position.set(Math.cos(a) * 5, 1.45, Math.sin(a) * 5)
    bulb.userData.blink = i
    pad.add(post, bulb)
  }
  scene.add(pad)
  pad.updateMatrixWorld()
  pad.children.forEach(c => { if (c.userData.blink !== undefined) solid(c.getWorldPosition(new THREE.Vector3()).normalize(), 0.12) })

  // ── launch console: at the pad's edge, facing the beacons; look at it and click to return to orbit
  const toSpawn = spawnN.clone().addScaledVector(padN, -spawnN.dot(padN)).normalize()
  const consoleN = padN.clone().multiplyScalar(Math.cos(3.4 / R)).addScaledVector(toSpawn, Math.sin(3.4 / R)).normalize()
  const consoleFace = spawnN.clone().addScaledVector(consoleN, -spawnN.dot(consoleN)).normalize()
  // where you stand to use it, just in front of the screen
  const consoleSpot = consoleN.clone().multiplyScalar(Math.cos(2.4 / R)).addScaledVector(consoleFace, Math.sin(2.4 / R)).normalize()
  const launch = new THREE.Group()
  launch.position.copy(consoleN).multiplyScalar(R + padGround + 0.3)
  launch.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
    new THREE.Vector3().crossVectors(consoleN, consoleFace), consoleN, consoleFace))
  const pedestal = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.05, 0.7), metal)
  pedestal.position.y = 0.52
  pedestal.castShadow = pedestal.receiveShadow = true
  // screen and its frame share one tilted mount, so the screen always sits in front of the frame
  const mount = new THREE.Group()
  mount.position.set(0, 1.56, 0)
  mount.rotation.x = -0.6
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(1.86, 1.14, 0.08), metal)
  bezel.position.z = -0.05
  bezel.castShadow = true
  const screenMat = new THREE.MeshBasicMaterial({ map: consoleTexture(body.name, accent), color: new THREE.Color(1.15, 1.15, 1.15) })
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.0), screenMat)
  screen.position.z = 0.002
  mount.add(bezel, screen)
  const arrowMat = glow(accent, 2.4)
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.42, 4), arrowMat)
  arrow.position.y = 2.6
  const arrowRing = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.018, 6, 48), arrowMat)
  arrowRing.position.y = 2.45
  arrowRing.rotation.x = Math.PI / 2
  pedestal.userData.pad = screen.userData.pad = bezel.userData.pad = true
  launch.add(pedestal, mount, arrow, arrowRing)
  scene.add(launch)
  solid(consoleN, 0.8)

  // a pale column of light over the pad, so you can find your way back from anywhere
  const padBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 160, 14, 1, true).translate(0, 80, 0), beamMaterial('#ffe8c2'))
  padBeam.position.y = 0.4
  padBeam.frustumCulled = false
  pad.add(padBeam)

  // ── beacons ───────────────────────────────────────────────────────────────
  const baseGeo = new THREE.CylinderGeometry(3.1, 3.5, 0.5, 6)
  const pylonGeo = new THREE.CylinderGeometry(0.3, 0.6, 5.4, 4)
  const pylonEdges = new THREE.EdgesGeometry(pylonGeo)
  const coreGeo = new THREE.IcosahedronGeometry(0.62, 0)
  const ringGeo = new THREE.TorusGeometry(1.25, 0.035, 6, 72)
  const beamGeo = new THREE.CylinderGeometry(0.16, 0.16, 160, 14, 1, true).translate(0, 80, 0)
  const floorRingGeo = new THREE.RingGeometry(3.75, 3.95, 72)
  const edgeMat = new THREE.LineBasicMaterial({ color: new THREE.Color(accent).multiplyScalar(2.2) })
  const coreMat = glow(accent, 3.2)
  const ringMat = glow(accent, 2.2)
  const floorMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(accent).multiplyScalar(1.6), transparent: true, opacity: 0.8 })
  const pickables = [pedestal, screen, bezel]

  const beacons = stations.map((st, i) => {
    const n = siteDirs[i]
    const g = groundAt(n)
    const group = new THREE.Group()
    group.position.copy(n).multiplyScalar(R + g)
    // turn each beacon's face towards the landing site
    const toPad = spawnN.clone().addScaledVector(n, -spawnN.dot(n)).normalize()
    const { north, east } = tangentFrame(n)
    group.quaternion.copy(alignTo(n, -Math.atan2(toPad.dot(east), toPad.dot(north)) + Math.PI))

    const base = new THREE.Mesh(baseGeo, metal)
    base.position.y = 0.15
    base.castShadow = base.receiveShadow = true
    const pylon = new THREE.Mesh(pylonGeo, metal)
    pylon.position.y = 3.1
    pylon.rotation.y = Math.PI / 4
    pylon.castShadow = true
    const edges = new THREE.LineSegments(pylonEdges, edgeMat)
    edges.position.copy(pylon.position)
    edges.rotation.copy(pylon.rotation)
    const core = new THREE.Mesh(coreGeo, coreMat)
    core.position.y = 7
    const ringA = new THREE.Mesh(ringGeo, ringMat)
    const ringB = new THREE.Mesh(ringGeo, ringMat)
    ringA.position.y = ringB.position.y = 7
    const beam = new THREE.Mesh(beamGeo, beamMaterial(accent))
    beam.position.y = 7
    beam.frustumCulled = false
    const floorRing = new THREE.Mesh(floorRingGeo, floorMat)
    floorRing.rotation.x = -Math.PI / 2
    floorRing.position.y = 0.06

    const label = new THREE.Sprite(new THREE.SpriteMaterial({
      map: labelTexture(`BEACON ${String(i + 1).padStart(2, '0')} / ${String(count).padStart(2, '0')}`, st.title, accent),
      transparent: true,
      depthWrite: false,
      fog: false,
    }))
    label.scale.set(8, 2, 1)
    label.position.y = 9.4

    pylon.userData.stationIndex = core.userData.stationIndex = base.userData.stationIndex = i
    pickables.push(pylon, core, base)
    group.add(base, pylon, edges, core, ringA, ringB, beam, floorRing, label)
    // the pylon and its buttress fins; the plinth itself is a step you climb onto
    solid(n, 1.35)
    scene.add(group)
    return { group, base, pylon, edges, core, ringA, ringB, beam, label, n, ground: g, phase: rand() * 6.28 }
  })

  // where your feet rest: the pad deck and beacon plinths, the ground, or treading water with your eyes just above it
  const platforms = [
    { n: padN, cos: Math.cos(5.1 / R), top: padGround + 0.3 },
    ...beacons.map(b => ({ n: b.n, cos: Math.cos(3.2 / R), top: b.ground + 0.4 })),
  ]
  const floorAt = (n) => {
    for (const p of platforms) if (n.dot(p.n) > p.cos) return p.top
    const h = height(n.x, n.y, n.z)
    if (type.sea === 'water') return Math.max(h, sea - (EYE_HEIGHT - 0.3))
    if (type.sea === 'lava') return Math.max(h, sea + 0.05)
    return h
  }

  // three lights follow the nearest beacons, so every beacon can light its surroundings at night
  const lightPool = [0, 1, 2].map(() => {
    const l = new THREE.PointLight(new THREE.Color(accent), 30, 22, 1.6)
    scene.add(l)
    return l
  })

  // ── per frame ─────────────────────────────────────────────────────────────
  const up = new THREE.Vector3()
  const fogDay = new THREE.Color(sky.horizon)
  const fogNight = new THREE.Color('#05070c')
  const zenith = new THREE.Color(sky.zenith)
  const sunset = new THREE.Color(sky.sunset)
  const white = new THREE.Color(1, 0.96, 0.9)
  const lastPos = new THREE.Vector3().copy(spawnN).multiplyScalar(R)
  const invQ = new THREE.Quaternion()
  const delta = new THREE.Vector3()
  const order = beacons.map((_, i) => i)

  // padHover: 0 not looking at the console, 1 looking at it from afar, 2 looking at it within reach
  function update(t, dt, camera, { activeIndex = -1, hoverIndex = -1, padHover = 0 } = {}) {
    up.copy(camera.position).normalize()
    const sunH = up.dot(sunDir)
    const day = smooth(-0.22, 0.16, sunH)
    const lowSun = 1 - smooth(0, 0.5, Math.abs(sunH + 0.04))
    const density = sky.density

    skyUniforms.uUp.value.copy(up)
    air?.update(t, up)
    skyDome.position.copy(camera.position)
    stars.position.copy(camera.position)
    stars.material.uniforms.uTime.value = t
    // airless: the stars stay, dimmed by the glare of the sunlit ground
    stars.material.uniforms.uOpacity.value = 1 - day * Math.max(0.6, Math.min(1, density * 1.1))

    if (scene.fog) scene.fog.color.copy(fogNight).lerp(fogDay, day).lerp(sunset, lowSun * day * 0.25)

    sunLight.position.copy(camera.position).addScaledVector(sunDir, 120)
    sunLight.target.position.copy(camera.position)
    if (air) {
      // sunlight is what is left after crossing the air; the sky's cube map does the rest
      const sunCol = air.sunColor(sunH)
      sunLight.intensity = 3.1
      sunLight.color.copy(sunCol)
      atmosphere.sunColor.copy(sunCol).multiplyScalar(3.1)
      hemi.intensity = 0
      scene.environmentIntensity = 1
      const env = air.environment(up, groundBounce(sunH, sunCol))
      if (env) scene.environment = env
    } else {
      const sunUp = smooth(-0.05, 0.1, sunH)
      sunLight.intensity = 3.1 * sunUp
      sunLight.color.copy(white).lerp(sunset, lowSun * 0.35 * density)
      hemi.intensity = 0.08 + 0.3 * day
      hemi.color.copy(zenith).lerp(white, 0.35)
      scene.environmentIntensity = 0.12 + 0.88 * day
    }

    if (water) {
      water.time.value = t
      water.material.emissive.copy(fogDay).multiplyScalar(0.18 * day)
    }
    if (lava) lava.uniforms.uTime.value = t
    grass?.update(t, camera)
    pebbles?.update(camera)

    veil.set(fogDay.r, fogDay.g, fogDay.b, Math.min(0.82, day * density * 0.75))
    for (const sb of skyBodies) sb.planet.update(t, dt, sb.sunPos, veil, camera)
    if (ownRing) ownRing.material.uniforms.uVeil.value.set(fogDay.r, fogDay.g, fogDay.b, day * density * 0.2)

    // weather drifts in world space while the box follows the player
    if (weather) {
      weatherGroup.position.copy(camera.position)
      weatherGroup.quaternion.setFromUnitVectors(UP, up)
      invQ.copy(weatherGroup.quaternion).invert()
      delta.copy(camera.position).sub(lastPos).applyQuaternion(invQ)
      for (const p of weatherGroup.children) {
        p.material.uniforms.uTime.value = t
        p.material.uniforms.uShift.value.add(delta)
      }
    }
    lastPos.copy(camera.position)

    // idle below the bloom threshold; glows when you look at it, and pulses within reach
    const screenGlow = padHover === 2 ? 1.75 + Math.sin(t * 6) * 0.25 : padHover === 1 ? 1.45 : 1.15
    screenMat.color.setScalar(screenMat.color.r + (screenGlow - screenMat.color.r) * Math.min(1, dt * 8))
    arrow.rotation.y = t * (padHover === 2 ? 4 : 1.2)
    arrow.position.y = 2.6 + Math.sin(t * 2) * 0.08
    arrowRing.scale.setScalar(1 + (padHover === 2 ? 0.25 + Math.sin(t * 6) * 0.08 : 0))
    const pb = padBeam.material.uniforms
    pb.uTime.value = t
    pb.uIntensity.value = 0.55 + (1 - day) * 0.5

    pad.children.forEach(c => {
      if (c.userData.blink !== undefined) c.visible = Math.sin(t * 3 + c.userData.blink * 1.5) > -0.2
    })

    beacons.forEach((b, i) => {
      const hot = i === activeIndex ? 1 : i === hoverIndex ? 0.6 : 0
      b.core.rotation.set(t * 0.6 + b.phase, t * 0.9, 0)
      b.core.position.y = 7 + Math.sin(t * 1.4 + b.phase) * 0.18
      b.ringA.rotation.set(Math.PI / 2 + Math.sin(t * 0.5 + b.phase) * 0.4, t * 0.7, 0)
      b.ringB.rotation.set(t * 0.5, Math.PI / 3, t * 0.3)
      const s = 1 + hot * 0.25
      b.ringA.scale.setScalar(s)
      b.ringB.scale.setScalar(s)
      const bm = b.beam.material.uniforms
      bm.uTime.value = t
      bm.uIntensity.value += ((0.9 + hot * 1.8 + (1 - day) * 0.6) - bm.uIntensity.value) * Math.min(1, dt * 5)
    })

    const d2 = beacons.map(b => b.group.position.distanceToSquared(camera.position))
    order.sort((a, b) => d2[a] - d2[b])
    lightPool.forEach((l, k) => {
      const b = beacons[order[k]]
      if (!b) { l.visible = false; return }
      l.visible = true
      l.position.copy(b.n).multiplyScalar(R + b.ground + 7)
      l.intensity = 22 + (order[k] === activeIndex ? 30 : 0)
    })
  }

  // sprites share one geometry inside three.js, and the star field's is shared with space
  scene.traverse(o => { if (o.geometry && !o.isSprite && o.geometry !== starGeometry) disposables.push(o.geometry) })

  // ── photo-real assets, where this kind of world has them ─────────────────
  // The surface above is complete on its own; when the assets arrive (usually during the descent)
  // they take the place of the procedural ground, rocks, trees, console and beacons.
  let disposed = false
  const meshesOf = (root) => {
    const out = []
    root.traverse(o => { if (o.isMesh) out.push(o) })
    return out
  }
  const swapPickables = (gone, added) => {
    for (const o of gone) {
      const k = pickables.indexOf(o)
      if (k >= 0) pickables.splice(k, 1)
    }
    pickables.push(...added)
  }
  // a model placed in a group: the parts named 'accent' glow in this world's colour
  const placeModel = (model, parent, userData) => {
    const copy = model.clone()
    const parts = meshesOf(copy)
    for (const m of parts) {
      if (m.material.name === 'accent') m.material = ringMat
      m.castShadow = m.receiveShadow = true
      Object.assign(m.userData, userData)
    }
    parent.add(copy)
    return parts
  }

  function applyAssets({ models, ground }) {
    const old = terrain.material
    terrain.material = groundMaterial({ ground, R, type: body.type })
    old.dispose()

    const rock = meshesOf(models.rock)[0]
    rocks.material.dispose()
    rocks.geometry = rock.geometry
    rocks.material = dustedRock(rock.material, { type: body.type, ground })
    rocks.boundingSphere = null

    // loose stones round your feet on the rocky worlds
    if (models.pebble) {
      const stone = meshesOf(models.pebble)[0]
      const bare = [{ n: padN, r: 6.5 }, ...siteDirs.map(n => ({ n, r: 4 }))]
      pebbles = createPebbles({
        R,
        height: (n) => height(n.x, n.y, n.z),
        accept: (n, h) => dry(h, 0.15) && bare.every(c => c.n.distanceTo(n) * R > c.r),
        geometry: stone.geometry,
        material: dustedRock(stone.material, { type: body.type, ground }),
        seed: body.seed,
        density: body.type === 'moon' ? 1.8 : 1.3,
      })
      scene.add(pebbles.mesh)
    }

    if (forest) {
      const parts = meshesOf(models.tree)
      const needles = parts.find(m => m.material.name === 'needles')
      const bark = parts.find(m => m !== needles)
      forest.canopy.material.dispose()
      forest.trunks.material.dispose()
      forest.canopy.geometry = needles.geometry
      forest.canopy.material = grass ? withFoliage(needles.material, grass.wind) : needles.material
      forest.trunks.geometry = bark.geometry
      forest.trunks.material = bark.material
      forest.canopy.boundingSphere = forest.trunks.boundingSphere = null
      // the photo needles are already green: vary them only a little
      for (let i = 0; i < forest.canopy.count; i++) {
        forest.canopy.setColorAt(i, col.setRGB(0.82 + rand() * 0.22, 0.88 + rand() * 0.16, 0.8 + rand() * 0.2))
      }
      forest.canopy.instanceColor.needsUpdate = true
    }

    if (spires && models.spires) {
      // penitentes: fields of sun-sculpted ice blades, every one leaning towards the sun
      const ice = meshesOf(models.spires)[0]
      const mesh = spires.mesh
      mesh.material.dispose()
      mesh.geometry = ice.geometry
      mesh.material = ice.material
      spires.spots.forEach((d, i) => {
        const toSun = sunDir.clone().addScaledVector(d.n, -sunDir.dot(d.n))
        if (toSun.lengthSq() < 1e-8) toSun.copy(tangentFrame(d.n).north)
        const z = toSun.normalize().negate()
        q.setFromRotationMatrix(m4.makeBasis(new THREE.Vector3().crossVectors(d.n, z), d.n, z))
        const half = d.s * (0.9 + (d.tall - 2.2) * 0.4)
        sv.set(d.s * 1.5, half, d.s * 1.5)
        pv.copy(d.n).multiplyScalar(R + d.h + half * 0.8)
        mesh.setMatrixAt(i, m4.compose(pv, q, sv))
        const c = colliders[d.collider]
        const a = (d.s * 1.2 + BODY_RADIUS) / R
        c.cos = Math.cos(a)
        c.sin = Math.sin(a)
      })
      mesh.instanceMatrix.needsUpdate = true
      mesh.boundingSphere = null
    }

    launch.remove(pedestal)
    mount.remove(bezel)
    swapPickables([pedestal, bezel], placeModel(models.console, launch, { pad: true }))

    beacons.forEach((b, i) => {
      b.group.remove(b.base, b.pylon, b.edges)
      swapPickables([b.base, b.pylon], placeModel(models.beacon, b.group, { stationIndex: i }))
    })
    // the model's own light strips replace the pylon's glowing edges
    edgeMat.dispose()
  }

  loadWorldAssets(body.type, quality, renderer).then(assets => {
    if (assets && !disposed) applyAssets(assets)
  })

  function dispose() {
    const mats = new Set()
    scene.traverse(o => {
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => mats.add(m))
    })
    disposed = true
    mats.forEach(m => {
      if (m.userData.keep) return
      if (m.map) m.map.dispose()
      m.dispose()
    })
    new Set(disposables).forEach(g => { if (!g.userData.keep) g.dispose() })
    pylonEdges.dispose()
    sunLight.dispose()
    envTarget?.dispose()
    air?.dispose()
    grass?.dispose()
    pebbles?.dispose()
  }

  return {
    scene,
    R,
    sunDir,
    spawn: spawnN,
    firstBeacon: siteDirs[0],
    // the launch console: where it stands, and where to stand to use it
    pad: { n: consoleN, spot: consoleSpot },
    colliders,
    stations: stations.map((st, i) => ({ ...st, index: i, n: siteDirs[i], top: beacons[i].group.position.clone().addScaledVector(siteDirs[i], 7) })),
    floorAt,
    // bare ground height, and what (if anything) fills the low ground: 'water', 'lava' or null
    heightAt: (n) => height(n.x, n.y, n.z),
    liquid: type.sea ?? null,
    sea,
    gravity: type.gravity,
    pickables,
    // the air's effect on the picture, for post.js (null on the lighter build)
    atmosphere,
    update,
    dispose,
  }
}
