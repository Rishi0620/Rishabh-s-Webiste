import * as THREE from 'three'

// ── Atmospheres ───────────────────────────────────────────────────────────────
// Single scattering through a shell of air, marched per pixel: Rayleigh scattering by molecules
// (blue sky, red sunsets) and Mie scattering by dust and droplets (pale haze, a bright forward
// glow round the sun), in an exponential atmosphere, with the planet's own shadow.
//
// Lengths are in planet radii. Real atmospheres are thinner than these: Earth's scale height is
// 0.13% of its radius. These are about six times that, so the limb still reads at the sizes the
// planets are drawn; the optical depths (how much light each colour loses going straight up) are
// the real ones for an Earth-like sky and plausible ones for the others.
export const AIR = {
  // nitrogen and oxygen; Rayleigh optical depth at 680 / 550 / 440 nm, and a little grey aerosol
  ocean: { hR: 0.008, hM: 0.0016, tauR: [0.042, 0.097, 0.237], tauM: [0.05, 0.05, 0.05], ssa: [0.92, 0.92, 0.92], g: 0.76 },
  // thin carbon dioxide and a lot of iron-oxide dust: it dims all colours alike but absorbs blue,
  // so what it scatters is butterscotch
  mars: { hR: 0.011, hM: 0.009, tauR: [0.003, 0.006, 0.014], tauM: [0.42, 0.43, 0.45], ssa: [0.97, 0.82, 0.6], g: 0.78 },
  // sulphurous ash
  volcanic: { hR: 0.01, hM: 0.007, tauR: [0.005, 0.012, 0.03], tauM: [0.5, 0.52, 0.55], ssa: [0.88, 0.62, 0.4], g: 0.7 },
  // a thin nitrogen haze
  ice: { hR: 0.01, hM: 0.004, tauR: [0.016, 0.037, 0.09], tauM: [0.02, 0.02, 0.02], ssa: [0.95, 0.95, 0.95], g: 0.7 },
  // an Earth-like sky with windblown sand in it
  desert: { hR: 0.008, hM: 0.004, tauR: [0.03, 0.07, 0.17], tauM: [0.2, 0.2, 0.21], ssa: [0.96, 0.86, 0.7], g: 0.75 },
  // the hydrogen above a gas giant's cloud tops, and a high ammonia haze
  gas: { hR: 0.012, hM: 0.006, tauR: [0.003, 0.007, 0.018], tauM: [0.08, 0.08, 0.08], ssa: [0.95, 0.88, 0.72], g: 0.7 },
}

// Dust and droplets throw most of what they scatter almost straight ahead, so that light stays in
// the beam. Delta-Eddington scaling: the beam only loses (1 - albedo x g^2) of the Mie extinction.
// Without it a dusty world is lit as if by a dimmer sun than it really gets.
function mieLoss(a) {
  return a.tauM.map((t, i) => t * (1 - a.ssa[i] * a.g * a.g))
}

// Zenith optical depth of a world's air, per channel: how much it reddens light near the terminator.
export function airTau(type) {
  const a = AIR[type]
  if (!a) return new THREE.Vector3()
  return new THREE.Vector3(...a.tauR).add(new THREE.Vector3(...mieLoss(a)))
}

const airVertex = /* glsl */ `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

const airFragment = /* glsl */ `
uniform vec3 uCenter;
uniform float uRadius;
uniform float uTop;
uniform vec3 uBetaR;
uniform vec3 uBetaM;
uniform vec3 uMieAlbedo;
uniform float uHR;
uniform float uHM;
uniform float uG;
uniform vec3 uSunPos;
uniform vec3 uSunColor;
uniform float uIntensity;
uniform vec4 uVeil;
varying vec3 vWorldPos;

// near and far distances along a ray to a sphere at the origin; far < near when it misses
vec2 sphere(vec3 o, vec3 d, float r) {
  float b = dot(o, d);
  float h = b * b - dot(o, o) + r * r;
  if (h < 0.0) return vec2(1e9, -1e9);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}

// optical depth from p to the top of the air towards the sun (Rayleigh, Mie)
vec2 towardsSun(vec3 p, vec3 L) {
  float far = sphere(p, L, uTop).y;
  float ds = far / 4.0;
  vec2 od = vec2(0.0);
  for (int j = 0; j < 4; j++) {
    float h = length(p + L * ds * (float(j) + 0.5)) - 1.0;
    od += exp(-vec2(h / uHR, h / uHM)) * ds;
  }
  return od;
}

