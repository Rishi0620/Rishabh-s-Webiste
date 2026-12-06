# Poly Haven ground scans (CC0) to web-sized WebP for every world (worlds.py): colour, graded to
# the world, and OpenGL normal map for each of its three kinds of ground. Roughness is a constant
# in the shader, so it is not shipped.   WORLD=<name> limits it to one world.
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from worlds import WORLDS, grade_pixels

reset()
scene = bpy.context.scene
scene.render.image_settings.file_format = 'WEBP'
scene.render.image_settings.color_mode = 'RGB'
scene.view_settings.view_transform = 'Standard'
only = os.environ.get('WORLD')
for world, spec in WORLDS.items():
    if only and world != only:
        continue
    out = out_dir(world)
    for layer, (asset, size, grade) in spec['ground'].items():
        for src, dst, data in (('diffuse', 'color', False), ('nor_gl', 'normal', True)):
            img = bpy.data.images.load(os.path.join(CACHE, f'{asset}_{src}.jpg'))
            if data:
                img.colorspace_settings.name = 'Non-Color'
            if img.size[0] > size:
                img.scale(size, size)
            if not data:
                grade_pixels(img, grade)
            path = os.path.join(out, f'ground-{layer}-{dst}.webp')
            img.save_render(path, scene=scene, quality=78)
            bpy.data.images.remove(img)
            print('WROTE', path, os.path.getsize(path), 'bytes')
