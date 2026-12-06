# What each world is built from: Poly Haven scans (CC0) for its three kinds of ground and its
# boulders, and how each scan is colour-graded to sit in that world's light.
#   ground: base (most of the land), low (beaches, dust in hollows, dunes), steep (cliffs, outcrops)
#   grade: sat (1 keeps colour, 0 greys it), tint (per-channel multiply), gain (overall brightness)

WORLDS = {
    'halcyon': {
        'ground': {
            'base': ('rocky_terrain_02', 1024, {}),
            'low': ('aerial_beach_01', 1024, {}),
            'steep': ('aerial_rocks_02', 512, {}),
        },
        'rock': ('rock_moss_set_02', {}),
    },
    # Mars: rust-red regolith with pebbles, butterscotch dust in the craters, layered sediment in the walls
    'ares': {
        'ground': {
            'base': ('red_dirt_mud_01', 1024, {'sat': 0.95, 'tint': (1.0, 0.86, 0.74)}),
            'low': ('sandy_gravel_02', 1024, {'sat': 1.1, 'tint': (1.04, 0.8, 0.62), 'gain': 0.95}),
            'steep': ('cliff_side', 512, {'sat': 0.95, 'tint': (1.04, 0.8, 0.66)}),
        },
        'rock': ('namaqualand_boulder_06', {'sat': 0.9, 'tint': (1.04, 0.82, 0.7)}),
    },
    # basalt flows: fractured black lava, craggy flow fronts on the slopes, clinker rubble by the lava
    'pyra': {
        'ground': {
            'base': ('dark_rock_02', 1024, {'sat': 0.5, 'gain': 0.4}),
            'low': ('gray_rocks', 1024, {'sat': 0.25, 'gain': 0.3}),
            'steep': ('dark_rock', 512, {'sat': 0.55, 'gain': 0.45}),
        },
        'rock': ('boulder_01', {'sat': 0.2, 'gain': 0.4}),
    },
    # an ice world: wind-packed snow, crusted firn in the crevasses, blue glacier ice on the slopes
    'cryo': {
        'ground': {
            'base': ('snow_02', 1024, {'tint': (0.96, 0.98, 1.02)}),
            'low': ('snow_03', 1024, {'sat': 0.2, 'tint': (0.9, 0.95, 1.02)}),
            'steep': ('snow_field_aerial', 512, {'sat': 0.0, 'tint': (0.6, 0.78, 0.95)}),
        },
        # ice blocks: a sharp-edged scan, whitened and blued, glossy
        'rock': ('moon_rock_05', {'sat': 0.0, 'tint': (0.8, 0.9, 1.0), 'gain': 1.3}, 'ice'),
    },
    # the Moon: grey regolith, finer dust pooled in crater floors, cratered and stony rims
    'selene': {
        'ground': {
            'base': ('moon_02', 1024, {'sat': 0.12}),
            'low': ('moon_04', 1024, {'sat': 0.12, 'gain': 0.95}),
            'steep': ('moon_meteor_01', 512, {'sat': 0.12}),
        },
        'rock': ('moon_rock_03', {'sat': 0.12}),
    },
    # desert: gravel pavement, rippled dune sand in the lows, weathered sandstone on slopes and mesas
    'khepri': {
        'ground': {
            'base': ('sandy_gravel_02', 1024, {}),
            'low': ('aerial_sand', 1024, {'sat': 0.75, 'tint': (1.08, 0.94, 0.78)}),
            'steep': ('worn_rock_natural_01', 512, {}),
        },
        'rock': ('namaqualand_boulder_04', {}),
    },
}


def grade_pixels(img, grade):
    """Colour-grade an image in place (sRGB values, alpha untouched)."""
    if not grade:
        return
    import numpy as np
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(-1, 4)
    rgb = px[:, :3]
    grey = rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    rgb[:] = grey[:, None] + (rgb - grey[:, None]) * grade.get('sat', 1.0)
    rgb *= np.array(grade.get('tint', (1, 1, 1)), dtype=np.float32) * grade.get('gain', 1.0)
    np.clip(rgb, 0, 1, out=rgb)
    img.pixels.foreach_set(px.ravel())
    img.update()
