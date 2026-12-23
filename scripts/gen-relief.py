"""Bake medium-distance terrain detail into one local texture, using the
same projection and Terrarium source as gen-landscape.py. No road edits.
"""
import json
import runpy
from pathlib import Path

import numpy as np
from PIL import Image

from PIL import ImageDraw

from world_inputs import field_tint, parcel_tint, route_hash

geo = runpy.run_path(str(Path(__file__).with_name('gen-landscape.py')))
folder = geo['ARGS'].output_dir
route = geo['ARGS'].route
style = geo['STYLE']
profile = json.loads((folder / f'{route}.json').read_text())
size = geo['CONFIG']['routes'][route].get('reliefSize', 2048)
if size not in (2048, 3072):
    raise ValueError('Unsupported relief texture size')
axis = lambda key: np.linspace(profile[key][48], profile[key][-49], size)
x, z = axis('east'), axis('south')
lat = profile['lat'] - z / geo['DEG']
lon = profile['lon'] + x / (geo['DEG'] * np.cos(np.radians(profile['lat'])))
h = geo['elevation'](lat, lon).astype('f')
rng = np.random.default_rng(38)


def noise(n):
    field = rng.standard_normal((n, n)).astype('f')
    return np.asarray(Image.fromarray(field).resize((size, size), Image.Resampling.BICUBIC))


# WorldCover tree fraction, projected on the same samples as the stored DEM.
# Avoid allocating a stack of nine full-size global samples.
forest = np.empty_like(h)
codes = list(profile.get('coverCodes', [10, 50, 60]))
crop_channel = codes.index(40) if 40 in codes and style['architecture'] == 'lowlands' else -1
crop = np.zeros_like(h)
water_channel = codes.index(80) if 80 in codes else -1
water = np.zeros_like(h)
for i in range(0, size, 64):
    counts = geo['cover'](lat[i:i+64], lon, geo['DEG'] * np.cos(np.radians(profile['lat'])), codes)
    channels = np.frombuffer(counts, 'u1').reshape(len(codes), 64, size)
    forest[i:i+64] = channels[0] / 9
    if crop_channel >= 0:
        crop[i:i+64] = channels[crop_channel] / 9
    if water_channel >= 0:
        water[i:i+64] = channels[water_channel] / 9


# A fine stochastic breakup represents talus and wind-scoured snow. It only
# affects colour. Preserve measured heights and the directional light at runtime.
fine = noise(size)
rough = noise(160) + 0.6 * noise(530) + 0.38 * fine
dz, dx = np.gradient(h, z[1]-z[0], x[1]-x[0])
steep = np.hypot(dx, dz)
# Bake only local occlusion and sub-mesh detail. The sun provides the
# large-scale directional light at ride time, including in live weather.
def neighbourhood(values, radius):
    return sum(np.roll(values, k, axis=a) for k in (-radius, radius) for a in (0, 1)) * 0.25


relief = np.zeros_like(h)
for span in (2, 6, 18):
    relief += np.clip((h - neighbourhood(h, span)) / (span * 4), -1, 1)
slope = dx + dz
micro = slope - neighbourhood(slope, 5)
shade = np.clip(0.94 + 0.16 * relief + 0.29 * micro, 0.51, 1.16)
# Inclined bedding follows the DEM. Break continuous seams at fractures.
bedding = h - 0.22 * x[None, :] + 0.09 * z[:, None] + 13 * rough
joint = np.sin(bedding * 0.074) + 0.5 * np.sin(bedding * 0.14)
stone_detail = np.clip(1 + 0.09 * joint + 0.077 * rough + 0.08 * fine, 0.53, 1.31)
snow = np.clip((h - style['snowBake'] - dz * style['snowAspect'] - steep * style['snowSlope'] + rough * 68 - relief * 34) / 110, 0, 1)
# Mapped forest holds on steep valley walls; only sheer faces break through it.
cliff = np.clip((steep - 0.56 + rough * 0.055) / 0.45, 0, 1) * (1 - 0.85 * forest * np.clip((1.5 - steep) / 0.5, 0, 1))
rock = np.maximum(np.clip((h - (style['bareStart'] - 210) + steep * 340 * (1 - 0.6 * forest) + rough * 36) / 430, 0, 1), cliff)
wood = forest * np.clip((style['treeline'] - 40 - h)/200, 0, 1) * (1 - 0.75 * rock)
grain = np.clip(1 + 0.11 * fine + 0.07 * rough, 0.65, 1.26)
# Staged parcels (gen-parcels.py) replace the generic crop strips inside their verified
# boundaries. Vines, olives and orchards also replace mapped tree cover, as Forest does.
parcels = []
staged = folder / f'{route}.parcels.json'
if staged.exists():
    record = json.loads(staged.read_text())
    if record.get('version') != 1 or record.get('routeHash') != route_hash(geo['POINTS']):
        raise ValueError('Stale parcels for ' + route)
    parcels = record['parcels']
