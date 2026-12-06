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
├── worlds/<world>/     Each world's ground textures (.webp) and boulders (.glb, Draco), built by blender/
├── worlds/common/      The console and beacon models every world shares
├── space/              Planet maps, the Milky Way, the star catalogue and the asteroid (see Space assets)
└── draco/              Draco decoder for the models, copied from three/examples/jsm/libs/draco/gltf
blender/                Headless scripts that build public/worlds/ and public/space/ (see World assets)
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
│   ├── bodies.js       Planets and moons: real maps or procedural, clouds, eclipses, ring shadows
│   ├── sun.js          The star: granulation, sunspots, limb darkening, chromosphere, corona
│   ├── air.js          Atmospheres, ray-marched (Rayleigh + Mie single scattering)
│   ├── ring.js         Saturn-style rings from a measured optical-depth profile
│   ├── spaceAssets.js  Fetches the space maps, star catalogue and asteroid (desktop only)
│   ├── system.js       The star system scene: star, worlds, moons, orbits, asteroid belt
│   ├── terrain.js      Walkable ground for each kind of world, levelled plazas for beacons
│   ├── materials.js    Ground detail and photo ground, water, lava, beacon beams, weather particles
│   ├── assets.js       Fetches a world's Blender models and textures, when it has them
│   ├── surfaceSky.js   The sky from the ground: physical scattering, clouds, and the light it casts
│   ├── grass.js        HALCYON's meadow: blades in tufts round the walker, wind, light through leaves
│   ├── pebbles.js      Loose stones round the walker on the rocky worlds
│   ├── post.js         After the render: ambient occlusion, haze and sun shafts, lens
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

- One `WebGLRenderer` with an `EffectComposer` (`engine/post.js`): a multisampled HDR render with
  depth → ground-truth ambient occlusion → aerial perspective and sun shafts from the depth buffer →
  bloom → ACES tone mapping → lens (vignetting, a touch of chromatic fringe, grain). Shader colours
  are linear HDR; anything brighter than the bloom threshold (the star, lava, beacons) glows.
- On the ground the sky is physical (`engine/surfaceSky.js`): Rayleigh and Mie single scattering
  through an Earth-scale atmosphere tinted per world, with drifting clouds. The same sky sets the
  sun's colour at every hour, lights the scene through a cube map it rebakes as you walk, and
  hazes distant ground through the post pass. HALCYON grows a wind-blown meadow of single blades
  (`engine/grass.js`) that glows when backlit, and the rocky worlds scatter Blender-made pebbles
  round your feet (`engine/pebbles.js`). Both are made only near the walker and only on desktop.
- Phones and narrow screens get a lighter build: fewer stars and asteroids, coarser planets and
  terrain, smaller shadow maps, a lower pixel ratio, and the old gradient sky with no grass,
  pebbles or ambient occlusion.
- Without WebGL the site falls back to the panels alone.
- A world's assets (`engine/assets.js`) start downloading when you set off to land, and replace the
  procedural ground, rocks, trees, console and beacons once they arrive, usually during the descent.
  They are skipped on the lighter build and on 2G/3G or data-saver connections; if they fail to load,
  the procedural world stays. Each world's are about 1 MB, plus 250 KB for the Draco decoder.
- The space assets (`engine/spaceAssets.js`, 2.9 MB in all) load in the background a moment after
  the page opens, on the same terms, and swap the procedural planets, sky and asteroids for the real
  ones as they arrive. Phones keep the procedural system and download none of it.
- Light in space is physical where it can be: one sun lights everything, moons and planets cast
  eclipse shadows with a penumbra the size of the sun's disc, rings shadow their planet and the
  planet shadows its rings, sunlight reddens through each atmosphere near the terminator, the
  asteroid belt turns faster on the inside (Kepler), and the Earth-like world's seas glint.
- On the ground: scenery is solid, slopes over 45° can't be climbed, you fall under each world's
  real surface gravity, water slows you to a wade and then a swim, and lava turns you back.

## World assets

Every world's ground level is built with Blender, driven headless from `blender/`:

| Asset | Made from |
|---|---|
| `common/console.glb`, `common/beacon.glb` | Modelled in code (`hardsurface.py`): bevelled parts, baked ambient occlusion. Parts with the `accent` material glow in the world's colour. |
| `halcyon/fir.glb` | A fir branch modelled from needles and rendered to a card texture (`branch.py`), on a trunk with whorls of bent cards (`tree.py`) |
| `<world>/rock.glb` | A Poly Haven boulder photoscan, decimated and graded to the world (`rock.py`) |
| `<world>/ground-*.webp` | Three Poly Haven ground scans per world (`textures.py`), projected from three sides in `materials.js` |
| `cryo/spires.glb` | Penitentes: blades of wind-sculpted ice (`ice.py`) |
| `<world>/pebble.glb` | The same scans as the rocks, cut down to 90 triangles (`rock.py` with `TRIS=90 TEX=128`), on ARES, PYRA, SELENE and KHEPRI |

`worlds.py` lists which scans each world uses and how each is colour-graded.

All Poly Haven sources are CC0. To rebuild everything (downloads the sources into `blender/cache/`
first, preview renders go to `blender/renders/`):

```bash
blender/build.sh                         # BLENDER=/path/to/blender to use another install
```

### Space assets

`blender/space.py` (Python 3 with Pillow and NumPy) turns real imagery into the maps the planets
wear; the worlds are fictional, so each borrows the closest real one:

| Asset | Made from |
|---|---|
| `stars.webp` | NASA/Goddard SVS *Deep Star Maps 2020*, galactic projection: the real Milky Way, baked into the sky cube |
| `stars.bin` | Yale Bright Star Catalogue (Hoffleit & Warren): the 9,000 naked-eye stars at their real positions, brightnesses and colours |
| `halcyon*.webp` | NASA Visible Earth *Blue Marble* (land, with a sea mask for the glint), *Black Marble 2012* (city lights), Solar System Scope clouds |
| `ares.webp` | Viking MDIM 2.1 colour mosaic of Mars (NASA/JPL/USGS) |
| `selene*.webp` | Solar System Scope's Moon, and a normal map from the JAXA/SELENE Kaguya laser altimeter DEM (USGS) |
| `cryo.webp` | Galileo/Voyager mosaic of Europa (NASA/JPL/USGS) |
| `pyra.webp` | Galileo/Voyager mosaic of Io (NASA/JPL/USGS), darkened toward basalt; its paterae glow |
| `khepri.webp` | Cassini ISS 938 nm map of Titan (NASA/JPL/SSI), coloured as dune seas |
| `jovis.webp` | Cassini's map of Jupiter (NASA/JPL/SSI, PIA07782) |
| `asteroid.glb` | Poly Haven's *moon_rock_03* scan, decimated to 300 triangles (`rock.py`) |

NASA, JPL, USGS and JAXA imagery is public domain or free to reuse with credit; Solar System Scope's
textures are CC BY 4.0. The sources download with the others (`blender/fetch.sh`) and
`blender/build.sh` runs `space.py` at the end; `python3 -I blender/space.py moon io` rebuilds
just those.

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
