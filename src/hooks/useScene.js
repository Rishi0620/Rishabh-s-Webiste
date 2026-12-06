import { useEffect, useRef, useCallback } from 'react'
import * as THREE from 'three'
import { createPost } from '../engine/post'
import { STAR, BODY_MAP, TYPES } from '../data/system'
import { STATIONS } from '../data/stations'
import { NEON_COLORS } from '../data/graph'
import { bakeNebula, bakeStarMap, createStarGeometry, fillCatalogueStars } from '../engine/sky'
import { buildSystem } from '../engine/system'
import { buildSurface, EYE_HEIGHT, tangentFrame } from '../engine/surface'
import { loadWorldAssets } from '../engine/assets'
import { loadSpaceAssets, wantsSpaceAssets } from '../engine/spaceAssets'
import { setSpaceMaps } from '../engine/bodies'

// ── The engine ────────────────────────────────────────────────────────────────
// Two worlds share one renderer: the star system, where you fly between bodies, and a planet's
// surface, where you walk. Modes: 'space' → 'descent' → 'surface' → 'ascent' → 'space'.

const MAX_PITCH = Math.PI / 2 - 0.08
const FLY_SPEED = 46
const FREE_SPEED = 22
const BOOST = 3
const WALK_SPEED = 6.5
const RUN_SPEED = 13
const AUTO_SPEED = 16
// a standing jump: about 0.65 m under Earth's gravity, 4 m on the Moon
const JUMP_SPEED = 3.6
const STATION_REACH = 9
// steepest ground you can walk up (rise over run), and how fast you pick up or lose speed on foot and in the air
const MAX_CLIMB = 1.0
const GRIP = 10
const AIR_GRIP = 1.2
// how close to the landing pad's console a click launches you, rather than walking you there
const CONSOLE_REACH = 6.5
const START_POS = new THREE.Vector3(-30, 34, 132)
const START_LOOK = new THREE.Vector3(18, -6, 0)
const IDLE_YAW = 0.12
const IDLE_PITCH = 0.04
const UP = new THREE.Vector3(0, 1, 0)
const X_AXIS = new THREE.Vector3(1, 0, 0)

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

// bend a walking direction round anything solid within a few steps ahead
const STEER_LOOK = 7
function steerAround(surf, n, dir) {
  const R = surf.R
  const lookCos = Math.cos(STEER_LOOK / R)
  const side = new THREE.Vector3().crossVectors(dir, n)
  const rel = new THREE.Vector3()
  for (const c of surf.colliders) {
    const d = n.dot(c.n)
    if (d < lookCos) continue
    rel.copy(c.n).addScaledVector(n, -d).multiplyScalar(R)
    const ahead = rel.dot(dir)
    if (ahead <= 0) continue
    const lateral = rel.dot(side)
    const clear = R * Math.acos(c.cos) + 0.5
    if (Math.abs(lateral) < clear) dir.addScaledVector(side, (lateral >= 0 ? -1 : 1) * (clear - Math.abs(lateral)) / Math.max(ahead, 0.6))
  }
  dir.addScaledVector(n, -dir.dot(n)).normalize()
}
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
const easeInOut = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
const easeIn = t => t * t * t
const easeOut = t => 1 - Math.pow(1 - t, 3)

function shortestAngle(from, to) {
  let d = (to - from) % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  if (d < -Math.PI) d += Math.PI * 2
  return d
}

// yaw/pitch (Euler YXZ) that point a camera at `to`
function lookAngles(from, to) {
  const d = to.clone().sub(from).normalize()
  return { yaw: Math.atan2(-d.x, -d.z), pitch: Math.asin(clamp(d.y, -1, 1)) }
}

function quadBezier(a, c, b, t, out) {
  const u = 1 - t
  return out.set(
    u * u * a.x + 2 * u * t * c.x + t * t * b.x,
    u * u * a.y + 2 * u * t * c.y + t * t * b.y,
    u * u * a.z + 2 * u * t * c.z + t * t * b.z
  )
}

// where to park the camera to look at a world: on its day side, three-quarters lit
function orbitView(target, cameraPos) {
  const sunward = target.clone().negate().normalize()
  const side = new THREE.Vector3().crossVectors(sunward, UP).normalize()
  if (cameraPos && side.dot(cameraPos.clone().sub(target)) < 0) side.negate()
  return sunward.multiplyScalar(0.6).addScaledVector(side, 0.8).addScaledVector(UP, 0.24).normalize()
}

