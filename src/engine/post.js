import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'

// ── After the scene is drawn ──────────────────────────────────────────────────
// scene (multisampled, with a depth buffer the later passes read)
//   → ambient occlusion and aerial perspective (on the ground, desktop)
//   → bloom → lens (vignette, chromatic fringing, grain) → tone mapping
//
// The composer's own buffers have no anti-aliasing, so the scene is drawn into a 4x MSAA target
// and copied in. The depth lets ambient occlusion darken creases and contact points, distant
// ground fade into the colour of the sky behind it, and sunbeams show through gaps.

const quadVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

// Under MSAA a shader also runs a little outside the edge of a tiny triangle (a far planet a few
// pixels wide), where its maths can give NaN; bloom would smear one such pixel into black squares.
// So a NaN or infinite pixel takes the average of its good neighbours instead. (Checked by bits:
// isnan() can be optimised away.)
const sanitizeFragment = /* glsl */ `
uniform sampler2D tDiffuse;
varying vec2 vUv;
bool bad(vec4 c) {
  return any(equal(floatBitsToUint(c) & 0x7f800000u, uvec4(0x7f800000u)));
}
void main() {
  vec4 c = texture2D(tDiffuse, vUv);
  if (bad(c)) {
    vec2 px = 1.0 / vec2(textureSize(tDiffuse, 0));
    vec4 sum = vec4(0.0);
    float n = 0.0;
    for (int y = -2; y <= 2; y++) {
      for (int x = -2; x <= 2; x++) {
        vec4 s = texture2D(tDiffuse, vUv + vec2(x, y) * px);
        if (!bad(s)) { sum += s; n += 1.0; }
      }
    }
    c = n > 0.0 ? sum / n : vec4(0.0, 0.0, 0.0, 1.0);
  }
  gl_FragColor = c;
}
`

class ScenePass extends Pass {
  constructor(scene, camera, samples) {
    super()
    this.scene = scene
    this.camera = camera
    this.needsSwap = false
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples, depthTexture: new THREE.DepthTexture(1, 1) })
    this.copy = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: quadVertex,
      fragmentShader: sanitizeFragment,
      depthTest: false,
      depthWrite: false,
    }))
  }

  get depthTexture() { return this.target.depthTexture }

  setSize(w, h) { this.target.setSize(w, h) }

  render(renderer, writeBuffer, readBuffer) {
    renderer.setRenderTarget(this.target)
    renderer.clear()
    renderer.render(this.scene, this.camera)
    this.copy.material.uniforms.tDiffuse.value = this.target.texture
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer)
    this.copy.render(renderer)
  }

  dispose() {
    this.target.dispose()
    this.copy.material.dispose()
    this.copy.dispose()
  }
}

// GTAOPass (r163) reads a normal target even when it is given a depth texture to work from; it
// reconstructs normals from depth, so this one is never drawn into or allocated
class DepthAOPass extends GTAOPass {
  setGBuffer(depthTexture, normalTexture) {
    this.normalRenderTarget ??= new THREE.WebGLRenderTarget(1, 1)
    super.setGBuffer(depthTexture, normalTexture)
  }
}

const airFragment = /* glsl */ `
#define SHAFT_STEPS 18
uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform sampler2D tAO;
uniform samplerCube uSky;
uniform float uAO;
uniform vec3 uExt;
uniform float uHaze;
uniform vec3 uUp;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uMieG;
uniform float uMieK;
uniform float uShafts;
uniform vec2 uSunUv;
uniform float uAspect;
uniform float uFarDepth;
uniform mat4 uProjInv;
uniform mat4 uCamWorld;
varying vec2 vUv;

float hg(float c, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (12.566 * pow(1.0 + g2 - 2.0 * g * c, 1.5));
}

void main() {
  vec4 col = texture2D(tDiffuse, vUv);
  float z = texture2D(tDepth, vUv).x;
  // anything beyond the far depth is sky: the dome, the stars and the other worlds hung in it
  if (z < uFarDepth) {
    col.rgb *= mix(1.0, texture2D(tAO, vUv).r, uAO);
    if (uHaze > 0.0) {
      vec4 view = uProjInv * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
      view.xyz /= view.w;
      float dist = length(view.xyz);
      vec3 dir = normalize((uCamWorld * vec4(view.xyz, 0.0)).xyz);
      vec3 T = exp(-uExt * dist);
      // distant ground fades into the sky just above the horizon behind it
      float h = dot(dir, uUp);
      vec3 hd = normalize(dir - uUp * h + uUp * max(h, 0.05));
      vec3 sky = textureCube(uSky, hd).rgb;
      vec3 glow = uSunColor * uMieK * hg(dot(dir, uSunDir), uMieG);
      col.rgb = col.rgb * T + (sky + glow) * (1.0 - T) * uHaze;
    }
  }
  // sunbeams: light from the open sky near the sun, smeared towards it and blocked by whatever is in the way
  if (uShafts > 0.0) {
    vec2 delta = (uSunUv - vUv) / float(SHAFT_STEPS);
    // a random start along the first step trades banding for grain, which the lens adds anyway
    vec2 p = vUv + delta * (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 1.0);
    float light = 0.0;
    float w = 1.0;
    for (int i = 0; i < SHAFT_STEPS; i++) {
      p += delta;
      vec2 inside = step(vec2(0.0), p) * step(p, vec2(1.0));
      float open = step(uFarDepth, texture2D(tDepth, p).x) * inside.x * inside.y;
      float r = length((p - uSunUv) * vec2(uAspect, 1.0));
      light += open * w * exp(-r * 7.0);
      w *= 0.965;
    }
    float r0 = length((vUv - uSunUv) * vec2(uAspect, 1.0));
    col.rgb += uSunColor * light / float(SHAFT_STEPS) * uShafts * exp(-r0 * 1.8);
  }
  gl_FragColor = col;
}
`

