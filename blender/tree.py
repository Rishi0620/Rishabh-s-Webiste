# A low-poly fir for instancing: a bark trunk and whorls of bent branch cards (fir_branch.png).
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from mathutils import Vector, Matrix

reset()
rnd = random.Random(11)

TOP = 4.3        # tip of the tree
CROWN = 0.85     # lowest branches
BASE_R = 1.15    # longest branch

# ── needles: branch cards ──────────────────────────────────────────────────────
needles = material('needles', (1, 1, 1), roughness=0.8)
needles.use_backface_culling = False
image_texture(needles, os.path.join(CACHE, 'fir_branch.png'), 'Base Color', alpha_to=True)

bm = bmesh.new()
uv = bm.loops.layers.uv.new('UVMap')
normals = []  # per vertex, filled in order of creation


def card(origin, yaw, length, pitch, droop, roll, segs=3):
    """A branch card from origin outwards, bending down towards its tip."""
    width = length * 0.62
    rows = []
    p = Vector(origin)
    d = Vector((math.cos(yaw), math.sin(yaw), 0))
    side = Vector((-math.sin(yaw), math.cos(yaw), 0))
    side = Matrix.Rotation(roll, 3, d) @ side
    for k in range(segs + 1):
        t = k / segs
        a = pitch - droop * t * t
        fwd = Vector((d.x * math.cos(a), d.y * math.cos(a), math.sin(a)))
        w = width * (0.55 + 0.45 * math.sin(math.pi * min(1, t * 1.25 + 0.15)))
        rows.append((p.copy(), side * (w * 0.5), t))
        p += fwd * (length / segs)
    verts = []
    for (c, s, t) in rows:
        a = bm.verts.new((c - s).to_tuple())
        b = bm.verts.new((c + s).to_tuple())
        verts.append((a, b, t))
        for v in (a, b):
            out = Vector((v.co.x, v.co.y, 0))
            n = (out.normalized() if out.length > 1e-4 else Vector((0, 0, 0))) + Vector((0, 0, 0.75))
            normals.append(n.normalized())
    for k in range(segs):
        a0, b0, t0 = verts[k]
        a1, b1, t1 = verts[k + 1]
        f = bm.faces.new((a0, b0, b1, a1))
        for loop, (u, v) in zip(f.loops, ((0, t0), (1, t0), (1, t1), (0, t1))):
            loop[uv].uv = (u, 0.02 + v * 0.96)


whorls = 12
for i in range(whorls):
    t = i / (whorls - 1)
    z = CROWN + (TOP - 0.4 - CROWN) * t + rnd.uniform(-0.04, 0.04)
    length = (BASE_R * (1 - t) ** 0.9 + 0.3) * rnd.uniform(0.92, 1.08)
    n = 6 if t < 0.4 else (5 if t < 0.75 else 4)
    off = rnd.random() * math.tau
    for j in range(n):
        yaw = off + j / n * math.tau + rnd.uniform(-0.25, 0.25)
        start = Vector((math.cos(yaw) * 0.04, math.sin(yaw) * 0.04, z))
        L = length * rnd.uniform(0.85, 1.1)
        droop = math.radians(rnd.uniform(26, 42)) * (1 - t * 0.5)
        # two cards per branch in a shallow V, so the crown has volume from every side
        for r in (-1, 1):
            card(start, yaw + r * 0.12, L * (1 if r < 0 else 0.88), pitch=math.radians(rnd.uniform(-2, 14)),
                 droop=droop, roll=r * rnd.uniform(0.45, 0.75))
# the leader: two crossed upright cards
for yaw in (0, math.pi / 2):
    card(Vector((0, 0, TOP - 0.75)), yaw, 0.8, pitch=math.radians(88), droop=0, roll=0, segs=1)

foliage = mesh_object('fir_needles', bm, needles)
me = foliage.data
me.shade_smooth() if hasattr(me, 'shade_smooth') else None
# soft canopy lighting: normals point outwards and up from the trunk
me.normals_split_custom_set_from_vertices(normals)

# ── trunk ─────────────────────────────────────────────────────────────────────
bark = material('bark', (1, 1, 1), roughness=0.92)
image_texture(bark, os.path.join(CACHE, 'pine_sapling_small_bark_diff.jpg'), 'Base Color').image.scale(256, 256)
bm = bmesh.new()
uv = bm.loops.layers.uv.new('UVMap')
sides, rings = 7, 4
grid = []
for r in range(rings + 1):
    t = r / rings
    z = -0.25 + (TOP - 0.3 + 0.25) * t
    rad = 0.1 * (1 - t) ** 1.2 + 0.012
    grid.append([bm.verts.new((math.cos(a) * rad, math.sin(a) * rad, z)) for a in (k / sides * math.tau for k in range(sides))])
for r in range(rings):
    for k in range(sides):
        k2 = (k + 1) % sides
        f = bm.faces.new((grid[r][k], grid[r][k2], grid[r + 1][k2], grid[r + 1][k]))
        u0, u1 = k / sides, (k + 1) / sides
        for loop, (u, v) in zip(f.loops, ((u0, r), (u1, r), (u1, r + 1), (u0, r + 1))):
            loop[uv].uv = (u, v * 1.2)
trunk = mesh_object('fir_trunk', bm, bark)
for p in trunk.data.polygons:
    p.use_smooth = True

print('TRIS needles', tris(foliage), 'trunk', tris(trunk))
export_glb(os.path.join(out_dir('halcyon'), 'fir.glb'), [foliage, trunk])

# ── preview render ───────────────────────────────────────────────────────────
studio(target_height=TOP, cam_dir=(1.0, -1.6, 0.35), look_z=TOP * 0.48, size=(700, 900))
render(os.path.join(RENDERS, 'fir.png'))
