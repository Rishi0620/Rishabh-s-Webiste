# Poly Haven rock_moss_set_02 (photoscan, CC0): its chunkiest boulder, cut down for instancing:
# decimated, centred and unit-sized.
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from mathutils import Vector

TARGET_TRIS = 700
reset()
bpy.ops.import_scene.gltf(filepath=os.path.join(CACHE, 'rock_moss_set_02/rock_moss_set_02_1k.gltf'))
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
before = tris(ob)
dec = ob.modifiers.new('decimate', 'DECIMATE')
dec.ratio = TARGET_TRIS / before
bpy.ops.object.modifier_apply(modifier=dec.name)

# centre on the bounding box, widest horizontal half-extent = 1 (Blender Z is up)
xs = [v.co.x for v in ob.data.vertices]
ys = [v.co.y for v in ob.data.vertices]
zs = [v.co.z for v in ob.data.vertices]
cx, cy, cz = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, (min(zs) + max(zs)) / 2
half = max(max(xs) - min(xs), max(ys) - min(ys)) / 2
for v in ob.data.vertices:
    v.co = Vector(((v.co.x - cx) / half, (v.co.y - cy) / half, (v.co.z - cz) / half))
print('TRIS', before, '->', tris(ob), 'height', (max(zs) - min(zs)) / half)

# colour stays at 1K (one boulder only uses part of the set's atlas), normal and roughness at 512
for img in bpy.data.images:
    if img.size[0] > 512 and 'diff' not in img.name:
        img.scale(512, 512)
        img.pack()

export_glb(os.path.join(OUT, 'rock.glb'), [ob])

studio(target_height=1.4, cam_dir=(1.0, -1.5, 0.6), look_z=0.2, size=(800, 600))
render(os.path.join(RENDERS, 'rock.png'))
