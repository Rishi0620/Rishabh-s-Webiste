import * as THREE from 'three'

// ── Photo-real assets for a world ─────────────────────────────────────────────
// Made in Blender (see blender/ in the repo) and from Poly Haven (CC0). Fetched only when you land
// (or set off to land), and never on phones, narrow screens or slow or data-saving connections:
// there the procedural look stays. The loaders themselves are split out of the main bundle.

const WORLD_ASSETS = {
  ocean: {
    dir: '/worlds/halcyon/',
    models: { console: 'console.glb', beacon: 'beacon.glb', rock: 'rock.glb', tree: 'fir.glb' },
    ground: ['grass', 'sand', 'rock'],
  },
}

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
  const spec = WORLD_ASSETS[type]
  if (!spec || !assetsEnabled(quality)) return Promise.resolve(null)
  if (!cache.has(type)) {
    // a failure is final for this visit: the procedural world is complete without them
    cache.set(type, fetchAssets(spec, renderer).catch((err) => {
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

async function fetchAssets(spec, renderer) {
  const [{ GLTFLoader }, { DRACOLoader }] = await Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    import('three/examples/jsm/loaders/DRACOLoader.js'),
  ])
  const draco = new DRACOLoader().setDecoderPath('/draco/')
  const gltf = new GLTFLoader().setDRACOLoader(draco)
  const textures = new THREE.TextureLoader()
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())

  const texture = (url, color) => textures.loadAsync(spec.dir + url).then((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.anisotropy = anisotropy
    t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace
    return t
  })

  const names = Object.keys(spec.models)
  const [scenes, ground] = await Promise.all([
    Promise.all(names.map((k) => gltf.loadAsync(spec.dir + spec.models[k]).then((g) => g.scene))),
    Promise.all(spec.ground.map((k) => Promise.all([texture(`ground-${k}-color.webp`, true), texture(`ground-${k}-normal.webp`, false)]))),
  ])
  draco.dispose()

  const models = Object.fromEntries(names.map((k, i) => [k, scenes[i]]))
  // shared between visits: a surface's dispose() leaves anything marked `keep` alone
  for (const scene of scenes) {
    scene.traverse((o) => {
      if (!o.isMesh) return
      o.geometry.userData.keep = true
      o.material.userData.keep = true
      // the models are closed, so their insides never show: draw front faces only
      if (o.material.name !== 'needles') o.material.side = THREE.FrontSide
      else cutoutFoliage(o.material)
    })
  }
  return {
    models,
    ground: Object.fromEntries(spec.ground.map((k, i) => [k, { color: ground[i][0], normal: ground[i][1] }])),
  }
}