function createState() {
  const start = lookAngles(START_POS, START_LOOK)
  return {
    renderer: null,
    post: null,
    bloom: null,
    camera: null,
    clock: null,
    raycaster: new THREE.Raycaster(),
    nebula: null,
    starGeometry: null,
    system: null,
    surface: null,
    quality: 'high',
    pixelRatio: 1,
    // dynamic resolution: a share of pixelRatio, lowered while the GPU can't keep up
    renderScale: 1,
    perf: { time: -1, frames: 0 },
    mode: 'space',
    planet: null,
    currentNode: 'core',
    // space camera: orientation = base (flights, looking) + bias (layout) + idle sway (splash)
    baseYaw: start.yaw,
    basePitch: start.pitch,
    biasYaw: 0,
    biasPitch: 0,
    biasYawTarget: 0,
    biasPitchTarget: 0,
    idle: true,
    idleAmp: 1,
    lookEnabled: false,
    keys: { w: false, a: false, s: false, d: false, q: false, e: false, jump: false, run: false },
    axis: { x: 0, y: 0 },
    fly: null,
    hovered: null,
    // walking on a surface
    walk: {
      n: new THREE.Vector3(0, 1, 0),
      fwd: new THREE.Vector3(0, 0, -1),
      pitch: 0,
      alt: 0,
      vy: 0,
      grounded: true,
      ground: 0,
      bob: 0,
      vel: new THREE.Vector3(),
      // a waypoint on the way there, and how long it's been wedged against something; past a second it slips through
      via: [],
      stuck: 0,
      ghost: false,
      // walking somewhere on its own: a beacon index, or 'pad'
      auto: null,
      // turning to face the console after walking back to the pad
      facePad: false,
      speed: 0,
    },
    active: -1,
    trans: null,
    fade: 0,
    fadeColor: '#000',
    frame: 0,
    rafId: null,
  }
}

