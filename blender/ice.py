# CRYO's ice spires: a cluster of penitentes, the blade-like spires sunlight sculpts out of glacier
# ice and snow. Thin, sharp blades in loose rows, roughened, whiter at the tips. Normalised like an
# octahedron (x, z in -1..1, y in -1..1) so it drops into the instanced spires the site already places.
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from mathutils import Vector, noise

rnd = random.Random(7)
reset()


def blade(name, x, y, height, width, depth, lean):
    """A tapered blade: a lens-shaped cross-section shrinking to a sharp, slightly leaning tip."""
    bm = bmesh.new()
    rings = 10
    sides = 10
    layers = []
    for i in range(rings + 1):
        t = i / rings
        # a ragged profile: the blade swells and pinches on its way up
        k = (1 - t) ** 0.8 * (1 + noise.noise(Vector((x * 5, y * 5, t * 4.0))) * 0.35)
        cx, cy, cz = x + lean[0] * t * height, y + lean[1] * t * height, t * height
        ring = []
        for j in range(sides):
            a = j / sides * math.tau
            # a lens: wide along x, thin along y, slightly pinched at the ends
            px = math.cos(a) * width * k
            py = math.sin(a) * depth * k * (0.6 + 0.4 * abs(math.sin(a)))
            ring.append(bm.verts.new((cx + px, cy + py, cz)))
        layers.append(ring)
    tip = bm.verts.new((x + lean[0] * height * 1.04, y + lean[1] * height * 1.04, height * 1.04))
    for i in range(rings):
        for j in range(sides):
            a, b = layers[i][j], layers[i][(j + 1) % sides]
            c, d = layers[i + 1][(j + 1) % sides], layers[i + 1][j]
            bm.faces.new((a, b, c, d))
    for j in range(sides):
        bm.faces.new((layers[-1][j], layers[-1][(j + 1) % sides], tip))
    bm.faces.new(list(reversed(layers[0])))
    # weathered: pits and ridges sculpted by the sun
    for v in bm.verts:
        p = Vector(v.co) * 4.0 + Vector((x * 7, y * 7, 0))
        v.co.x += noise.noise(p) * 0.12 * width
        v.co.y += noise.noise(p + Vector((5, 1, 2))) * 0.04
        v.co.z += noise.noise(p * 0.7 + Vector((2, 9, 4))) * 0.03
    return mesh_object(name, bm)


parts = []
# loose rows, all leaning the same way (towards the noon sun), tallest in the middle
rows = [-0.6, -0.2, 0.2, 0.6]
for r, ry in enumerate(rows):
    xs = [-0.7, -0.35, 0.0, 0.35, 0.7] if r % 2 == 0 else [-0.52, -0.17, 0.18, 0.53]
    for k, bx in enumerate(xs):
        middle = 1 - 0.45 * (abs(bx) + abs(ry)) / 1.3
        h = rnd.uniform(0.6, 1.0) * middle
        parts.append(blade(f'blade{r}{k}', bx + rnd.uniform(-0.07, 0.07), ry + rnd.uniform(-0.06, 0.06), h * 2.0,
                           rnd.uniform(0.15, 0.22), rnd.uniform(0.05, 0.08), (rnd.uniform(-0.03, 0.03), rnd.uniform(0.06, 0.1))))

bpy.ops.object.select_all(action='DESELECT')
for o in parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
ob = bpy.context.active_object
ob.name = 'penitentes'
bpy.ops.object.shade_smooth()

# whiter, frosted tips over denser blue ice at the base
me = ob.data
col = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
zs = [v.co.z for v in me.vertices]
top = max(zs)
for v in me.vertices:
    t = v.co.z / top
    base = (0.55, 0.74, 0.9)
    tip = (0.97, 0.99, 1.0)
    c = [b + (w - b) * min(1, t * 1.3) for b, w in zip(base, tip)]
    col.data[v.index].color = (*c, 1)

mat = material('ice', (1, 1, 1), roughness=0.18)
p = principled(mat)
p.inputs['Coat Weight'].default_value = 1.0
p.inputs['Coat Roughness'].default_value = 0.06
attr = mat.node_tree.nodes.new('ShaderNodeVertexColor')
attr.layer_name = 'Col'
mat.node_tree.links.new(attr.outputs['Color'], p.inputs['Base Color'])
me.materials.append(mat)

# normalise: x, y (Blender's ground plane) to -1..1 and height to -1..1, like an octahedron
xs = [v.co.x for v in me.vertices]
ys = [v.co.y for v in me.vertices]
half = max(max(xs) - min(xs), max(ys) - min(ys)) / 2
cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
for v in me.vertices:
    v.co = Vector(((v.co.x - cx) / half, (v.co.y - cy) / half, v.co.z / top * 2 - 1))
me.update()
print('TRIS', tris(ob))

export_glb(os.path.join(out_dir('cryo'), 'spires.glb'), [ob])
ob.location.z = 1.0  # stand it on the studio floor for the preview only
studio(target_height=1.2, cam_dir=(1.0, -1.8, 0.45), look_z=0.8, size=(700, 700))
render(os.path.join(RENDERS, 'spires.png'))
