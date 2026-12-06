# Real maps of real worlds, turned into the textures of the star system as seen from space
# (public/space/). Sources are NASA / USGS / JPL (public domain) unless noted; fetch.sh downloads
# them into blender/cache/space/. Each world keeps its procedural look until these arrive, and
# phones never load them (see src/engine/spaceAssets.js).
#
#   python3 -I blender/space.py          (needs Pillow and numpy: pip install pillow numpy)
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None  # the USGS mosaics are hundreds of megapixels

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, 'cache', 'space')
OUT = os.path.join(HERE, '..', 'public', 'space')

COMMONS = 'https://upload.wikimedia.org/wikipedia/commons/thumb'
USGS = 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic'

# name: (url, credit). Commons only serves thumbnails at set widths, hence 3840px.
SOURCES = {
    # NASA/Goddard Scientific Visualization Studio, Deep Star Maps 2020 (galactic coordinates)
    'stars': (f'{COMMONS}/3/34/Deep_Star_Maps_2020_%E2%80%93_Starmap_2020_64k_gal.jpg/3840px-Deep_Star_Maps_2020_%E2%80%93_Starmap_2020_64k_gal.jpg', 'NASA/Goddard SVS'),
    # NASA Blue Marble: land surface, shallow water and shaded topography
    'earth': (f'{COMMONS}/9/91/Land_shallow_topo_2048.jpg/3840px-Land_shallow_topo_2048.jpg', 'NASA Visible Earth'),
    # NASA Black Marble 2012, city lights
    'earth-night': (f'{COMMONS}/b/ba/The_earth_at_night.jpg/3840px-The_earth_at_night.jpg', 'NASA Earth Observatory / NOAA NGDC'),
    # cloud cover, from NASA imagery (CC BY 4.0, Solar System Scope)
    'earth-clouds': ('https://upload.wikimedia.org/wikipedia/commons/e/ed/Solarsystemscope_texture_2k_earth_clouds.jpg', 'Solar System Scope, CC BY 4.0'),
    # Viking orbiter colour mosaic (MDIM 2.1)
    'mars': (f'{COMMONS}/1/1f/Mars_Viking_MDIM21_ClrMosaic_1km.jpg/3840px-Mars_Viking_MDIM21_ClrMosaic_1km.jpg', 'NASA/JPL/USGS'),
    # LRO camera colour mosaic (CC BY 4.0, Solar System Scope) and the Kaguya laser altimeter terrain
    'moon': ('https://upload.wikimedia.org/wikipedia/commons/2/26/Solarsystemscope_texture_2k_moon.jpg', 'NASA LRO via Solar System Scope, CC BY 4.0'),
    'moon-dem': (f'{USGS}/Moon_Kaguya_LALT_DEM_global_1895m.cub', 'JAXA/SELENE, USGS'),
    # Voyager and Galileo mosaics of Jupiter's moons, and Cassini's map of Titan's sand seas
    'europa': (f'{USGS}/Europa_Voyager_GalileoSSI_global_mosaic_500m.tif', 'NASA/JPL/USGS'),
    'io': (f'{USGS}/Io_GalileoSSI-Voyager_Global_Mosaic_ClrMerge_1km.tif', 'NASA/JPL/USGS'),
    'titan': (f'{USGS}/Titan_ISS_P19658_Mosaic_Global_4km.tif', 'NASA/JPL/Space Science Institute/USGS'),
    # Cassini's best global map of Jupiter (PIA07782)
    'jupiter': ('https://upload.wikimedia.org/wikipedia/commons/1/1e/Jupiter_Cylindrical_Map_-_Dec_2000_PIA07782.jpg', 'NASA/JPL/Space Science Institute'),
    # Yale Bright Star Catalogue, 5th edition: every star to magnitude 6.5, J2000 binary
    'bsc5': ('http://tdc-www.harvard.edu/catalogs/BSC5', 'Hoffleit & Warren, Yale University Observatory'),
}


def src(name):
    url = SOURCES[name][0]
    return os.path.join(CACHE, name + os.path.splitext(url.split('?')[0].split('/')[-1])[1])


if __name__ == '__main__' and len(sys.argv) > 1 and sys.argv[1] == 'list':
    for k, (url, _) in SOURCES.items():
        print(k, os.path.basename(src(k)), url)


# ── processing ────────────────────────────────────────────────────────────────

