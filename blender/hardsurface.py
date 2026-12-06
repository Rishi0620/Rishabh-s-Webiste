# The landing-pad launch console and the beacon pylon: bevelled hard-surface models with baked
# ambient occlusion. Blender: Z up, the front faces -Y (three.js +Z after export).
# Parts made of the material named 'accent' are swapped for the world's glowing accent in code.
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from mathutils import Vector, Matrix, Euler

WHICH = os.environ.get('WHICH', 'console')  # or 'beacon'
reset()
scene = bpy.context.scene
col = scene.collection

PAINT = material('paint', (0.25, 0.27, 0.29), metallic=0.1, roughness=0.5)
DARK = material('dark', (0.06, 0.065, 0.075), metallic=0.65, roughness=0.36)
BLACK = material('rubber', (0.015, 0.015, 0.017), metallic=0.0, roughness=0.75)
ACCENT = material('accent', (0.6, 0.5, 1.0), emission=(0.6, 0.5, 1.0), strength=3)
parts = []


def finish(ob, mat, bevel=0.0, segs=2, parent=None):
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    for p in ob.data.polygons:
        p.use_smooth = True
    if bevel:
        b = ob.modifiers.new('bevel', 'BEVEL')
        b.width = bevel
        b.segments = segs
        b.limit_method = 'ANGLE'
        b.angle_limit = math.radians(35)
        b.harden_normals = True
    ob.modifiers.new('wn', 'WEIGHTED_NORMAL').keep_sharp = True
    if parent:
        ob.parent = parent
    parts.append(ob)
    return ob