export function useScene({ canvasRef, fadeRef, markersRef, flareRef, onArrive, onHover, onFlyChange, onInitError, onModeChange, onStationChange }) {
  const stateRef = useRef(null)
  if (!stateRef.current) stateRef.current = createState()

  const cbRef = useRef({})
  cbRef.current = { onArrive, onHover, onFlyChange, onInitError, onModeChange, onStationChange }
  const domRef = useRef({})
  domRef.current = { fadeRef, markersRef, flareRef }

  // ── per-frame helpers ─────────────────────────────────────────────────────
  // Plain functions over the state; they read callbacks through cbRef, so they never go stale.

  const setActive = (s, index) => {
    if (s.active === index) return
    s.active = index
    cbRef.current.onStationChange?.(index)
  }

  const setHovered = (s, id) => {
    if (s.hovered === id) return
    s.hovered = id
    cbRef.current.onHover?.(id)
  }

  const hoverStation = (s) =>
    typeof s.hovered === 'string' && s.hovered.startsWith('station:') ? Number(s.hovered.slice(8)) : -1

  const hoverPad = (s) => (s.hovered === 'pad:near' ? 2 : s.hovered === 'pad:far' ? 1 : 0)

  // ground distance from the player to the launch console
  const consoleDistance = (s) => s.surface.R * Math.acos(clamp(s.walk.n.dot(s.surface.pad.n), -1, 1))

  // the autopilot keeps to the cleared trails: via the landing site, unless it's already there,
  // already at the beacon, or stepping across to a neighbouring beacon
  const walkTo = (s, target) => {
    const w = s.walk
    const surf = s.surface
    const near = (n, d) => surf.R * Math.acos(clamp(w.n.dot(n), -1, 1)) < d
    const count = surf.stations.length
    const from = surf.stations.findIndex(st => near(st.n, STATION_REACH + 2))
    const gap = target === 'pad' || from < 0 ? -1 : Math.abs(from - target)
    const direct = near(surf.spawn, 10) || from === target || (count > 2 && (gap === 1 || gap === count - 1))
    w.auto = target
    w.via = []
    if (!direct) {
      // off a beacon's plinth, back onto its own trail first
      if (from >= 0) {
        const a = surf.stations[from].n
        const t = surf.spawn.clone().addScaledVector(a, -surf.spawn.dot(a)).normalize()
        w.via.push(a.clone().multiplyScalar(Math.cos(7 / surf.R)).addScaledVector(t, Math.sin(7 / surf.R)).normalize())
      }
      w.via.push(surf.spawn.clone())
    }
    w.facePad = false
    w.stuck = 0
    w.ghost = false
  }

  const startTakeoff = (s, then = null) => {
    if (s.mode !== 'surface') return false
    s.mode = 'ascent'
    s.walk.auto = null
    s.walk.facePad = false
    s.trans = { kind: 'ascent', space: false, t: 0, dur: 1.6, then, startAlt: s.walk.alt, startPitch: s.walk.pitch }
    setActive(s, -1)
    setHovered(s, null)
    cbRef.current.onModeChange?.('ascent', s.planet)
    return true
  }

  const startFlight = (s, id) => {
    const cam = s.camera
    const target = s.system.positionOf(id)
    const radius = s.system.radiusOf(id)
    const isStar = id === STAR.id
    let dir
    if (isStar) {
      dir = cam.position.clone().sub(target).setY(0)
      if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1)
      dir.normalize()
      dir.y = 0.32
      dir.normalize()
    } else {
      dir = orbitView(target, cam.position)
    }
    const portrait = clamp(1 / cam.aspect, 1, 1.8)
    const dist = radius * (isStar ? 6.2 : 4.3) * portrait
    const to = target.clone().addScaledVector(dir, dist)
    const from = cam.position.clone()
    const span = from.distanceTo(to)
    const ctrl = from.clone().lerp(to, 0.5).addScaledVector(UP, span * 0.18)
    // swing wide of the star rather than through it
    const closest = new THREE.Line3(from, to).closestPointToPoint(new THREE.Vector3(), true, new THREE.Vector3())
    if (!isStar && closest.length() < STAR.radius * 3) ctrl.addScaledVector(UP, STAR.radius * 5)
    s.fly = {
      node: id,
      target,
      from,
      ctrl,
      to,
      fromYaw: s.baseYaw,
      fromPitch: s.basePitch,
      t: 0,
      dur: clamp(span / FLY_SPEED, 1.3, 4.2),
    }
  }

  const updateSpace = (s, elapsed, dt, t, camEuler, moveDir) => {
    const cam = s.camera
    const cb = cbRef.current
    const bk = Math.min(1, dt * 3)
    s.biasYaw += (s.biasYawTarget - s.biasYaw) * bk
    s.biasPitch += (s.biasPitchTarget - s.biasPitch) * bk

    if (s.fly && s.mode === 'space') {
      const f = s.fly
      f.t = Math.min(1, f.t + elapsed / f.dur)
      quadBezier(f.from, f.ctrl, f.to, easeInOut(f.t), cam.position)
      if (f.target) {
        // track the destination the whole way in
        const look = lookAngles(cam.position, f.target)
        const k = easeOut(Math.min(1, f.t * 2.2))
        s.baseYaw = f.fromYaw + shortestAngle(f.fromYaw, look.yaw) * k
        s.basePitch = f.fromPitch + (look.pitch - f.fromPitch) * k
      }
      if (f.t >= 1) {
        s.fly = null
        cb.onFlyChange?.(false)
        if (f.node) cb.onArrive?.(f.node)
      }
    }

    s.idleAmp += ((s.idle ? 1 : 0) - s.idleAmp) * Math.min(1, dt * 0.8)
    if (!s.trans) {
      camEuler.set(
        clamp(s.basePitch + s.biasPitch + Math.sin(t * 0.08) * IDLE_PITCH * s.idleAmp, -MAX_PITCH, MAX_PITCH),
        s.baseYaw + s.biasYaw + Math.sin(t * 0.11) * IDLE_YAW * s.idleAmp,
        0,
        'YXZ'
      )
      cam.quaternion.setFromEuler(camEuler)
    }

    if (!s.fly && !s.trans && s.lookEnabled) {
      moveDir.set(
        (s.keys.d ? 1 : 0) - (s.keys.a ? 1 : 0) + s.axis.x,
        (s.keys.e ? 1 : 0) - (s.keys.q ? 1 : 0),
        (s.keys.s ? 1 : 0) - (s.keys.w ? 1 : 0) - s.axis.y
      )
      if (moveDir.lengthSq() > 0.0025) {
        const speed = FREE_SPEED * (s.keys.run ? BOOST : 1)
        moveDir.clampLength(0, 1).applyQuaternion(cam.quaternion).multiplyScalar(speed * dt)
        cam.position.add(moveDir)
      }
    }
    cam.updateMatrixWorld()

    if (s.mode !== 'space') return
    if (s.lookEnabled) {
      s.raycaster.setFromCamera({ x: 0, y: 0 }, cam)
      const hit = s.raycaster.intersectObjects(s.system.pickables)[0]
      setHovered(s, hit ? hit.object.userData.nodeId : null)
    } else {
      setHovered(s, null)
    }
  }

  const updateWalker = (s, dt) => {
    const w = s.walk
    const surf = s.surface
    const R = surf.R
    const walking = s.mode === 'surface'

    if (walking) {
      let ix = (s.keys.d ? 1 : 0) - (s.keys.a ? 1 : 0) + s.axis.x
      let iy = (s.keys.w ? 1 : 0) - (s.keys.s ? 1 : 0) + s.axis.y
      const mag = Math.hypot(ix, iy)
      if (mag > 1) { ix /= mag; iy /= mag }
      if (mag > 0.08) {
        w.auto = null
        w.facePad = false
      }
      const right = new THREE.Vector3().crossVectors(w.fwd, w.n).normalize()
      // water slows you to a wade, and past chest height you swim
      const depth = surf.liquid === 'water' ? surf.sea - surf.heightAt(w.n) : 0
      const drag = depth > 0 ? Math.max(0.35, 1 - depth * 0.45) : 1
      const speed = (s.keys.run ? RUN_SPEED : WALK_SPEED) * drag
      const want = w.fwd.clone().multiplyScalar(iy * speed).addScaledVector(right, ix * speed)
      let limit = Infinity

      if (w.auto === null) {
        w.stuck = 0
        w.ghost = false
      } else {
        const toPad = w.auto === 'pad'
        if (w.via.length && R * Math.acos(clamp(w.n.dot(w.via[0]), -1, 1)) < 2.5) w.via.shift()
        const via = w.via[0]
        const target = via ?? (toPad ? surf.pad.spot : surf.stations[w.auto].n)
        const stopAt = via ? 0 : toPad ? 0.4 : STATION_REACH - 2.2
        const tangent = target.clone().addScaledVector(w.n, -target.dot(w.n))
        const dist = R * Math.acos(clamp(w.n.dot(target), -1, 1))
        if (dist < stopAt || tangent.lengthSq() < 1e-10) {
          w.facePad = toPad
          w.auto = null
          want.set(0, 0, 0)
        } else {
          tangent.normalize()
          steerAround(surf, w.n, tangent)
          want.copy(tangent).multiplyScalar(AUTO_SPEED * drag)
          if (!via) limit = dist - (stopAt - 0.2)
          w.fwd.lerp(tangent, Math.min(1, dt * 4)).normalize()
          // tilt up a little to take in a beacon's hologram as you arrive
          w.pitch += ((toPad ? 0 : 0.2) - w.pitch) * Math.min(1, dt * 2)
        }
      }

      // back at the pad: turn to the console's screen
      if (w.facePad) {
        const toConsole = surf.pad.n.clone().addScaledVector(w.n, -surf.pad.n.dot(w.n))
        if (toConsole.lengthSq() > 1e-10) w.fwd.lerp(toConsole.normalize(), Math.min(1, dt * 5)).normalize()
        w.pitch += (-0.2 - w.pitch) * Math.min(1, dt * 4)
        if (w.fwd.dot(toConsole) > 0.999 && Math.abs(w.pitch + 0.2) < 0.01) w.facePad = false
      }

      // momentum: feet push you towards the speed you want; in the air you mostly keep what you had
      w.vel.addScaledVector(w.n, -w.vel.dot(w.n))
      w.vel.lerp(want, 1 - Math.exp(-dt * (w.grounded ? GRIP : AIR_GRIP)))
      const move = w.vel.clone().multiplyScalar(dt)
      if (move.length() > limit) move.setLength(limit)

      const before = w.n.clone()
      w.n.addScaledVector(move, 1 / R).normalize()
      // a slope too steep to climb, or lava, turns you back (the autopilot picks its own way up hills);
      // in the air, so does any ground higher than your feet
      const h = surf.heightAt(w.n)
      const steep = w.auto === null && (w.grounded
        ? h - surf.heightAt(before) > move.length() * MAX_CLIMB
        : surf.floorAt(w.n) > w.ground + w.alt)
      if (steep || (!w.ghost && surf.liquid === 'lava' && h < surf.sea + 0.15)) {
        w.n.copy(before)
        w.vel.set(0, 0, 0)
      }

      // trees, boulders, pylons, the console: slide round them
      if (!w.ghost) {
        for (const c of surf.colliders) {
          const d = w.n.dot(c.n)
          if (d > c.cos) {
            const away = w.n.clone().addScaledVector(c.n, -d)
            if (away.lengthSq() < 1e-12) away.copy(w.fwd).negate()
            away.normalize()
            w.n.copy(c.n).multiplyScalar(c.cos).addScaledVector(away, c.sin).normalize()
          }
        }
        // sliding round one must not lift you up a cliff either
        const slid = R * Math.acos(clamp(w.n.dot(before), -1, 1))
        if (w.auto === null && w.grounded && surf.heightAt(w.n) - surf.heightAt(before) > slid * MAX_CLIMB) w.n.copy(before)
      }
      const made = R * Math.acos(clamp(w.n.dot(before), -1, 1))
      w.speed = made / Math.max(dt, 1e-4)
      if (w.auto !== null) {
        w.stuck = made < move.length() * 0.3 ? w.stuck + dt : 0
        if (w.stuck > 1) w.ghost = true
      }

      // stepping off a ledge (a drop steeper than you could climb): fall instead of gliding down
      const floor = surf.floorAt(w.n)
      if (surf.floorAt(before) - floor > made * MAX_CLIMB + 0.25) {
        w.alt += w.ground - floor
        w.ground = floor
        w.grounded = false
      }
      // and landing on something higher mid-jump
      if (!w.grounded && floor > w.ground) {
        w.alt = Math.max(0, w.alt - (floor - w.ground))
        w.ground = floor
      }

      if (s.keys.jump && w.grounded && depth < 1.2) {
        w.vy = JUMP_SPEED
        w.grounded = false
      }
      w.vy -= surf.gravity * dt
      w.alt += w.vy * dt
      if (w.alt <= 0) {
        w.alt = 0
        w.vy = 0
        w.grounded = true
      }
      if (w.grounded && w.speed > 0.5) w.bob += w.speed * dt * 1.6
    } else {
      w.speed = 0
    }

    w.fwd.addScaledVector(w.n, -w.fwd.dot(w.n)).normalize()
    const g = surf.floorAt(w.n)
    w.ground += (g - w.ground) * Math.min(1, dt * 14)
    const bob = w.grounded ? Math.sin(w.bob * 2) * 0.05 * Math.min(1, w.speed / WALK_SPEED) : 0
    s.camera.position.copy(w.n).multiplyScalar(R + w.ground + w.alt + EYE_HEIGHT + bob)

    const right = new THREE.Vector3().crossVectors(w.fwd, w.n).normalize()
    const back = w.fwd.clone().negate()
    const basis = new THREE.Matrix4().makeBasis(right, w.n, back)
    s.camera.quaternion.setFromRotationMatrix(basis).multiply(new THREE.Quaternion().setFromAxisAngle(X_AXIS, w.pitch))
    s.camera.updateMatrixWorld()

    if (!walking) return

    // the nearest beacon within reach is the one being read
    let best = -1
    let bestD = STATION_REACH
    surf.stations.forEach((st, i) => {
      const d = R * Math.acos(clamp(w.n.dot(st.n), -1, 1))
      if (d < bestD) { bestD = d; best = i }
    })
    setActive(s, best)

    if (s.lookEnabled) {
      s.raycaster.setFromCamera({ x: 0, y: 0 }, s.camera)
      s.raycaster.far = 140
      const hit = s.raycaster.intersectObjects(surf.pickables)[0]
      s.raycaster.far = Infinity
      if (!hit) setHovered(s, null)
      else if (hit.object.userData.pad) setHovered(s, consoleDistance(s) <= CONSOLE_REACH ? 'pad:near' : 'pad:far')
      else setHovered(s, `station:${hit.object.userData.stationIndex}`)
    } else {
      setHovered(s, null)
    }
  }

  const enterSurface = (s) => {
    const id = s.planet
    s.surface = buildSurface({
      renderer: s.renderer,
      body: BODY_MAP[id],
      stations: STATIONS[id] || [],
      accent: NEON_COLORS[id],
      nebula: s.nebula,
      starGeometry: s.starGeometry,
      pixelRatio: s.pixelRatio,
      quality: s.quality,
    })
    const surf = s.surface
    s.post.setScene(surf.scene, surf.atmosphere)
    const w = s.walk
    w.n.copy(surf.spawn)
    const toFirst = surf.firstBeacon.clone().addScaledVector(w.n, -surf.firstBeacon.dot(w.n))
    w.fwd.copy(toFirst.lengthSq() > 1e-10 ? toFirst.normalize() : tangentFrame(w.n).north)
    w.pitch = -0.7
    w.alt = 90
    w.vy = 0
    w.grounded = false
    w.ground = surf.floorAt(w.n)
    w.vel.set(0, 0, 0)
    w.auto = null
    w.facePad = false
    // on the ground only the sun, beacons and lava should glow, not the bright sky
    s.bloom.strength = 0.55
    s.bloom.threshold = 1.25
  }

  const leaveSurface = (s) => {
    s.surface?.dispose()
    s.surface = null
    s.post.setScene(s.system.scene)
    s.bloom.strength = 0.7
    s.bloom.threshold = 0.9
    const target = s.system.positionOf(s.planet)
    const radius = s.system.radiusOf(s.planet)
    return { target, radius, dir: orbitView(target, null) }
  }

  const updateTransition = (s, elapsed) => {
    const tr = s.trans
    const cam = s.camera
    tr.t = Math.min(1, tr.t + elapsed / tr.dur)
    const w = s.walk

    if (tr.kind === 'descent' && tr.space) {
      // dive towards the day side until the atmosphere swallows the view
      cam.position.lerpVectors(tr.from, tr.to, easeIn(tr.t))
      const look = lookAngles(cam.position, tr.target)
      const k = easeOut(Math.min(1, tr.t * 2.5))
      cam.quaternion.setFromEuler(new THREE.Euler(
        s.basePitch + (look.pitch - s.basePitch) * k,
        s.baseYaw + shortestAngle(s.baseYaw, look.yaw) * k,
        0, 'YXZ'))
      cam.updateMatrixWorld()
      s.fade = smooth(0.45, 1, tr.t)
      if (tr.t >= 1) {
        enterSurface(s)
        s.trans = { kind: 'descent', space: false, t: 0, dur: 3 }
        s.fade = 1
      }
    } else if (tr.kind === 'descent') {
      // drop out of the sky onto the landing pad
      w.alt = 90 * (1 - easeOut(tr.t))
      w.pitch = -0.7 + 0.64 * easeInOut(tr.t)
      s.fade = 1 - smooth(0, 0.35, tr.t)
      if (tr.t >= 1) {
        w.alt = 0
        w.grounded = true
        s.trans = null
        s.fade = 0
        s.mode = 'surface'
        cbRef.current.onModeChange?.('surface', s.planet)
      }
    } else if (tr.kind === 'ascent' && !tr.space) {
      w.alt = tr.startAlt + easeIn(tr.t) * 80
      w.pitch = tr.startPitch + (0.5 - tr.startPitch) * easeInOut(tr.t)
      s.fade = smooth(0.4, 1, tr.t)
      if (tr.t >= 1) {
        const { target, radius, dir } = leaveSurface(s)
        s.trans = { kind: 'ascent', space: true, t: 0, dur: 1.6, then: tr.then, target, near: radius * 1.6, far: radius * 4.3, dir }
        s.fade = 1
      }
    } else if (tr.kind === 'ascent') {
      // climb away from the world back into orbit
      cam.position.copy(tr.target).addScaledVector(tr.dir, tr.near + (tr.far - tr.near) * easeOut(tr.t))
      const look = lookAngles(cam.position, tr.target)
      s.baseYaw = look.yaw
      s.basePitch = look.pitch
      cam.quaternion.setFromEuler(new THREE.Euler(look.pitch, look.yaw, 0, 'YXZ'))
      cam.updateMatrixWorld()
      s.fade = 1 - smooth(0, 0.55, tr.t)
      if (tr.t >= 1) {
        s.trans = null
        s.fade = 0
        s.mode = 'space'
        const left = s.planet
        s.planet = null
        cbRef.current.onModeChange?.('space', left)
        if (tr.then) {
          s.currentNode = tr.then
          startFlight(s, tr.then)
          s.system.highlightOrbit(tr.then)
          cbRef.current.onFlyChange?.(true)
        }
      }
    }
  }

  // ── init ──────────────────────────────────────────────────────────────────
  useEffect(() => {
    const s = stateRef.current
    const canvas = canvasRef.current
    if (!canvas) return

    try {
      s.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    } catch (err) {
      s.renderer = null
      cbRef.current.onInitError?.(err)
      return
    }

    s.quality = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 760 ? 'low' : 'high'
    s.pixelRatio = Math.min(window.devicePixelRatio, s.quality === 'low' ? 1.5 : 1.75)
    const r = s.renderer
    r.setPixelRatio(s.pixelRatio)
    r.setSize(window.innerWidth, window.innerHeight)
    r.toneMapping = THREE.ACESFilmicToneMapping
    r.toneMappingExposure = 1.05
    r.shadowMap.enabled = true
    r.shadowMap.type = THREE.PCFSoftShadowMap

    s.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 5000)
    s.camera.position.copy(START_POS)
    s.clock = new THREE.Clock()

    s.nebula = bakeNebula(r, s.quality === 'low' ? 512 : 1024)
    s.starGeometry = createStarGeometry(s.quality === 'low' ? 5000 : 9000)
    s.system = buildSystem({ nebula: s.nebula, starGeometry: s.starGeometry, pixelRatio: s.pixelRatio, quality: s.quality })

    s.post = createPost(r, s.system.scene, s.camera, s.quality)
    s.post.setSize(window.innerWidth, window.innerHeight)
    s.bloom = s.post.bloom

    // the real sky and real maps, once the first frames are on screen (desktop only)
    const spaceTimer = wantsSpaceAssets(s.quality) && setTimeout(() => {
      loadSpaceAssets(r).then((assets) => {
        if (s.renderer !== r) return
        bakeStarMap(r, s.nebula, assets.stars)
        fillCatalogueStars(s.starGeometry, assets.catalogue)
        setSpaceMaps(assets.maps)
        s.system.applyAssets(assets)
      }).catch(() => {})
    }, 600)

    const onResize = () => {
      s.perf = { time: -1, frames: 0 }
      s.camera.aspect = window.innerWidth / window.innerHeight
      s.camera.updateProjectionMatrix()
      r.setSize(window.innerWidth, window.innerHeight)
      s.post.setSize(window.innerWidth, window.innerHeight)
    }
    window.addEventListener('resize', onResize)

    const camEuler = new THREE.Euler(0, 0, 0, 'YXZ')
    const moveDir = new THREE.Vector3()

    function animate() {
      s.rafId = requestAnimationFrame(animate)
      const elapsed = s.clock.getDelta()
      const dt = Math.min(elapsed, 0.1)
      const t = s.clock.elapsedTime
      s.frame++

      const inSpace = s.mode === 'space' || Boolean(s.trans?.space)
      if (inSpace) {
        updateSpace(s, elapsed, dt, t, camEuler, moveDir)
        s.system.update(t, dt, s.camera)
      } else if (s.surface) {
        updateWalker(s, dt)
        s.surface.update(t, dt, s.camera, { activeIndex: s.active, hoverIndex: hoverStation(s), padHover: hoverPad(s) })
      }
      // a phase change swaps the world; render it next frame, once it has been updated
      const before = s.trans?.space
      if (s.trans) updateTransition(s, Math.min(elapsed, 0.1))
      if (s.trans && s.trans.space !== before) return

      updateMarkers(s, domRef.current.markersRef?.current)
      updateFlare(s, domRef.current.flareRef?.current, inSpace)
      applyFade(s, domRef.current.fadeRef?.current)

      s.post.render(t)
      adaptResolution(s, elapsed)
    }
    animate()

    return () => {
      cancelAnimationFrame(s.rafId)
      clearTimeout(spaceTimer)
      window.removeEventListener('resize', onResize)
      s.surface?.dispose()
      s.surface = null
      s.system.scene.traverse(obj => {
        if (obj.geometry && obj.geometry !== s.starGeometry) obj.geometry.dispose()
        if (obj.material) obj.material.dispose()
      })
      s.starGeometry.dispose()
      s.nebula.dispose()
      s.post.dispose()
      r.dispose()
      s.renderer = null
      s.camera = null
      s.system = null
      s.fly = null
      s.trans = null
      s.mode = 'space'
      s.planet = null
    }
    // the helpers above only touch refs, so the scene is built once per canvas
  }, [canvasRef])

  // ── controls ──────────────────────────────────────────────────────────────
  const setLookEnabled = useCallback((enabled) => {
    const s = stateRef.current
    s.lookEnabled = enabled
    if (!enabled) Object.keys(s.keys).forEach((k) => { s.keys[k] = false })
  }, [])

  const setIdle = useCallback((idle) => { stateRef.current.idle = idle }, [])

  const setKey = useCallback((key, down) => { stateRef.current.keys[key] = down }, [])

  // analogue movement from the touch joystick, -1 … 1 (y forward)
  const setAxis = useCallback((x, y) => {
    const a = stateRef.current.axis
    a.x = x
    a.y = y
  }, [])

  // relative look (captured mouse, touch drag): positive yaw turns left, positive pitch looks up
  const nudgeLook = useCallback((dYaw, dPitch) => {
    const s = stateRef.current
    if (!s.lookEnabled) return
    if (s.mode === 'surface') {
      const w = s.walk
      w.fwd.applyAxisAngle(w.n, dYaw)
      w.pitch = clamp(w.pitch + dPitch, -1.45, 1.45)
      return
    }
    if (s.mode !== 'space' || s.fly?.node) return
    s.baseYaw += dYaw
    s.basePitch = clamp(s.basePitch + dPitch, -MAX_PITCH - s.biasPitchTarget, MAX_PITCH - s.biasPitchTarget)
  }, [])

  // keeps the focused body clear of whatever UI is covering part of the canvas
  const setViewBias = useCallback((yaw, pitch) => {
    const s = stateRef.current
    s.biasYawTarget = yaw
    s.biasPitchTarget = pitch
  }, [])

  const getPosition = useCallback(() => stateRef.current.camera?.position ?? null, [])

  const getTelemetry = useCallback(() => telemetry(stateRef.current), [])

  const flyToNode = useCallback((id) => {
    const s = stateRef.current
    s.currentNode = id
    if (!s.camera || !s.system) {
      cbRef.current.onArrive?.(id)
      return
    }
    if (s.mode !== 'space') return
    startFlight(s, id)
    s.system.highlightOrbit(id)
    cbRef.current.onFlyChange?.(true)
  }, [])

  // click / tap: in space, fly to the body under the point (or forward, unless nodesOnly);
  // on a surface, walk to the beacon under it
  const pick = useCallback((ndcX = 0, ndcY = 0, nodesOnly = false) => {
    const s = stateRef.current
    if (!s.camera || !s.system) return
    s.raycaster.setFromCamera({ x: ndcX, y: ndcY }, s.camera)
    if (s.mode === 'surface') {
      const hit = s.raycaster.intersectObjects(s.surface.pickables)[0]
      if (!hit) return
      if (hit.object.userData.pad) {
        // at the pad the console launches you; from further off, a click walks you back to it
        if (consoleDistance(s) <= CONSOLE_REACH) startTakeoff(s)
        else walkTo(s, 'pad')
        return
      }
      walkTo(s, hit.object.userData.stationIndex)
      return
    }
    if (s.mode !== 'space' || s.fly?.node) return
    const hit = s.raycaster.intersectObjects(s.system.pickables)[0]
    if (hit) {
      flyToNode(hit.object.userData.nodeId)
      return
    }
    if (nodesOnly) return
    const forward = 30
    const dir = s.raycaster.ray.direction.clone()
    s.fly = {
      node: null,
      from: s.camera.position.clone(),
      ctrl: s.camera.position.clone().addScaledVector(dir, forward / 2),
      to: s.camera.position.clone().addScaledVector(dir, forward),
      t: 0,
      dur: Math.max(0.6, forward / FLY_SPEED),
    }
    cbRef.current.onFlyChange?.(true)
  }, [flyToNode])

  const land = useCallback((id) => {
    const s = stateRef.current
    if (!s.system || s.mode !== 'space' || !BODY_MAP[id]) return false
    if (s.fly) cbRef.current.onFlyChange?.(false)
    s.fly = null
    s.mode = 'descent'
    s.planet = id
    s.currentNode = id
    // start fetching the world's assets now, so they are usually in by the time you touch down
    loadWorldAssets(BODY_MAP[id].type, s.quality, s.renderer)
    const target = s.system.positionOf(id)
    const radius = s.system.radiusOf(id)
    // come in over the day side, from roughly where the camera already is
    const sunward = target.clone().negate().normalize()
    const approach = s.camera.position.clone().sub(target).normalize().add(sunward)
    if (approach.lengthSq() < 1e-4) approach.copy(sunward)
    const entry = target.clone().addScaledVector(approach.normalize(), radius * 1.04)
    const sky = TYPES[BODY_MAP[id].type].sky
    s.fadeColor = sky.density > 0 ? sky.horizon : '#000000'
    s.trans = { kind: 'descent', space: true, t: 0, dur: 1.9, from: s.camera.position.clone(), to: entry, target }
    setHovered(s, null)
    cbRef.current.onModeChange?.('descent', id)
    return true
  }, [])

  // leave the surface; `then` is a section to fly on to once back in orbit
  const takeoff = useCallback((then = null) => startTakeoff(stateRef.current, then), [])

  // walk to a beacon by index, or back to the landing pad with 'pad'
  const travelTo = useCallback((index) => {
    const s = stateRef.current
    if (s.mode !== 'surface' || !s.surface) return
    if (index === 'pad' || s.surface.stations[index]) walkTo(s, index)
  }, [])

  return { setLookEnabled, setIdle, setKey, setAxis, nudgeLook, setViewBias, getPosition, getTelemetry, flyToNode, pick, land, takeoff, travelTo }
}

