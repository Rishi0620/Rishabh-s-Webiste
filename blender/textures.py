# Poly Haven ground scans (CC0) to web-sized WebP: colour and OpenGL normal map for each kind of
# ground on HALCYON. Roughness is a constant in the shader, so it is not shipped.
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from common import *

GROUND = {'grass': 'rocky_terrain_02', 'sand': 'aerial_beach_01', 'rock': 'aerial_rocks_02'}
# texture size: grass and sand are underfoot; rock covers cliffs you mostly see from afar
SIZE = {'grass': 1024, 'sand': 1024, 'rock': 512}
reset()
scene = bpy.context.scene
scene.render.image_settings.file_format = 'WEBP'
scene.render.image_settings.color_mode = 'RGB'
scene.view_settings.view_transform = 'Standard'
for name, asset in GROUND.items():
    for src, dst, data in (('diffuse', 'color', False), ('nor_gl', 'normal', True)):
        img = bpy.data.images.load(os.path.join(CACHE, f'{asset}_{src}.jpg'))
        if data:
            img.colorspace_settings.name = 'Non-Color'
        if img.size[0] > SIZE[name]:
            img.scale(SIZE[name], SIZE[name])
        path = os.path.join(OUT, f'ground-{name}-{dst}.webp')
        img.save_render(path, scene=scene, quality=78)
        print('WROTE', path, os.path.getsize(path), 'bytes')