class AirPass extends Pass {
  constructor() {
    super()
    this.uniforms = {
      tDiffuse: { value: null },
      tDepth: { value: null },
      tAO: { value: null },
      uSky: { value: null },
      uAO: { value: 0 },
      uExt: { value: new THREE.Vector3() },
      uHaze: { value: 0 },
      uUp: { value: new THREE.Vector3(0, 1, 0) },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunColor: { value: new THREE.Color() },
      uMieG: { value: 0.76 },
      uMieK: { value: 0 },
      uShafts: { value: 0 },
      uSunUv: { value: new THREE.Vector2() },
      uAspect: { value: 1 },
      uFarDepth: { value: 1 },
      uProjInv: { value: new THREE.Matrix4() },
      uCamWorld: { value: new THREE.Matrix4() },
    }
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: quadVertex,
      fragmentShader: airFragment,
      depthTest: false,
      depthWrite: false,
    }))
  }

  render(renderer, writeBuffer, readBuffer) {
    this.uniforms.tDiffuse.value = readBuffer.texture
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer)
    this.quad.render(renderer)
  }

  dispose() {
    this.quad.material.dispose()
    this.quad.dispose()
  }
}

const lensFragment = /* glsl */ `
uniform sampler2D tDiffuse;
uniform float uTime;
uniform float uAspect;
uniform float uVignette;
uniform float uFringe;
uniform float uGrain;
uniform vec2 uResolution;
varying vec2 vUv;

float hash(vec2 p) {
  p = fract(p * vec2(443.897, 441.423));
  p += dot(p, p.yx + 19.19);
  return fract((p.x + p.y) * p.x);
}

void main() {
  vec2 c = vUv - 0.5;
  // lateral chromatic aberration: colours part a little towards the corners, as in a real lens
  vec2 off = c * dot(c, c) * uFringe;
  vec3 col = vec3(texture2D(tDiffuse, vUv - off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv + off).b);
  // natural vignetting (cos^4 falloff of a wide lens, softened)
  float r = length(c * vec2(uAspect, 1.0));
  float cosA = 1.0 / sqrt(1.0 + r * r * 0.9);
  col *= mix(1.0, cosA * cosA * cosA * cosA, uVignette);
  // film grain, so smooth gradients in the sky don't band
  float n = hash(vUv * uResolution + fract(uTime * 7.31) * 113.0) - 0.5;
  col *= 1.0 + n * uGrain;
  gl_FragColor = vec4(col, 1.0);
}
`

class LensPass extends Pass {
  constructor() {
    super()
    this.uniforms = {
      tDiffuse: { value: null },
      uTime: { value: 0 },
      uAspect: { value: 1 },
      uVignette: { value: 0.55 },
      uFringe: { value: 0.004 },
      uGrain: { value: 0.035 },
      uResolution: { value: new THREE.Vector2(1, 1) },
    }
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: quadVertex,
      fragmentShader: lensFragment,
      depthTest: false,
      depthWrite: false,
    }))
  }

  setSize(w, h) {
    this.uniforms.uResolution.value.set(w, h)
    this.uniforms.uAspect.value = w / h
  }

  render(renderer, writeBuffer, readBuffer) {
    this.uniforms.tDiffuse.value = readBuffer.texture
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer)
    this.quad.render(renderer)
  }

  dispose() {
    this.quad.material.dispose()
    this.quad.dispose()
  }
}