W, H = 2048, 1024


def load(name, mode='RGB', size=(W, H)):
    im = Image.open(src(name)).convert(mode)
    if im.size != size:
        im = im.resize(size, Image.LANCZOS, reducing_gap=3.0)
    return np.asarray(im, dtype=np.float32) / 255.0


def save(name, rgb, alpha=None, quality=82):
    rgb = np.clip(rgb * 255.0 + 0.5, 0, 255).astype(np.uint8)
    im = Image.fromarray(rgb if rgb.ndim == 3 else np.stack([rgb] * 3, -1))
    if alpha is not None:
        im.putalpha(Image.fromarray(np.clip(alpha * 255.0 + 0.5, 0, 255).astype(np.uint8)))
    path = os.path.join(OUT, name + '.webp')
    # exact: keep the colour under transparent pixels, the alpha is a mask and not transparency
    im.save(path, 'WEBP', quality=quality, method=6, alpha_quality=70, exact=True)
    print('WROTE', path, os.path.getsize(path) // 1024, 'KB')


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def luma(rgb):
    return rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)


def blur(gray, radius):
    im = Image.fromarray(np.clip(gray * 255.0, 0, 255).astype(np.uint8))
    return np.asarray(im.filter(ImageFilter.GaussianBlur(radius)), dtype=np.float32) / 255.0


def ramp(t, stops):
    """Colour along a ramp of (position, (r, g, b)) stops."""
    xs = np.array([s[0] for s in stops], np.float32)
    cs = np.array([s[1] for s in stops], np.float32)
    return np.stack([np.interp(t, xs, cs[:, i]) for i in range(3)], -1).astype(np.float32)


def stars():
    # the deep star map, with the faint JPEG noise floor taken out so empty sky stays black
    rgb = load('stars', size=(3840, 1920))
    rgb = np.clip((rgb - 0.012) / 0.988, 0.0, 1.0)
    save('stars', rgb, quality=80)


def earth():
    rgb = load('earth')
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    # open water: blue clearly above red, and not bright like ice or cloud
    water = smooth(b - r, 0.03, 0.12) * smooth(luma(rgb), 0.75, 0.55)
    save('halcyon', rgb, alpha=water)
    night = luma(load('earth-night'))
    save('halcyon-night', np.clip((night - 0.16) / 0.84, 0, 1) ** 1.3, quality=75)
    save('halcyon-clouds', luma(load('earth-clouds')), quality=78)


def mars():
    save('ares', load('mars'))


def moon():
    save('selene', load('moon'))
    # Kaguya laser altimetry: 5760 x 2880 signed 16-bit metres in 960px tiles, longitude 0..360
    raw = np.fromfile(src('moon-dem'), dtype='<i2', offset=65536, count=5760 * 2880)
    tiles = raw.reshape(3, 6, 960, 960).transpose(0, 2, 1, 3).reshape(2880, 5760).astype(np.float32)
    dem = np.roll(tiles, 2880, axis=1)  # centre on longitude 0, like the colour map
    dem = np.asarray(Image.fromarray(dem).resize((1024, 512), Image.LANCZOS), np.float32)
    normal_map('selene-normal', dem, radius=1737400.0, exaggerate=2.5)