// ── HUD helpers: written straight to the DOM every frame, no React state ─────

const _v = new THREE.Vector3()
const _sun = new THREE.Vector3()
const _fwd = new THREE.Vector3()

// Dynamic resolution: under about 45 fps (a GPU that can't keep up: an older laptop, a 4K screen)
// draw fewer pixels, a step at a time, never under 0.75 per CSS pixel. Measured over 1.5 s,
// never during a flight between scenes, after a stall (a hidden tab) or just after a change.
const SLOW_FRAME = 1 / 45
const MIN_PIXEL_RATIO = 0.75
function adaptResolution(s, elapsed) {
  if (s.trans || elapsed > 0.25) {
    s.perf = { time: -1, frames: 0 }
    return
  }
  s.perf.time += elapsed
  if (s.perf.time < 0) return
  s.perf.frames++
  if (s.perf.time < 1.5) return
  const slow = s.perf.time / s.perf.frames > SLOW_FRAME
  s.perf = { time: 0, frames: 0 }
  const next = Math.max(MIN_PIXEL_RATIO / s.pixelRatio, s.renderScale * 0.85)
  if (!slow || next >= s.renderScale) return
  s.renderScale = next
  s.renderer.setPixelRatio(s.pixelRatio * next)
  s.post.setSize(window.innerWidth, window.innerHeight)
  s.perf = { time: -0.5, frames: 0 }
}

