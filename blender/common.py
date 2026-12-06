# Shared helpers for the headless Blender scripts (run them with blender/build.sh).
import bpy, bmesh, math, random, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, 'cache')        # Poly Haven downloads (fetch.sh) and in-between files
RENDERS = os.path.join(HERE, 'renders')    # preview stills of each asset
PUBLIC = os.path.join(os.path.dirname(HERE), 'public', 'worlds')
for d in (CACHE, RENDERS):
    os.makedirs(d, exist_ok=True)


def out_dir(world):
    """public/worlds/<world>/, where the site loads a world's assets from ('common' is shared)."""
    d = os.path.join(PUBLIC, world)
    os.makedirs(d, exist_ok=True)
    return d


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_engine(scene, want):
    try:
        scene.render.engine = want
    except TypeError as e:
        print('engine', want, 'unavailable:', e)


def principled(mat):
    return next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')


def material(name, color, metallic=0.0, roughness=0.5, emission=None, strength=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = principled(m)
    p.inputs['Base Color'].default_value = (*color, 1)
    p.inputs['Metallic'].default_value = metallic
    p.inputs['Roughness'].default_value = roughness
    if emission:
        p.inputs['Emission Color'].default_value = (*emission, 1)
        p.inputs['Emission Strength'].default_value = strength
    return m


def image_texture(mat, path, input_name, non_color=False, alpha_to=None):
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    tex = nodes.new('ShaderNodeTexImage')
    tex.image = bpy.data.images.load(path)
    if non_color:
        tex.image.colorspace_settings.name = 'Non-Color'
    p = principled(mat)
    if input_name == 'Normal':
        nm = nodes.new('ShaderNodeNormalMap')
        links.new(tex.outputs['Color'], nm.inputs['Color'])
        links.new(nm.outputs['Normal'], p.inputs['Normal'])
    else:
        links.new(tex.outputs['Color'], p.inputs[input_name])
    if alpha_to:
        links.new(tex.outputs['Alpha'], p.inputs['Alpha'])
    return tex


def mesh_object(name, bm, mat=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if mat:
        me.materials.append(mat)
    return ob


def tris(ob):
    deps = bpy.context.evaluated_depsgraph_get()
    return sum(len(p.vertices) - 2 for p in ob.evaluated_get(deps).data.polygons)


def export_glb(path, objects, draco=True):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    kw = dict(filepath=path, export_format='GLB', use_selection=True, export_apply=True,
              export_yup=True, export_texcoords=True, export_normals=True, export_cameras=False,
              export_lights=False, export_extras=False)
    if draco:
        kw.update(export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
                  export_draco_position_quantization=14, export_draco_normal_quantization=10,
                  export_draco_texcoord_quantization=12)
    props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    if 'export_image_format' in props:
        kw['export_image_format'] = 'WEBP' if 'WEBP' in [i.identifier for i in bpy.ops.export_scene.gltf.get_rna_type().properties['export_image_format'].enum_items] else 'AUTO'
    bpy.ops.export_scene.gltf(**kw)
    print('EXPORTED', path, os.path.getsize(path), 'bytes')


def studio(target_height=2.0, ortho=None, cam_dir=(1.0, -1.4, 0.7), look_z=None, lens=50, size=(900, 900)):
    """A simple lit studio for preview renders; returns the camera."""
    scene = bpy.context.scene
    set_engine(scene, 'CYCLES')
    scene.cycles.samples = 64
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.film_transparent = False
    world = bpy.data.worlds.new('w')
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.42, 0.55, 0.72, 1)
    bg.inputs['Strength'].default_value = 0.6
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 4.0
    sun.data.angle = math.radians(3)
    sun.rotation_euler = (math.radians(52), 0, math.radians(35))
    scene.collection.objects.link(sun)
    ground = bpy.data.meshes.new('ground')
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=60)
    bm.to_mesh(ground)
    g = bpy.data.objects.new('ground', ground)
    g.data.materials.append(material('groundmat', (0.32, 0.34, 0.3), roughness=0.95))
    scene.collection.objects.link(g)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.lens = lens
    scene.collection.objects.link(cam)
    scene.camera = cam
    d = sum(c * c for c in cam_dir) ** 0.5
    dist = target_height * 2.4
    lz = target_height * 0.45 if look_z is None else look_z
    cam.location = (cam_dir[0] / d * dist, cam_dir[1] / d * dist, lz + cam_dir[2] / d * dist)
    empty = bpy.data.objects.new('look', None)
    empty.location = (0, 0, lz)
    scene.collection.objects.link(empty)
    tc = cam.constraints.new('TRACK_TO')
    tc.target = empty
    tc.track_axis = 'TRACK_NEGATIVE_Z'
    tc.up_axis = 'UP_Y'
    return cam


def render(path):
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print('RENDERED', path)