def normal_map(name, dem, radius, exaggerate):
    h, w = dem.shape
    lat = (0.5 - (np.arange(h) + 0.5) / h) * np.pi
    dx = 2 * np.pi * radius / w * np.maximum(np.cos(lat), 0.05)[:, None]
    dy = np.pi * radius / h
    # east and north slopes; rows run north to south, longitude wraps
    sx = (np.roll(dem, -1, 1) - np.roll(dem, 1, 1)) / (2 * dx)
    sy = (np.vstack([dem[:1], dem[:-2], dem[-2:-1]]) - np.vstack([dem[1:2], dem[2:], dem[-1:]])) / (2 * dy)
    n = np.stack([-sx * exaggerate, -sy * exaggerate, np.ones_like(dem)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    save(name, n * 0.5 + 0.5, quality=88)


def europa():
    # a grey mosaic; Europa's bright water ice and the rust-brown salts along its cracks
    l = load('europa', 'L')
    gap = l < 0.02  # no data near the south pole
    l[gap] = np.median(l[~gap])
    l = np.clip((l - np.percentile(l, 1)) / (np.percentile(l, 99.5) - np.percentile(l, 1)), 0, 1)
    save('cryo', ramp(l, [(0.0, (0.30, 0.22, 0.17)), (0.35, (0.58, 0.47, 0.38)), (0.6, (0.80, 0.79, 0.77)), (1.0, (0.94, 0.96, 0.98))]))


def io():
    # Io's sulphur plains darkened towards fresh basalt; its dark paterae are where lava wells up
    rgb = load('io')
    l = luma(rgb)
    lava = smooth(blur(l, 6) - l, 0.04, 0.14) * smooth(l, 0.35, 0.15)
    grey = l[..., None]
    rock = (grey + (rgb - grey) * 0.45) * 0.78
    save('pyra', rock * (1 - lava[..., None] * 0.6), alpha=lava)


def titan():
    # Cassini's 938nm map: Titan's dark equatorial belts are its dune seas, bright terrain is bedrock
    l = blur(load('titan', 'L'), 0.8)
    l = np.clip((l - np.percentile(l, 2)) / (np.percentile(l, 99.5) - np.percentile(l, 2)), 0, 1)
    save('khepri', ramp(l, [(0.0, (0.55, 0.33, 0.18)), (0.3, (0.75, 0.52, 0.30)), (0.65, (0.86, 0.70, 0.48)), (1.0, (0.95, 0.88, 0.74))]))


def jupiter():
    save('jovis', load('jupiter'))


# J2000 equatorial to galactic coordinates (IAU 1958 definition, Hipparcos values)
EQ_TO_GAL = np.array([[-0.0548755604, -0.8734370902, -0.4838350155],
                      [0.4941094279, -0.4448296300, 0.7469822445],
                      [-0.8676661490, -0.1980763734, 0.4559837762]])
# B-V colour index at subclass 0 of each spectral class, and of the class after it
CLASS_BV = {'O': (-0.33, -0.30), 'B': (-0.30, 0.0), 'A': (0.0, 0.30), 'F': (0.30, 0.58),
            'G': (0.58, 0.81), 'K': (0.81, 1.40), 'M': (1.40, 2.0)}


def catalogue():
    # The real bright stars, as galactic unit vectors (int16 x3), V magnitude and temperature:
    # 8 bytes a star. Stars without a position (novae, deleted entries) are dropped.
    d = np.fromfile(src('bsc5'), dtype=np.uint8)
    rec = np.dtype([('xno', '<f4'), ('ra', '<f8'), ('dec', '<f8'), ('sp', 'S2'), ('mag', '<i2'), ('pmra', '<f4'), ('pmdec', '<f4')])
    st = np.frombuffer(d[28:].tobytes(), dtype=rec)
    st = st[(st['ra'] != 0) | (st['dec'] != 0)]
    eq = np.stack([np.cos(st['dec']) * np.cos(st['ra']), np.cos(st['dec']) * np.sin(st['ra']), np.sin(st['dec'])], -1)
    gal = eq @ EQ_TO_GAL.T
    bv = []
    for sp in st['sp']:
        c, sub = chr(sp[0]), chr(sp[1])
        a, b = CLASS_BV.get(c, (0.58, 0.81))
        bv.append(a + (b - a) * (int(sub) / 10 if sub.isdigit() else 0.5))
    bv = np.array(bv)
    temp = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62))  # Ballesteros (2012)
    out = np.zeros(len(st), dtype=[('x', '<i2'), ('y', '<i2'), ('z', '<i2'), ('mag', 'u1'), ('t', 'u1')])
    out['x'], out['y'], out['z'] = (np.round(gal * 32767).astype(np.int16)[:, i] for i in range(3))
    out['mag'] = np.clip(np.round((st['mag'] / 100 + 2) * 20), 0, 255)  # (V + 2) * 20
    out['t'] = np.clip(np.round(temp / 100), 0, 255)  # kelvin / 100
    path = os.path.join(OUT, 'stars.bin')
    out.tofile(path)
    print('WROTE', path, os.path.getsize(path) // 1024, 'KB,', len(out), 'stars')


if __name__ == '__main__' and sys.argv[1:2] != ['list']:
    os.makedirs(OUT, exist_ok=True)
    only = sys.argv[1:] or ['stars', 'catalogue', 'earth', 'mars', 'moon', 'europa', 'io', 'titan', 'jupiter']
    for step in only:
        globals()[step]()