function applyFade(s, el) {
  if (!el) return
  const o = s.fade.toFixed(3)
  if (el.dataset.o === o) return
  el.dataset.o = o
  el.style.opacity = o
  el.style.background = s.fadeColor
  el.style.visibility = s.fade > 0.001 ? 'visible' : 'hidden'
}

function updateMarkers(s, container) {
  if (!container) return
  const show = s.mode === 'space' && !s.trans
  container.style.visibility = show ? 'visible' : 'hidden'
  if (!show) return
  const cam = s.camera
  const w = window.innerWidth
  const h = window.innerHeight
  const fovScale = h / (2 * Math.tan((cam.fov * Math.PI) / 360))
  for (const el of container.children) {
    const id = el.dataset.id
    s.system.positionOf(id, _v)
    const dist = _v.distanceTo(cam.position)
    const radius = s.system.radiusOf(id)
    _v.project(cam)
    if (_v.z > 1 || Math.abs(_v.x) > 1.15 || Math.abs(_v.y) > 1.15) {
      el.style.display = 'none'
      continue
    }
    el.style.display = ''
    const x = (_v.x * 0.5 + 0.5) * w
    const y = (-_v.y * 0.5 + 0.5) * h
    const size = Math.max(20, ((radius * 1.3) / dist) * fovScale * 2)
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`
    el.style.setProperty('--s', `${size.toFixed(1)}px`)
    el.classList.toggle('is-hover', s.hovered === id)
    el.classList.toggle('is-current', s.currentNode === id)
    el.classList.toggle('is-near', size > h * 0.3)
    if (s.frame % 12 === 0) {
      const d = el.querySelector('[data-dist]')
      if (d) d.textContent = `${(dist / 36).toFixed(2)} AU`
    }
  }
}

function updateFlare(s, container, inSpace) {
  if (!container || !s.camera) return
  const cam = s.camera
  let vis = 0
  if (inSpace) {
    _sun.set(0, 0, 0)
    const toSun = _v.copy(_sun).sub(cam.position)
    const sunDist = toSun.length()
    toSun.normalize()
    s.raycaster.set(cam.position, toSun)
    s.raycaster.far = Math.max(0, sunDist - STAR.radius)
    const blockers = s.system.pickables.filter(o => o.userData.nodeId !== STAR.id)
    vis = s.raycaster.intersectObjects(blockers).length > 0 ? 0 : 1
    s.raycaster.far = Infinity
  } else if (s.surface) {
    _sun.copy(cam.position).addScaledVector(s.surface.sunDir, 1000)
    const up = _v.copy(cam.position).normalize()
    vis = smooth(-0.02, 0.06, up.dot(s.surface.sunDir)) * 0.3
  }
  cam.getWorldDirection(_fwd)
  const facing = _v.copy(_sun).sub(cam.position).normalize().dot(_fwd)
  _v.copy(_sun).project(cam)
  const onScreen = 1 - smooth(0.85, 1.15, Math.max(Math.abs(_v.x), Math.abs(_v.y)))
  vis *= onScreen * smooth(0.2, 0.6, facing) * (1 - s.fade)
  const prev = Number(container.dataset.v || 0)
  const v = prev + (vis - prev) * 0.25
  container.dataset.v = v.toFixed(3)
  container.style.opacity = v.toFixed(3)
  if (v < 0.01) return
  const w = window.innerWidth
  const h = window.innerHeight
  const sx = (_v.x * 0.5 + 0.5) * w
  const sy = (-_v.y * 0.5 + 0.5) * h
  for (const el of container.children) {
    const k = Number(el.dataset.k)
    const x = sx + (w / 2 - sx) * k
    const y = sy + (h / 2 - sy) * k
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`
  }
}

