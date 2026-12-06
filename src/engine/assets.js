import * as THREE from 'three'

// ── Photo-real assets for a world ─────────────────────────────────────────────
// Made in Blender (see blender/ in the repo) and from Poly Haven (CC0). Fetched only when you land
// (or set off to land), and never on phones, narrow screens or slow or data-saving connections:
// there the procedural look stays. The loaders themselves are split out of the main bundle.

// where each kind of world's assets live; the console and beacons are shared by every world
const WORLD_DIRS = { ocean: 'halcyon', mars: 'ares', volcanic: 'pyra', ice: 'cryo', moon: 'selene', desert: 'khepri' }
const COMMON = '/worlds/common/'
// models only some worlds have: HALCYON's firs, CRYO's ice spires, the rocky worlds' pebbles
const PEBBLE = { pebble: 'pebble.glb' }
const EXTRAS = { ocean: { tree: 'fir.glb' }, ice: { spires: 'spires.glb' }, mars: PEBBLE, volcanic: PEBBLE, moon: PEBBLE, desert: PEBBLE }
const LAYERS = ['base', 'low', 'steep']

export function assetsEnabled(quality) {
  if (quality === 'low') return false
  const net = typeof navigator !== 'undefined' ? navigator.connection : null
  if (net && (net.saveData || /(^|-)(2g|3g)$/.test(net.effectiveType || ''))) return false
  return !window.matchMedia?.('(prefers-reduced-data: reduce)').matches
}

const cache = new Map()

// Resolves to { models, ground } for a kind of world, or null when it has none, they are turned
// off, or they failed to load. Starts the download once; later calls share it.
export function loadWorldAssets(type, quality, renderer) {
  if (!WORLD_DIRS[type] || !assetsEnabled(quality)) return Promise.resolve(null)
  if (!cache.has(type)) {
    // a failure is final for this visit: the procedural world is complete without them
    cache.set(type, fetchAssets(type, renderer).catch((err) => {
      console.warn(`world assets for '${type}' failed to load; keeping the procedural look`, err)
      return null
    }))
  }
  return cache.get(type)
}

// Branch cards: cut out rather than blended (so they sort, and cast leafy shadows), and lit from
// both sides alike: their normals point out of the crown, so a card's back face must not flip it.
function cutoutFoliage(material) {
  material.transparent = false
  material.alphaTest = 0.5
  material.depthWrite = true
  material.side = THREE.DoubleSide
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
      THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
  }
  material.customProgramCacheKey = () => 'foliage-cutout'
}

let loaders = null
function getLoaders() {
  loaders ??= Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    import('three/examples/jsm/loaders/DRACOLoader.js'),
  ]).then(([{ GLTFLoader }, { DRACOLoader }]) => ({
    gltf: new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('/draco/')),
    textures: new THREE.TextureLoader(),
  }))
  return loaders
}

// each model once, however many worlds use it
const models = new Map()
export function loadModel(url) {
  if (!models.has(url)) {
    models.set(url, getLoaders().then(({ gltf }) => gltf.loadAsync(url)).then(({ scene }) => {
      // shared between visits: a surface's dispose() leaves anything marked `keep` alone
      scene.traverse((o) => {
        if (!o.isMesh) return
        o.geometry.userData.keep = true
        o.material.userData.keep = true
        // the models are closed, so their insides never show: draw front faces only
        if (o.material.name !== 'needles') o.material.side = THREE.FrontSide
        else cutoutFoliage(o.material)
      })
      return scene
    }))
    // let a failed model be tried again on another world
    models.get(url).catch(() => models.delete(url))
  }
  return models.get(url)
}

async function fetchAssets(type, renderer) {
  const dir = `/worlds/${WORLD_DIRS[type]}/`
  const { textures } = await getLoaders()
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  const texture = (url, color) => textures.loadAsync(dir + url).then((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.anisotropy = anisotropy
    t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace
    return t
  })
  const urls = { console: COMMON + 'console.glb', beacon: COMMON + 'beacon.glb', rock: dir + 'rock.glb' }
  for (const [k, file] of Object.entries(EXTRAS[type] ?? {})) urls[k] = dir + file
  const names = Object.keys(urls)
  const [scenes, maps] = await Promise.all([
    Promise.all(names.map((k) => loadModel(urls[k]))),
    Promise.all(LAYERS.map((k) => Promise.all([texture(`ground-${k}-color.webp`, true), texture(`ground-${k}-normal.webp`, false)]))),
  ])
  const ground = Object.fromEntries(LAYERS.map((k, i) => [k, { color: maps[i][0], normal: maps[i][1] }]))
  return { models: Object.fromEntries(names.map((k, i) => [k, scenes[i]])), ground }
}