index = np.zeros((size, size), 'i4')
edge = np.full((size, size), 1e3)
parcel_tints = np.ones((size, size, 3))
in_field = np.zeros_like(h)
cultivated = np.zeros_like(h)
if parcels:
    sx, sz = x[1] - x[0], z[1] - z[0]
    canvas = Image.new('I', (size, size), 0)
    draw = ImageDraw.Draw(canvas)
    lon_scale = geo['DEG'] * np.cos(np.radians(profile['lat']))
    for i, (osm, kind, heading, spacing, *rings) in enumerate(parcels):
        for k, ring in enumerate(rings):
            coords = np.cumsum(np.reshape(ring, (-1, 2)), axis=0) / 1e6
            px = ((coords[:, 1] - profile['lon']) * lon_scale - x[0]) / sx
            pz = ((profile['lat'] - coords[:, 0]) * geo['DEG'] - z[0]) / sz
            draw.polygon(list(zip(px, pz)), fill=0 if k else i + 1)
    index = np.asarray(canvas, 'i4')
    # Headlands at relief scale: half a pixel inside wherever a neighbour differs.
    boundary = np.zeros_like(index, bool)
    for a in (0, 1):
        for k in (-1, 1):
            boundary |= np.roll(index, k, axis=a) != index
    edge[boundary] = min(sx, sz) / 2
    rows, cols = np.nonzero(index)
    order = np.argsort(index[rows, cols], kind='stable')
    rows, cols = rows[order], cols[order]
    starts = np.searchsorted(index[rows, cols], np.arange(1, len(parcels) + 2))
    for i, (osm, kind, heading, *_) in enumerate(parcels):
        r, c = rows[starts[i]:starts[i + 1]], cols[starts[i]:starts[i + 1]]
        if not len(r):
            continue
        parcel_tints[r, c] = parcel_tint(kind, osm, heading, x[c], z[r], edge[r, c])
        (in_field if kind == 'field' else cultivated)[r, c] = 1
hay = [183 / 162, 163 / 166, 108 / 111]
# Open water, flat and unshaded: the far skyline's and the near terrain's 0x3d6680.
sea = [61, 102, 128]
generic = field_tint(x[None, :], z[:, None]) if crop_channel >= 0 else None


def colour(with_parcels):
    # The base image stays as before. The parcel image is a separate file, so switching the
    # parcels off at runtime restores the original relief as well as the near terrain.
    crops = np.where(index > 0, in_field, crop) if with_parcels else crop
    tints = generic if generic is not None else np.ones((size, size, 3))
    if with_parcels:
        tints = np.where(in_field[..., None] > 0, parcel_tints, tints)
    woods = wood * (1 - cultivated) if with_parcels else wood
    channels = []
    for k, (grass, tree, stone, ice) in enumerate(zip(style['grass'], style['trees'], style['stone'], style['ice'])):
        c = grass * (1 + rough * 0.048) * (1-rock) + stone * stone_detail * rock
        if crop_channel >= 0 or with_parcels:
            # Hay-tinted meadow (TerrainMesh HAY over the lowland meadow), then the parcel crop.
            c = c * (1 + (hay[k] - 1) * 0.62 * crops) * (1 + (tints[..., k] - 1) * crops)
        if with_parcels:
            c = c * (1 + (parcel_tints[..., k] - 1) * cultivated)
        c = c * (1-woods) + tree * grain * woods
        c = c * (1-snow) * shade + ice * snow * np.clip(shade, 0.74, 1)
        c = c * (1-water) + sea[k] * water
        channels.append(np.clip(c, 0, 255).astype('u1'))
    return Image.fromarray(np.stack(channels, axis=2))


colour(False).save(folder / f'{route}.jpg', quality=92)
if parcels:
    colour(True).save(folder / f'{route}.parcels.jpg', quality=92)
