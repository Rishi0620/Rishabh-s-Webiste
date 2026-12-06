# A Poly Haven boulder scan (CC0) per world (worlds.py), cut down for instancing: its chunkiest
# piece, centred and unit-sized, decimated, its colour and detail baked onto a fresh unwrap.   WORLD=<name> (required)
# The belt's asteroid is the same thing, smaller:  WORLD=selene TRIS=300 TEX=256 OUT=<path>.glb
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from worlds import WORLDS, grade_pixels
from mathutils import Vector

TARGET_TRIS = int(os.environ.get('TRIS', 700))
TEX = int(os.environ.get('TEX', 1024))
world = os.environ['WORLD']
asset, grade, *finish = WORLDS[world]['rock']
reset()
bpy.ops.import_scene.gltf(filepath=os.path.join(CACHE, f'{asset}/{asset}_1k.gltf'))
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
def chunk(o):
    d = o.dimensions
    return min(d) / max(d) * d.x * d.y * d.z
for o in meshes:
    print('PIECE', o.name, len(o.data.vertices), tuple(round(x, 2) for x in o.dimensions), round(chunk(o), 4))
ob = max(meshes, key=chunk)
for o in meshes:
    if o is not ob:
        bpy.data.objects.remove(o)
print('PICKED', ob.name)
bpy.context.view_layer.objects.active = ob
ob.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# centre on the bounding box, widest horizontal half-extent = 1 (Blender Z is up)
xs = [v.co.x for v in ob.data.vertices]
ys = [v.co.y for v in ob.data.vertices]
zs = [v.co.z for v in ob.data.vertices]
cx, cy, cz = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, (min(zs) + max(zs)) / 2
half = max(max(xs) - min(xs), max(ys) - min(ys)) / 2
for v in ob.data.vertices:
    v.co = Vector(((v.co.x - cx) / half, (v.co.y - cy) / half, (v.co.z - cz) / half))
ob.data.update()

# the low-poly copy: welded, decimated, freshly unwrapped (decimating the scan's own UVs tears them)
low = ob.copy()
low.data = ob.data.copy()
bpy.context.scene.collection.objects.link(low)
bpy.ops.object.select_all(action='DESELECT')
bpy.context.view_layer.objects.active = low
low.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=1e-4)
bpy.ops.object.mode_set(mode='OBJECT')
before = tris(low)
dec = low.modifiers.new('decimate', 'DECIMATE')
dec.ratio = min(1.0, TARGET_TRIS / before)
bpy.ops.object.modifier_apply(modifier=dec.name)
for layer in list(low.data.uv_layers):
    low.data.uv_layers.remove(layer)
low.data.uv_layers.new(name='UVMap')
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.012)
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.shade_smooth()
print('TRIS', before, '->', tris(low), 'height', (max(zs) - min(zs)) / half)

# bake the scan's colour and surface detail onto it
scene = bpy.context.scene
set_engine(scene, 'CYCLES')
scene.cycles.samples = 8
bake = scene.render.bake
bake.use_selected_to_active = True
bake.cage_extrusion = 0.04
bake.max_ray_distance = 0.2
bake.margin = 6
color = bpy.data.images.new(f'{world}_rock_color', TEX, TEX)
normal = bpy.data.images.new(f'{world}_rock_normal', TEX // 2 if TEX > 256 else TEX, TEX // 2 if TEX > 256 else TEX)
normal.colorspace_settings.name = 'Non-Color'
mat = bpy.data.materials.new(f'{world}_rock')
mat.use_nodes = True
low.data.materials.clear()
low.data.materials.append(mat)
nodes, links = mat.node_tree.nodes, mat.node_tree.links
tex_c = nodes.new('ShaderNodeTexImage'); tex_c.image = color
tex_n = nodes.new('ShaderNodeTexImage'); tex_n.image = normal
bpy.ops.object.select_all(action='DESELECT')
ob.select_set(True)
low.select_set(True)
bpy.context.view_layer.objects.active = low
for img_node, kind in ((tex_c, 'DIFFUSE'), (tex_n, 'NORMAL')):
    nodes.active = img_node
    kw = dict(pass_filter={'COLOR'}) if kind == 'DIFFUSE' else {}
    bpy.ops.object.bake(type=kind, **kw)
grade_pixels(color, grade)
color.pack()
normal.pack()
bpy.data.objects.remove(ob)
ob = low

p = principled(mat)
links.new(tex_c.outputs['Color'], p.inputs['Base Color'])
nm = nodes.new('ShaderNodeNormalMap')
links.new(tex_n.outputs['Color'], nm.inputs['Color'])
links.new(nm.outputs['Normal'], p.inputs['Normal'])
p.inputs['Roughness'].default_value = 0.88
if finish == ['ice']:
    # glossy ice with a clear coat
    p.inputs['Roughness'].default_value = 0.22
    p.inputs['Coat Weight'].default_value = 1.0
    p.inputs['Coat Roughness'].default_value = 0.05

out = os.environ.get('OUT') or os.path.join(out_dir(world), 'rock.glb')
export_glb(out, [ob])

studio(target_height=1.4, cam_dir=(1.0, -1.5, 0.6), look_z=0.2, size=(800, 600))
render(os.path.join(RENDERS, os.path.basename(out).replace('.glb', '') + f'-{world}.png'))
