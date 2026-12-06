import * as THREE from 'three'
import { GLSL_NOISE } from './noise'

// ── The star ──────────────────────────────────────────────────────────────────
// A G-type star seen from space in white light: a boiling granulated photosphere, darker and
// redder towards its limb, sunspots in two belts either side of the equator with bright faculae
// round them, and beyond the limb a thin red chromosphere, prominences and a streaming corona.

const sunVertex = /* glsl */ `
varying vec3 vObjN;
varying vec3 vWorldN;
varying vec3 vWorldPos;
void main() {
  vObjN = normal;
  vWorldN = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

const sunFragment = /* glsl */ `
uniform float uTime;
uniform float uBright;
varying vec3 vObjN;
varying vec3 vWorldN;
varying vec3 vWorldPos;
${GLSL_NOISE}

// nearest and second-nearest cell centre: granules are convection cells, about 1000 km across,
// lasting minutes, so their centres wander
vec2 cells(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  for (int x = -1; x <= 1; x++)
  for (int y = -1; y <= 1; y++)
  for (int z = -1; z <= 1; z++) {
    vec3 o = vec3(float(x), float(y), float(z));
    vec3 h = vec3(hash13(i + o), hash13(i + o + 17.3), hash13(i + o + 41.9));
    vec3 c = o + 0.5 + 0.38 * sin(uTime * 0.12 + 6.2831 * h);
    float d = length(c - f);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
  }
  return vec2(d1, d2);
}

void main() {
  vec3 n = normalize(vObjN);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float mu = clamp(dot(normalize(vWorldN), V), 0.0, 1.0);

  vec2 g = cells(n * 46.0);
  float granule = smoothstep(0.0, 0.3, g.y - g.x);
  float fine = snoise(n * 140.0 + vec3(uTime * 0.04)) * 0.5 + 0.5;
  float superg = fbm(n * 6.0 + vec3(uTime * 0.003), 3);

  // active regions keep to belts between about 8 and 35 degrees of latitude
  float lat = abs(n.y);
  float belt = smoothstep(0.1, 0.2, lat) * smoothstep(0.6, 0.42, lat);
  float activity = smoothstep(0.18, 0.42, fbm(n * 2.4 + vec3(11.0, uTime * 0.001, 3.0), 4)) * belt;
  float spots = fbm(n * 10.0 + 4.0, 4) * 0.5 + 0.5;
  float penumbra = smoothstep(0.6, 0.68, spots) * activity;
  float umbra = smoothstep(0.71, 0.76, spots) * activity;
  // penumbral filaments run out from each spot
  penumbra *= 0.8 + 0.2 * snoise(n * 90.0);
  // faculae: bright magnetic network round active regions, seen best near the limb
  float faculae = smoothstep(0.35, 0.6, spots) * activity * (1.0 - penumbra) * pow(1.0 - mu, 1.5);

  vec3 photo = vec3(1.0, 0.86, 0.66) * (0.8 + 0.2 * granule) * (0.95 + 0.05 * fine) * (0.97 + 0.06 * superg);
  photo *= 1.0 - penumbra * 0.42;
  photo *= 1.0 - umbra * 0.78;
  photo += vec3(0.45, 0.4, 0.3) * faculae;

  // limb darkening, quadratic law per channel: blue light comes from hotter, deeper layers
  float x = 1.0 - mu;
  vec3 limb = 1.0 - vec3(0.42, 0.58, 0.72) * x - vec3(0.2, 0.16, 0.12) * x * x;
  gl_FragColor = vec4(photo * limb * uBright, 1.0);
}
`

// everything beyond the limb, on a camera-facing quad through the star's centre (the star itself
// hides the inner part)
const coronaVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv * 2.0 - 1.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const coronaFragment = /* glsl */ `
uniform float uTime;
uniform float uDisc;
uniform vec2 uPole;
varying vec2 vUv;
${GLSL_NOISE}
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  vec2 dir = vUv / max(r, 1e-4);
  float ang = atan(vUv.y, vUv.x);
  // height above the limb, in stellar radii
  float h = max(r / uDisc - 1.0, 0.0);

  // K-corona: falls off steeply, with helmet streamers along the equator and plumes at the poles
  float pole = abs(dot(dir, uPole));
  vec3 a3 = vec3(cos(ang), sin(ang), 0.0);
  float rays = fbm(a3 * 3.0 + vec3(0.0, 0.0, uTime * 0.02), 4) * 0.5 + 0.5;
  float fineRays = fbm(a3 * 14.0 + vec3(h * 0.6, 0.0, uTime * 0.01), 3) * 0.5 + 0.5;
  float streamer = mix(1.0, 0.35, smoothstep(0.35, 0.9, pole)) * (0.4 + 1.2 * pow(rays, 2.0)) * (0.7 + 0.6 * fineRays);
  float corona = pow(1.0 + h, -3.2) * streamer * 0.5 + exp(-h * 1.4) * 0.03;

  // chromosphere: a thin red rim of hydrogen-alpha light, ragged with spicules
  float spicules = 0.6 + 0.4 * snoise(vec3(ang * 160.0, uTime * 0.3, 0.0));
  float chromo = exp(-h * 90.0) * spicules;

  // prominences: a few loops of cooler gas standing above the limb
  float site = smoothstep(0.62, 0.8, fbm(a3 * 2.0 + vec3(5.0, 1.0, uTime * 0.003), 3) * 0.5 + 0.5);
  float loop = fbm(vec3(ang * 26.0, h * 30.0, uTime * 0.05), 4) * 0.5 + 0.5;
  float prom = site * smoothstep(0.55, 0.75, loop) * exp(-h * 18.0) * step(0.002, h);

  vec3 col = vec3(1.0, 0.93, 0.82) * corona
           + vec3(1.0, 0.18, 0.22) * chromo * 1.6
           + vec3(1.0, 0.3, 0.32) * prom * 1.2;
  gl_FragColor = vec4(col * smoothstep(1.0, 0.75, r), 1.0);
}
`

export function createSun(radius) {
  const group = new THREE.Group()
  // bright enough to glow, not so bright that the bloom hides the granulation and the spots
  const uniforms = { uTime: { value: 0 }, uBright: { value: 1.0 } }
  const surface = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 128, 96),
    new THREE.ShaderMaterial({ uniforms, vertexShader: sunVertex, fragmentShader: sunFragment })
  )
  group.add(surface)

  const coronaSize = radius * 9
  const coronaUniforms = {
    uTime: uniforms.uTime,
    uDisc: { value: radius / (coronaSize / 2) },
    uPole: { value: new THREE.Vector2(0, 1) },
  }
  const corona = new THREE.Mesh(
    new THREE.PlaneGeometry(coronaSize, coronaSize),
    new THREE.ShaderMaterial({
      uniforms: coronaUniforms,
      vertexShader: coronaVertex,
      fragmentShader: coronaFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  )
  group.add(corona)

  // lights the asteroids, which use a standard material
  const light = new THREE.PointLight(0xfff0dd, 5, 0, 0)
  group.add(light)

  const axis = new THREE.Vector3()
  return {
    group,
    surface,
    update(t, camera) {
      uniforms.uTime.value = t
      // the Sun turns once in about 25 days at its equator
      surface.rotation.y = t * 0.004
      corona.quaternion.copy(camera.quaternion)
      // the star's spin axis as it appears on screen, so streamers hug its equator
      axis.set(0, 1, 0).transformDirection(camera.matrixWorldInverse)
      const len = Math.hypot(axis.x, axis.y)
      if (len > 1e-3) coronaUniforms.uPole.value.set(axis.x / len, axis.y / len)
    },
  }
}
