# UserOS 2.0 — Rishabh Bhargav's personal website

A portfolio you explore as a star system, built with **React + Vite + Three.js**.
The core section is the star; every other section is a world. Fly to a world to read its panel, or
land on it and walk among its beacons: each one holds part of the portfolio.

**Live:** https://rishabh-bhargav-site.vercel.app

| World | Section | Kind |
|---|---|---|
| SOL-RB (the star) | Core | profile, stats |
| HALCYON | About | ocean world: forests, mountains, clouds, city lights at night |
| ARES | Projects | red desert: canyons, craters, dust storms |
| PYRA | Experience | volcanic: lava seas, rifts, embers |
| CRYO | Skills | ice world: crevasses, crystal spires, snow |
| SELENE | Contact | airless moon: craters, a black sky by day |
| KHEPRI | Archive | ringed dune world: mesas, rings across the sky |

Every planet, sky and patch of ground is generated from noise. HALCYON also has a photo-real
ground level made in Blender (see [World assets](#world-assets)), loaded when you land on it from a
desktop; everywhere else, and on phones, the procedural look is all there is.

---

## Quick start

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # production build in dist/
npm run preview   # serve the production build
```

---

## Project structure

```
index.html              Entry HTML (title, meta tags, no-JS fallback)
public/
├── favicon.svg
├── worlds/halcyon/     HALCYON's models (.glb, Draco) and ground textures (.webp), built by blender/
└── draco/              Draco decoder for the models, copied from three/examples/jsm/libs/draco/gltf
blender/                Headless Blender scripts that build public/worlds/ (see World assets)
src/
├── main.jsx            React root mount
├── App.jsx             Wires the engine, input and UI together; tracks space / surface mode
├── index.css           Global CSS variables + reset
│
├── data/
│   ├── content.js      Everything the site says — edit this to update the portfolio
│   ├── graph.js        The sections: order, labels, UI accent colours
│   ├── system.js       The star system: each section's world, orbit and kind; what each kind looks like
│   └── stations.js     The beacons on each world and what they show
│
├── engine/             Three.js, no React
│   ├── noise.js        Simplex noise + fbm, in GLSL (shaders) and JS (terrain)
│   ├── sky.js          Milky Way / nebula cube map (baked once) and the star field
│   ├── bodies.js       Planet, cloud, atmosphere, ring and star shaders
│   ├── system.js       The star system scene: star, worlds, moons, orbits, asteroid belt
│   ├── terrain.js      Walkable ground for each kind of world, levelled plazas for beacons
│   ├── materials.js    Ground detail and photo ground, water, lava, beacon beams, weather particles
│   ├── assets.js       Fetches a world's Blender models and textures, when it has them
│   └── surface.js      A world's surface: sky, light, ground, scenery, landing pad, beacons
│
├── hooks/
│   ├── useScene.js     The engine: rendering + bloom, flights, landing / take-off, walking
│   ├── useCamera.js    Keyboard, mouse look, pointer lock, touch
│   └── useCssVarHeight.js
│
└── components/
    ├── HUD.jsx          Top bar: status, clock, section nav, contact links
    ├── Panel.jsx        A section's panel in space, with the Land button
    ├── SurfaceHUD.jsx   On a world: compass, telemetry, beacon list, return to orbit
    ├── StationCard.jsx  What a beacon says, while you stand at it
    ├── Overlays.jsx     Planet markers, lens flare, entry fade, touch joystick
    ├── Console.jsx      Terminal: boot sequence + commands
    └── LockOverlay.jsx  Splash screen, crosshair, controls hint, fly bar
```

---

## Updating content

All copy lives in `src/data/content.js`:

| Export | Shown in |
|---|---|
| `PROFILE` | Core and About panels, splash, console `whoami`, beacons on HALCYON |
| `PROJECTS` | Projects panel, console `projects` / `open`, one beacon each on ARES |
| `EXPERIENCE` | Experience panel, one beacon each on PYRA |
| `SKILLS` | Skills panel, beacons on CRYO |
| `CONTACT`, `AVAILABILITY` | Contact panel, top bar links, beacons on SELENE |
| `ARCHIVE` | Archive panel, beacons on KHEPRI |

Add a project to `PROJECTS` and it gets a card in the panel and its own beacon on ARES. Give it
`links: { live, repo }` and the card shows the links; standing at its beacon, **E** opens them.

## Adding a world

1. Add the section to `NODES` in `src/data/graph.js`.
2. Add a body to `BODIES` in `src/data/system.js` with an orbit, a size and a `type`
   (`ocean`, `mars`, `volcanic`, `ice`, `moon`, `desert`), or add a new type to `TYPES`.
3. Add its beacons to `STATIONS` in `src/data/stations.js`.
4. Add its panel content to `CONTENT_MAP` and `PANEL_META` in `Panel.jsx`.

---

## Controls

**In space**

| Input | Action |
|---|---|
| **ENTER SYSTEM** / click | Enter the 3D space; the cursor is captured |
| **SKIP TO PORTFOLIO** | Open the panels straight away, without free look |
| **Mouse move** | Look around, a full 360° |
| **W A S D** / arrows, **Q / E** | Fly; down / up |
| **Shift** | Boost |
| **Click a world** (or its marker) | Fly there and open its panel |
| **LAND** in a panel | Descend to the surface |
| **ESC** | Close the open panel; with none open, release the cursor and leave the 3D space |
| **/** | Focus the console |

**On a world**

| Input | Action |
|---|---|
| **W A S D** / arrows | Walk |
| **Shift** / **Space** | Run / jump (gravity differs from world to world) |
| **Mouse move** | Look around |
| **Click a beacon** (or its row, or its compass marker) | Walk to it |
| **Click the console on the landing pad** | Return to orbit (from afar, a click walks you back to the pad first) |
| **Mouse wheel** | Scroll the beacon card you're reading |
| **E** | Open the link at the beacon you're standing at |
| **T** / **RETURN TO ORBIT** button | Take off from anywhere |
| **ESC** | Release the cursor (you stay on the ground) |

Touch: drag to look, tap a world or a beacon to go there; on a world, the stick walks and tapping
the pad console launches you.

A pale column of light marks the landing pad on every world, and the compass and beacon list show
the way back to it.
The top nav works everywhere: from a world's surface it takes off and flies to the section.

## Console commands

```
help              list all commands
whoami            operator identity
ls                list nodes
goto <node>       fly to a world
land [world]      land on a world (or the current one): `land ares`, `land projects`
orbit             leave the surface for orbit
projects          list projects
open <project>    open a project's live site or repo
contact           print contact channels
sudo hire         elevated hire request
sudo oc           toggle overclocked mode (colour shift)
clear             clear the buffer
↑ / ↓  history    Tab  autocomplete    Esc  leave the console
```

---

## Rendering notes

- One `WebGLRenderer` with an `EffectComposer` (render → bloom → ACES tone mapping). Shader colours
  are linear HDR; anything brighter than the bloom threshold (the star, lava, beacons) glows.
- Phones and narrow screens get a lighter build: fewer stars and asteroids, coarser planets and
  terrain, smaller shadow maps and a lower pixel ratio.
- Without WebGL the site falls back to the panels alone.
- A world's assets (`engine/assets.js`) start downloading when you set off to land, and replace the
  procedural ground, rocks, trees, console and beacons once they arrive, usually during the descent.
  They are skipped on the lighter build and on 2G/3G or data-saver connections; if they fail to load,
  the procedural world stays. HALCYON's are about 1 MB, plus 250 KB for the Draco decoder.

## World assets

HALCYON's ground level is built with Blender, driven headless from `blender/`:

| Asset | Made from |
|---|---|
| `console.glb`, `beacon.glb` | Modelled in code (`hardsurface.py`): bevelled parts, baked ambient occlusion. Parts with the `accent` material glow in the world's colour. |
| `fir.glb` | A fir branch modelled from needles and rendered to a card texture (`branch.py`), on a trunk with whorls of bent cards (`tree.py`) |
| `rock.glb` | Poly Haven's *rock_moss_set_02* photoscan, decimated (`rock.py`) |
| `ground-*.webp` | Poly Haven's *rocky_terrain_02*, *aerial_beach_01* and *aerial_rocks_02* (`textures.py`), projected from three sides in `materials.js` |

All Poly Haven sources are CC0. To rebuild everything (downloads the sources into `blender/cache/`
first, preview renders go to `blender/renders/`):

```bash
blender/build.sh                         # BLENDER=/path/to/blender to use another install
```

When three.js is upgraded, copy `draco_decoder.wasm` and `draco_wasm_wrapper.js` from
`node_modules/three/examples/jsm/libs/draco/gltf/` into `public/draco/` again.

## Deployment

Hosted on Vercel (project `rishabh-bhargav-site`). From the repo root:

```bash
npx vercel@latest deploy --prod
```

## Design tokens

```css
--bg:   #030509   /* background */
--sig:  #7CFFB2   /* signal green — primary accent */
--vio:  #B89CFF   /* violet — secondary */
--amb:  #FFC76A   /* amber */
--red:  #FF6A6A   /* errors */
--txt:  #f0faf4   /* body text */
--bar:  #dcefe5   /* top and bottom bar text */
--mut:  #b8d4c4   /* muted text */
--dim:  #8aaa98   /* dim text */
```
