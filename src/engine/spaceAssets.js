import * as THREE from 'three'
import { assetsEnabled, loadModel } from './assets'

// ── Real maps for the view from space ─────────────────────────────────────────
// NASA and USGS maps of real worlds, NASA's deep star map, the Yale Bright Star Catalogue and a
// scanned asteroid (blender/space.py, blender/rock.py): about 2.8 MB, so desktop only, fetched
// after the first frame and never on a data-saving or slow connection. Until they arrive, and
// if they never do, every body keeps its procedural look.

const BASE = '/space/'

// per world type: its colour map, and the extra maps some worlds have
const MAPS = {
  ocean: { map: 'halcyon', night: 'halcyon-night', clouds: 'halcyon-clouds' },
  mars: { map: 'ares' },
  moon: { map: 'selene', normal: 'selene-normal' },
  ice: { map: 'cryo' },
  volcanic: { map: 'pyra' },
  desert: { map: 'khepri' },
  gas: { map: 'jovis' },
}
// maps that hold data (masks, normals) rather than colour
const LINEAR = new Set(['clouds', 'normal'])

export const wantsSpaceAssets = assetsEnabled

let pending = null

// Resolves to { stars: Texture, catalogue: ArrayBuffer, maps: { [type]: { map, night?, ... } }, asteroid: { geometry, material } }.
// A failure is final for the visit: the procedural look is a complete fallback.
export function loadSpaceAssets(renderer) {
  if (pending) return pending
  const loader = new THREE.TextureLoader()
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  const texture = (file, linear) => loader.loadAsync(BASE + file + '.webp').then(t => {
    t.colorSpace = linear ? THREE.NoColorSpace : THREE.SRGBColorSpace
    t.wrapS = THREE.RepeatWrapping
    t.anisotropy = aniso
    return t
  })
  const maps = Promise.all(Object.entries(MAPS).map(([type, files]) =>
    Promise.all(Object.entries(files).map(([key, file]) => texture(file, LINEAR.has(key)).then(t => [key, t])))
      .then(entries => [type, Object.fromEntries(entries)])
  )).then(Object.fromEntries)
  const catalogue = fetch(BASE + 'stars.bin').then(r => {
    if (!r.ok) throw new Error(`stars.bin: ${r.status}`)
    return r.arrayBuffer()
  })
  const asteroid = loadModel(BASE + 'asteroid.glb').then(scene => {
    let mesh = null
    scene.traverse(o => { if (o.isMesh && !mesh) mesh = o })
    if (!mesh) throw new Error('asteroid.glb has no mesh')
    return { geometry: mesh.geometry, material: mesh.material }
  })
  pending = Promise.all([texture('stars', false), catalogue, maps, asteroid])
    .then(([stars, cat, m, rock]) => ({ stars, catalogue: cat, maps: m, asteroid: rock }))
  pending.catch(err => console.warn('Space maps unavailable, keeping the procedural look:', err))
  return pending
}