void main() {
  vec3 ro = (cameraPosition - uCenter) / uRadius;
  vec3 rd = normalize(vWorldPos - cameraPosition);
  vec2 a = sphere(ro, rd, uTop);
  if (a.y <= 0.0) discard;
  float t0 = max(a.x, 0.0);
  float t1 = a.y;
  vec2 g = sphere(ro, rd, 1.0);
  if (g.y > 0.0 && g.x > 0.0) t1 = g.x;
  vec3 L = normalize(uSunPos - uCenter);

  const int STEPS = 14;
  float ds = (t1 - t0) / float(STEPS);
  vec3 sumR = vec3(0.0);
  vec3 sumM = vec3(0.0);
  vec2 od = vec2(0.0);
  for (int i = 0; i < STEPS; i++) {
    vec3 p = ro + rd * (t0 + ds * (float(i) + 0.5));
    float h = length(p) - 1.0;
    vec2 d = exp(-vec2(h / uHR, h / uHM)) * ds;
    od += d;
    // in the planet's shadow no sunlight reaches this bit of air
    vec2 s = sphere(p, L, 1.0);
    if (s.y > 0.0 && s.x > 0.0) continue;
    vec2 ls = towardsSun(p, L);
    vec3 tau = uBetaR * (od.x + ls.x) + uBetaM * (od.y + ls.y);
    vec3 att = exp(-tau);
    sumR += d.x * att;
    sumM += d.y * att;
  }
  float mu = dot(rd, L);
  float phaseR = 0.0597 * (1.0 + mu * mu);
  float g2 = uG * uG;
  float phaseM = 0.1194 * (1.0 - g2) * (1.0 + mu * mu) / ((2.0 + g2) * pow(1.0 + g2 - 2.0 * uG * mu, 1.5));
  vec3 col = uSunColor * uIntensity * (sumR * uBetaR * phaseR + sumM * uBetaM * uMieAlbedo * phaseM);
  vec3 trans = exp(-(uBetaR * od.x + uBetaM * od.y));
  float alpha = 1.0 - dot(trans, vec3(0.3333));
  // pre-multiplied: adds the glow and dims what lies behind by the air's transmittance
  gl_FragColor = vec4(col * (1.0 - uVeil.a), alpha * (1.0 - uVeil.a));
}
`

// The shell of air round a planet of radius r (in its group's space). update() keeps its centre,
// scale and the sun in step; the camera may fly inside it.
export function createAir(type, r, shared) {
  const a = AIR[type]
  const top = 1 + Math.max(a.hR, a.hM) * 7
  const beta = (tau, h) => new THREE.Vector3(...tau).divideScalar(h)
  const loss = mieLoss(a)
  const uniforms = {
    uCenter: { value: new THREE.Vector3() },
    uRadius: { value: r },
    uTop: { value: top },
    uBetaR: { value: beta(a.tauR, a.hR) },
    // uBetaM is what a beam loses (forward peak kept in it); uBetaM x uMieAlbedo is what is scattered
    uBetaM: { value: beta(loss, a.hM) },
    uMieAlbedo: { value: new THREE.Vector3(...a.tauM.map((t, i) => (t * a.ssa[i]) / loss[i])) },
    uHR: { value: a.hR },
    uHM: { value: a.hM },
    uG: { value: a.g },
    uSunPos: shared.uSunPos,
    uSunColor: shared.uSunColor,
    // the surfaces' sunlight is albedo x cos(angle), without the 1/pi; so is this, plus a little
    uIntensity: { value: 4.5 },
    uVeil: shared.uVeil,
  }
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(r * top, 96, 64),
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: airVertex,
      fragmentShader: airFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    })
  )
  const scale = new THREE.Vector3()
  return {
    mesh,
    update(camera) {
      mesh.getWorldPosition(uniforms.uCenter.value)
      mesh.getWorldScale(scale)
      uniforms.uRadius.value = r * scale.x
      // from inside the shell only its far side is in front of the camera
      const inside = camera.position.distanceTo(uniforms.uCenter.value) < uniforms.uRadius.value * top
      const side = inside ? THREE.BackSide : THREE.FrontSide
      if (mesh.material.side !== side) mesh.material.side = side
    },
  }
}
