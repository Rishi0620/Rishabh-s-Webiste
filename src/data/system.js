// ── The star system ───────────────────────────────────────────────────────────
// The core section is the star; every other section is a world you can fly to and land on.
// Distances are scene units, angles are degrees around the star.
//
// To add a world: add a section to graph.js, a body here (pick a TYPE), and its beacons to
// stations.js.

export const STAR = { id: 'core', name: 'SOL-RB', radius: 7 }

export const BODIES = [
  { id: 'contact',    name: 'SELENE',  type: 'moon',     radius: 2.1, orbit: 22,  angle: 32,  seed: 11 },
  { id: 'about',      name: 'HALCYON', type: 'ocean',    radius: 3.3, orbit: 36,  angle: 208, seed: 3,  clouds: true, moons: 1 },
  { id: 'projects',   name: 'ARES',    type: 'mars',     radius: 3.0, orbit: 50,  angle: 322, seed: 7,  moons: 2 },
  { id: 'experience', name: 'PYRA',    type: 'volcanic', radius: 3.4, orbit: 66,  angle: 100, seed: 19 },
  { id: 'skills',     name: 'CRYO',    type: 'ice',      radius: 3.0, orbit: 104, angle: 166, seed: 23, moons: 1 },
  { id: 'archive',    name: 'KHEPRI',  type: 'desert',   radius: 3.8, orbit: 124, angle: 256, seed: 5,  ring: { inner: 1.5, outer: 2.6, tilt: 0.45 } },
  // scenery: no section, not landable
  { id: null,         name: 'JOVIS',   type: 'gas',      radius: 9,   orbit: 165, angle: 36,  seed: 31, moons: 3 },
]

export const BODY_MAP = Object.fromEntries(BODIES.filter(b => b.id).map(b => [b.id, b]))

// asteroid belt between the inner and outer worlds
export const BELT = { inner: 80, outer: 93 }

// how far the orbits lean out of the plane
const INCLINE = 0.05

export function orbitPosition(body, out = { x: 0, y: 0, z: 0 }) {
  const a = (body.angle * Math.PI) / 180
  out.x = Math.cos(a) * body.orbit
  out.z = Math.sin(a) * body.orbit
  out.y = out.z * INCLINE
  return out
}

// What each kind of world looks like. palette: six colours each shader and the terrain read in
// their own way (see bodies.js and terrain.js). sky: the view from the ground. gravity in m/s².
export const TYPES = {
  ocean: {
    label: 'Ocean world',
    palette: ['#082640', '#1a6f93', '#3d7a34', '#a3925a', '#6b6052', '#f4f7f9'],
    atmosphere: { color: '#5ea6ff', strength: 1.0 },
    sky: { zenith: '#2a66cf', horizon: '#b4d6f6', sunset: '#ff9658', density: 1 },
    fog: 0.0065,
    gravity: 9.81,
    sea: 'water',
  },
  mars: {
    label: 'Red desert world',
    palette: ['#8a3a1d', '#c56a3b', '#4a2617', '#e09a68', '#5c2d1b', '#efe4d8'],
    atmosphere: { color: '#f0a272', strength: 0.55 },
    sky: { zenith: '#6a4c3a', horizon: '#c99a72', sunset: '#6d93c4', density: 0.85 },
    fog: 0.0065,
    gravity: 3.72,
    sea: null,
  },
  volcanic: {
    label: 'Volcanic world',
    palette: ['#1a1613', '#3b312b', '#4a1606', '#ff5a18', '#ffc048', '#6e625a'],
    atmosphere: { color: '#ff7a3a', strength: 0.6 },
    sky: { zenith: '#2b1913', horizon: '#86513a', sunset: '#ff6a28', density: 0.75 },
    fog: 0.012,
    gravity: 8.87,
    sea: 'lava',
  },
  ice: {
    label: 'Ice world',
    palette: ['#9cc1d8', '#eaf4fb', '#57809c', '#cde8f6', '#7c9fb8', '#ffffff'],
    atmosphere: { color: '#a2dcff', strength: 0.5 },
    sky: { zenith: '#193a63', horizon: '#a3cbea', sunset: '#e6b2d6', density: 0.6 },
    fog: 0.007,
    gravity: 6.25,
    sea: null,
  },
  moon: {
    label: 'Airless moon',
    palette: ['#4c4a48', '#8b8885', '#2e2d2c', '#b7b4b0', '#666361', '#d2cfcb'],
    atmosphere: null,
    sky: { zenith: '#000000', horizon: '#000000', sunset: '#000000', density: 0 },
    fog: 0,
    gravity: 1.62,
    sea: null,
  },
  desert: {
    label: 'Ringed dune world',
    palette: ['#b6874f', '#e2ba7e', '#94653a', '#7a4e2e', '#5c3b25', '#f4e2bd'],
    atmosphere: { color: '#ffd29a', strength: 0.7 },
    sky: { zenith: '#4a74ae', horizon: '#f2d4aa', sunset: '#ff8648', density: 0.9 },
    fog: 0.006,
    gravity: 7.5,
    sea: null,
  },
  gas: {
    label: 'Gas giant',
    palette: ['#c9a47c', '#ecdcc0', '#9b6b4a', '#7d8ca2', '#c4583a', '#ffffff'],
    atmosphere: { color: '#ffdcb6', strength: 0.55 },
    sky: null,
    fog: 0,
    gravity: 0,
    sea: null,
  },
}

// radius of the walkable world, in scene units: small enough to feel the curve of the horizon
export const surfaceRadius = (body) => Math.round(46 + body.radius * 7.5)