def taper_box(name, bottom, top, z0, z1, mat, bevel=0.0, loc=(0, 0, 0), parent=None, rot=None):
    """A box from z0 to z1 whose footprint goes from bottom (w, d) to top (w, d)."""
    bm = bmesh.new()
    v = []
    for (w, d), z in ((bottom, z0), (top, z1)):
        for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            v.append(bm.verts.new((sx * w / 2, sy * d / 2, z)))
    for f in ((0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)):
        bm.faces.new([v[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = mesh_object(name, bm)
    ob.location = loc
    if rot:
        ob.rotation_euler = rot
    return finish(ob, mat, bevel, parent=parent)


def box(name, size, loc, mat, bevel=0.0, rot=None, parent=None):
    w, d, h = size
    return taper_box(name, (w, d), (w, d), -h / 2, h / 2, mat, bevel, loc=loc, rot=rot, parent=parent)


def prism(name, sides, r0, r1, z0, z1, mat, bevel=0.0, loc=(0, 0, 0), rot_z=0.0, parent=None):
    """A cylinder with `sides` sides, radius r0 at z0 to r1 at z1."""
    bm = bmesh.new()
    lo = [bm.verts.new((math.cos(a) * r0, math.sin(a) * r0, z0)) for a in (rot_z + k / sides * math.tau for k in range(sides))]
    hi = [bm.verts.new((math.cos(a) * r1, math.sin(a) * r1, z1)) for a in (rot_z + k / sides * math.tau for k in range(sides))]
    bm.faces.new(list(reversed(lo)))
    bm.faces.new(hi)
    for k in range(sides):
        k2 = (k + 1) % sides
        bm.faces.new((lo[k], lo[k2], hi[k2], hi[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = mesh_object(name, bm)
    ob.location = loc
    return finish(ob, mat, bevel, parent=parent)


def frame(name, outer, inner, y0, y1, mat, bevel=0.0, parent=None, loc=(0, 0, 0)):
    """A rectangular frame in the XZ plane (a screen surround), from y0 to y1."""
    bm = bmesh.new()
    (ow, oh), (iw, ih) = outer, inner
    rings = []
    for y in (y0, y1):
        o = [bm.verts.new((sx * ow / 2, y, sz * oh / 2)) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        i = [bm.verts.new((sx * iw / 2, y, sz * ih / 2)) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        rings.append((o, i))
    (o0, i0), (o1, i1) = rings
    for k in range(4):
        k2 = (k + 1) % 4
        bm.faces.new((o0[k], o0[k2], i0[k2], i0[k]))      # front
        bm.faces.new((o1[k2], o1[k], i1[k], i1[k2]))      # back
        bm.faces.new((o0[k2], o0[k], o1[k], o1[k2]))      # outside
        bm.faces.new((i0[k], i0[k2], i1[k2], i1[k]))      # inside
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = mesh_object(name, bm)
    ob.location = loc
    return finish(ob, mat, bevel, parent=parent)


def cyl(name, r, h, loc, mat, rot=(0, 0, 0), verts=16, bevel=0.0, parent=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=verts, radius1=r, radius2=r, depth=h)
    ob = mesh_object(name, bm)
    ob.location = loc
    ob.rotation_euler = rot
    return finish(ob, mat, bevel, parent=parent)


def tube(name, points, radius, mat):
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = radius
    cu.bevel_resolution = 3
    sp = cu.splines.new('BEZIER')
    sp.bezier_points.add(len(points) - 1)
    for bp, p in zip(sp.bezier_points, points):
        bp.co = p
        bp.handle_left_type = bp.handle_right_type = 'AUTO'
    sp.resolution_u = 8
    ob = bpy.data.objects.new(name, cu)
    col.objects.link(ob)
    ob.data.materials.append(mat)
    parts.append(ob)
    return ob


# ── the launch console ────────────────────────────────────────────────────────
def build_console():
    box('plinth', (1.92, 0.98, 0.12), (0, 0, 0.06), DARK, bevel=0.02)
    box('plinth_strip', (1.46, 0.012, 0.022), (0, -0.492, 0.068), ACCENT)
    taper_box('body', (1.5, 0.7), (1.32, 0.56), 0.12, 1.0, PAINT, bevel=0.025)
    box('body_cap', (1.38, 0.62, 0.05), (0, 0, 1.02), DARK, bevel=0.012)
    # front service panel on the sloping face, with vent slots
    slope = math.atan2(0.07, 0.88)
    ft = Euler((-slope, 0, 0))
    box('panel', (0.98, 0.03, 0.58), (0, -0.322, 0.58), DARK, bevel=0.01, rot=ft)
    for k in range(6):
        z = 0.38 + k * 0.075
        y = -0.35 + (z - 0.12) / 0.88 * 0.07 - 0.034
        box(f'vent{k}', (0.78, 0.02, 0.026), (0, y, z), BLACK, rot=ft)
    box('panel_led', (0.12, 0.012, 0.018), (0.38, -0.375 + (0.82 - 0.12) / 0.88 * 0.07, 0.82), ACCENT, rot=ft)
    # side handles
    for s in (-1, 1):
        x = s * 0.72
        tube(f'handle{s}', [(x, -0.12, 0.42), (x + s * 0.07, -0.12, 0.5), (x + s * 0.07, -0.12, 0.74), (x, -0.12, 0.82)], 0.018, DARK)
    # neck from the body to the screen housing
    taper_box('neck', (0.46, 0.26), (0.36, 0.2), 1.04, 1.42, DARK, bevel=0.015, loc=(0, 0.12, 0))
    # the screen housing, in the same tilted frame the code puts the screen in
    mount = bpy.data.objects.new('mount', None)
    col.objects.link(mount)
    mount.location = (0, 0, 1.56)
    mount.rotation_euler = (-0.6, 0, 0)
    taper_box('housing', (1.86, 0.1), (1.86, 0.1), -0.57, 0.57, PAINT, bevel=0.02, loc=(0, 0.07, 0), parent=mount)
    taper_box('housing_back', (1.6, 0.08), (1.6, 0.08), -0.46, 0.46, DARK, bevel=0.02, loc=(0, 0.15, 0), parent=mount)
    frame('bezel', (1.9, 1.18), (1.68, 0.98), -0.03, 0.025, DARK, bevel=0.008, parent=mount)
    box('visor', (1.9, 0.16, 0.025), (0, -0.07, 0.6), DARK, bevel=0.006, rot=(0.25, 0, 0), parent=mount)
    for sx in (-1, 1):
        for sz in (-1, 1):
            cyl(f'bolt{sx}{sz}', 0.022, 0.02, (sx * 0.895, -0.035, sz * 0.545), PAINT, rot=(math.pi / 2, 0, 0), verts=10, parent=mount)
    box('housing_strip', (0.012, 0.06, 0.8), (0.935, 0.07, 0), ACCENT, parent=mount)
    box('housing_strip2', (0.012, 0.06, 0.8), (-0.935, 0.07, 0), ACCENT, parent=mount)
    # a cable from the back of the housing down into the body
    tube('cable', [(0.42, 0.42, 1.68), (0.5, 0.5, 1.3), (0.48, 0.36, 0.9)], 0.028, BLACK)
    return 0.6  # AO distance


# ── the beacon pylon ──────────────────────────────────────────────────────────
def build_beacon():
    prism('plinth', 6, 3.5, 3.1, -0.1, 0.4, DARK, bevel=0.04)
    prism('deck', 6, 2.78, 2.72, 0.4, 0.44, PAINT, bevel=0.012)
    # accent rim between the deck and the plinth edge
    prism('rim', 6, 2.9, 2.88, 0.4, 0.425, ACCENT)
    # radial deck seams
    for k in range(6):
        a = k / 6 * math.tau + math.tau / 12
        box(f'seam{k}', (2.2, 0.03, 0.012), (math.cos(a) * 1.55, math.sin(a) * 1.55, 0.445), DARK, rot=(0, 0, a))
    # pylon foot, three tapered sections with dark grooves, and a crown
    prism('foot', 4, 1.05, 0.95, 0.44, 0.72, DARK, bevel=0.03, rot_z=math.pi / 4)
    sections = [(0.72, 2.3, 0.62, 0.52), (2.38, 4.0, 0.51, 0.42), (4.08, 5.45, 0.41, 0.33)]
    for k, (z0, z1, r0, r1) in enumerate(sections):
        prism(f'section{k}', 4, r0, r1, z0, z1, PAINT, bevel=0.025, rot_z=math.pi / 4)
        # corner light strips, a little proud of each corner
        for c in range(4):
            a = c / 4 * math.tau + math.pi / 4
            m0, m1 = r0 * 0.7071, r1 * 0.7071
            bm = bmesh.new()
            w = 0.035
            pts = []
            for r, z in ((m0, z0 + 0.12), (m1, z1 - 0.12)):
                cx, cy = math.cos(a) * r * 1.414 * 0.985, math.sin(a) * r * 1.414 * 0.985
                pts.append((cx, cy, z))
            tx, ty = -math.sin(a), math.cos(a)
            v = [bm.verts.new((p[0] + s * tx * w, p[1] + s * ty * w, p[2])) for p in pts for s in (-1, 1)]
            bm.faces.new((v[0], v[1], v[3], v[2]))
            bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.02)
            finish(mesh_object(f'strip{k}{c}', bm), ACCENT)
    prism('core_shaft', 4, 0.5, 0.3, 0.7, 5.5, DARK, rot_z=math.pi / 4)
    # buttress fins on each face of the lowest section
    for c in range(4):
        a = c / 4 * math.tau
        bm = bmesh.new()
        prof = [(0.36, 0.44), (1.35, 0.44), (1.35, 0.6), (0.36, 1.95)]
        tx, ty = -math.sin(a), math.cos(a)
        v = []
        for s_ in (-1, 1):
            v.append([bm.verts.new((math.cos(a) * r + tx * s_ * 0.07, math.sin(a) * r + ty * s_ * 0.07, z)) for r, z in prof])
        bm.faces.new(v[0])
        bm.faces.new(list(reversed(v[1])))
        for k in range(4):
            k2 = (k + 1) % 4
            bm.faces.new((v[0][k2], v[0][k], v[1][k], v[1][k2]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        finish(mesh_object(f'fin{c}', bm), DARK, bevel=0.02)
    # the crown that cradles the floating core (kept clear of the rings' sweep, 1.3 from the core)
    prism('crown', 8, 0.42, 0.48, 5.45, 5.62, DARK, bevel=0.015)
    for c in range(4):
        a = c / 4 * math.tau + math.pi / 4
        box(f'prong{c}', (0.07, 0.07, 0.22), (math.cos(a) * 0.4, math.sin(a) * 0.4, 5.7), DARK, bevel=0.01, rot=(0, 0, a))
        box(f'prong_tip{c}', (0.05, 0.05, 0.05), (math.cos(a) * 0.4, math.sin(a) * 0.4, 5.83), ACCENT, rot=(0, 0, a))
    return 1.2


ao_distance = build_console() if WHICH == 'console' else build_beacon()

# ── join everything but the accent into one mesh, unwrap, bake AO ─────────────
bpy.context.view_layer.update()
bpy.ops.object.select_all(action='DESELECT')
for o in parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.convert(target='MESH')   # applies modifiers, curves become meshes
meshes = [o for o in scene.objects if o.type == 'MESH' and o.select_get()]
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.join()
model = bpy.context.view_layer.objects.active
model.name = WHICH
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.004)
bpy.ops.object.mode_set(mode='OBJECT')

# a ground plane for contact shadows while baking; removed before export
gbm = bmesh.new()
bmesh.ops.create_grid(gbm, x_segments=1, y_segments=1, size=12)
ground = mesh_object('bake_ground', gbm, material('g', (0.5, 0.5, 0.5)))

set_engine(scene, 'CYCLES')
scene.cycles.samples = 96
scene.cycles.use_denoising = False
scene.world = bpy.data.worlds.new('bake')
scene.world.light_settings.distance = ao_distance
SIZE = 1024
ao = bpy.data.images.new(f'{WHICH}_ao', SIZE, SIZE, alpha=False)
for mat in model.data.materials:
    nt = mat.node_tree
    node = nt.nodes.new('ShaderNodeTexImage')
    node.image = ao
    node.image.colorspace_settings.name = 'Non-Color'
    nt.nodes.active = node
bpy.ops.object.select_all(action='DESELECT')
model.select_set(True)
bpy.context.view_layer.objects.active = model
bpy.ops.object.bake(type='AO', margin=6, use_clear=True)
ao.filepath_raw = os.path.join(CACHE, f'{WHICH}_ao.png')
ao.file_format = 'PNG'
ao.save()
ao.pack()
bpy.data.objects.remove(ground)

# hook the AO up as glTF occlusion (the exporter reads a group named 'glTF Material Output')
grp = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
if hasattr(grp, 'interface'):
    grp.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
else:
    grp.inputs.new('NodeSocketFloat', 'Occlusion')
for mat in model.data.materials:
    nt = mat.node_tree
    img = next(n for n in nt.nodes if n.type == 'TEX_IMAGE' and n.image == ao)
    if mat.name.startswith('accent'):
        nt.nodes.remove(img)
        continue
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    g = nt.nodes.new('ShaderNodeGroup')
    g.node_tree = grp
    nt.links.new(img.outputs['Color'], sep.inputs['Color'])
    nt.links.new(sep.outputs[0], g.inputs['Occlusion'])

print('TRIS', WHICH, tris(model))
export_glb(os.path.join(out_dir('common'), f'{WHICH}.glb'), [model])

# ── preview render, with the AO multiplied in so it shows ─────────────────────
for mat in model.data.materials:
    if mat.name.startswith('accent'):
        continue
    nt = mat.node_tree
    p = principled(mat)
    img = next(n for n in nt.nodes if n.type == 'TEX_IMAGE' and n.image == ao)
    mix = nt.nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    mix.blend_type = 'MULTIPLY'
    mix.inputs['Factor'].default_value = 1.0
    mix.inputs['A'].default_value = p.inputs['Base Color'].default_value[:]
    nt.links.new(img.outputs['Color'], mix.inputs['B'])
    nt.links.new(mix.outputs['Result'], p.inputs['Base Color'])
h = 2.2 if WHICH == 'console' else 6.4
studio(target_height=h, cam_dir=(0.9, -1.6, 0.55), look_z=h * 0.5, size=(800, 900))
render(os.path.join(RENDERS, f'{WHICH}.png'))