function telemetry(s) {
  if (!s.camera) return null
  const surf = s.surface
  if (!surf || s.mode === 'space') return { mode: s.mode, planet: s.planet }
  const w = s.walk
  const { north, east } = tangentFrame(w.n)
  const heading = (Math.atan2(w.fwd.dot(east), w.fwd.dot(north)) * 180) / Math.PI
  const stations = surf.stations.map(st => {
    const t = st.n.clone().addScaledVector(w.n, -st.n.dot(w.n))
    const bearing = (Math.atan2(t.dot(east), t.dot(north)) * 180) / Math.PI
    const dist = surf.R * Math.acos(clamp(w.n.dot(st.n), -1, 1))
    return { index: st.index, title: st.title, bearing, dist }
  })
  const padT = surf.pad.n.clone().addScaledVector(w.n, -surf.pad.n.dot(w.n))
  const pad = {
    bearing: (Math.atan2(padT.dot(east), padT.dot(north)) * 180) / Math.PI,
    dist: surf.R * Math.acos(clamp(w.n.dot(surf.pad.n), -1, 1)),
  }
  return {
    mode: s.mode,
    planet: s.planet,
    pad,
    heading: (heading + 360) % 360,
    lat: (Math.asin(clamp(w.n.y, -1, 1)) * 180) / Math.PI,
    lon: (Math.atan2(w.n.x, w.n.z) * 180) / Math.PI,
    alt: w.ground + w.alt,
    sunElev: (Math.asin(clamp(w.n.dot(surf.sunDir), -1, 1)) * 180) / Math.PI,
    speed: w.speed,
    auto: w.auto,
    active: s.active,
    stations,
  }
}