// What a world's air does to the picture: see surfaceSky.js and surface.js for where it comes from.
//   { sky: cube texture, ext: Vector3 (per metre), haze: 0-1, sunDir, sunColor, mieG, mieK, shafts }
export function createPost(renderer, scene, camera, quality) {
  const high = quality !== 'low'
  const composer = new EffectComposer(renderer)
  const scenePass = new ScenePass(scene, camera, high ? 4 : 2)
  const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.7, 0.5, 0.9)
  const lens = new LensPass()
  composer.addPass(scenePass)

  let gtao = null
  let air = null
  if (high) {
    gtao = new DepthAOPass(scene, camera, 1, 1, { depthTexture: scenePass.depthTexture }, {
      radius: 0.9,
      distanceExponent: 1.4,
      thickness: 1.2,
      scale: 1.0,
      samples: 12,
    })
    // it only computes the occlusion; the air pass applies it, before the haze
    gtao.output = GTAOPass.OUTPUT.Off
    gtao.needsSwap = false
    gtao.enabled = false
    air = new AirPass()
    air.enabled = false
    air.uniforms.tDepth.value = scenePass.depthTexture
    air.uniforms.tAO.value = gtao.pdRenderTarget.texture
    composer.addPass(gtao)
    composer.addPass(air)
  }
  composer.addPass(bloom)
  composer.addPass(lens)
  composer.addPass(new OutputPass())

  let atmosphere = null
  const sunNdc = new THREE.Vector3()
  const farPoint = new THREE.Vector4()
  const forward = new THREE.Vector3()

  return {
    composer,
    bloom,
    scenePass,
    // the scene to draw, and on the ground, its air (null in space)
    setScene(nextScene, nextAtmosphere = null) {
      scenePass.scene = nextScene
      if (gtao) gtao.scene = nextScene
      atmosphere = nextAtmosphere
      const ground = Boolean(atmosphere)
      if (gtao) gtao.enabled = ground
      if (air) air.enabled = ground
      lens.uniforms.uVignette.value = ground ? 0.5 : 0.62
    },
    // w, h in CSS pixels, drawn at the renderer's pixel ratio; occlusion and bloom are soft
    // anyway, so they work at half that
    setSize(w, h) {
      const ratio = renderer.getPixelRatio()
      composer.setPixelRatio(ratio)
      composer.setSize(w, h)
      const hw = Math.max(1, Math.round(w * ratio / 2)), hh = Math.max(1, Math.round(h * ratio / 2))
      gtao?.setSize(hw, hh)
      bloom.setSize(hw, hh)
    },
    render(t) {
      lens.uniforms.uTime.value = t
      if (air?.enabled && atmosphere) {
        const u = air.uniforms
        camera.updateMatrixWorld()
        u.uProjInv.value.copy(camera.projectionMatrixInverse)
        u.uCamWorld.value.copy(camera.matrixWorld)
        u.uAspect.value = camera.aspect
        u.uAO.value = atmosphere.ao
        u.uSky.value = atmosphere.sky
        u.uExt.value.copy(atmosphere.ext)
        u.uHaze.value = atmosphere.haze
        u.uUp.value.copy(camera.position).normalize()
        u.uSunDir.value.copy(atmosphere.sunDir)
        u.uSunColor.value.copy(atmosphere.sunColor)
        u.uMieG.value = atmosphere.mieG
        u.uMieK.value = atmosphere.mieK
        // anything further than this is hung in the sky, not part of the ground
        farPoint.set(0, 0, -600, 1).applyMatrix4(camera.projectionMatrix)
        u.uFarDepth.value = (farPoint.z / farPoint.w) * 0.5 + 0.5
        // beams only when the sun is in front of the lens, fading as it leaves the frame
        sunNdc.copy(camera.position).addScaledVector(atmosphere.sunDir, 1000).project(camera)
        const ahead = atmosphere.sunDir.dot(camera.getWorldDirection(forward)) > 0
        const edge = Math.max(Math.abs(sunNdc.x), Math.abs(sunNdc.y))
        u.uSunUv.value.set(sunNdc.x * 0.5 + 0.5, sunNdc.y * 0.5 + 0.5)
        u.uShafts.value = ahead ? atmosphere.shafts * Math.max(0, Math.min(1, (1.6 - edge) / 0.6)) : 0
      }
      composer.render()
    },
    dispose() {
      composer.passes.forEach(p => p.dispose?.())
      composer.dispose?.()
    },
  }
}
