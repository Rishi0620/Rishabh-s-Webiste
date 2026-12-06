# Models a fir branch from needles and renders it top-down into an RGBA card texture.
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from mathutils import Vector, Matrix

reset()
rnd = random.Random(7)
scene = bpy.context.scene

bm = bmesh.new()
col = bm.loops.layers.color.new('Col')


def quad_strip(p0, p1, width, c0, c1, z=0.0):
    """A thin quad from p0 to p1 (in XY), colour c0 at the base, c1 at the tip."""
    d = (p1 - p0)
    side = Vector((-d.y, d.x, 0)).normalized() * width * 0.5
    vs = [bm.verts.new((p0 - side).to_tuple()), bm.verts.new((p0 + side).to_tuple()),
          bm.verts.new((p1 + side * 0.3).to_tuple()), bm.verts.new((p1 - side * 0.3).to_tuple())]
    for v in vs:
        v.co.z += z
    f = bm.faces.new(vs)
    for loop, c in zip(f.loops, (c0, c0, c1, c1)):
        loop[col] = (*c, 1)


def green(k):
    base = Vector((0.08, 0.19, 0.07)).lerp(Vector((0.19, 0.31, 0.09)), rnd.random())
    return tuple(base * k)


def twig(start, direction, length, depth, density):
    """A twig with needles on both sides; depth > 0 grows side twigs."""
    steps = max(6, int(length * density))
    direction = direction.normalized()
    side = Vector((-direction.y, direction.x, 0))
    bark = (0.09, 0.06, 0.04)
    quad_strip(start, start + direction * length, 0.018 * (1 + depth), bark, bark, z=0.004)
    for i in range(steps):
        t = (i + rnd.random() * 0.5) / steps
        p = start + direction * (length * t)
        taper = 1 - t * 0.55
        for s in (-1, 1):
            for _ in range(2):
                ang = math.radians(rnd.uniform(35, 75))
                nd = (direction * math.cos(ang) + side * s * math.sin(ang)).normalized()
                nl = rnd.uniform(0.07, 0.11) * taper * (0.9 + 0.2 * depth)
                shade = 0.55 + 0.35 * t + rnd.uniform(-0.08, 0.08)
                quad_strip(p, p + nd * nl, 0.019, green(shade * 0.7), green(shade * 1.25), z=rnd.uniform(0, 0.01))
        # needles lying along the twig, over it
        if rnd.random() < 0.7:
            nd = (direction + side * rnd.uniform(-0.4, 0.4)).normalized()
            quad_strip(p, p + nd * 0.08 * taper, 0.018, green(0.6), green(1.1), z=0.012)
        if depth > 0 and 0.08 < t < 0.85 and i % 2 == 0:
            s = 1 if (i // 2) % 2 == 0 else -1
            ang = math.radians(rnd.uniform(40, 58))
            d2 = (direction * math.cos(ang) + side * s * math.sin(ang))
            twig(p, d2, length * (1 - t) * rnd.uniform(0.36, 0.48), depth - 1, density)


twig(Vector((0, 0.04, 0)), Vector((0, 1, 0)), 1.9, 1, 30)
ob = mesh_object('branch', bm)
m = bpy.data.materials.new('albedo')
m.use_nodes = True
nt = m.node_tree
for n in list(nt.nodes):
    if n.type != 'OUTPUT_MATERIAL':
        nt.nodes.remove(n)
attr = nt.nodes.new('ShaderNodeVertexColor')
attr.layer_name = 'Col'
em = nt.nodes.new('ShaderNodeEmission')
nt.links.new(attr.outputs['Color'], em.inputs['Color'])
nt.links.new(em.outputs['Emission'], next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL').inputs['Surface'])
ob.data.materials.append(m)

# top-down orthographic: the card spans x -0.5..0.5, y 0..2
set_engine(scene, 'CYCLES')
scene.cycles.samples = 32
scene.cycles.use_denoising = False
scene.render.film_transparent = True
scene.render.resolution_x, scene.render.resolution_y = 512, 1024
scene.view_settings.view_transform = 'Standard'
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 2.0
cam.location = (0, 1.0, 5)
scene.collection.objects.link(cam)
scene.camera = cam
scene.world = bpy.data.worlds.new('w')
render(os.path.join(CACHE, 'fir_branch.png'))
