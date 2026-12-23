"""Shared, side-effect-free inputs for offline world generation."""
import argparse
import hashlib
import json
import math
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent
PRESETS = ROOT.parent / 'src/route/presets'
CONFIG = json.loads((ROOT.parent / 'src/world/environment/profiles.json').read_text())

def arguments():
    p = argparse.ArgumentParser()
    p.add_argument('--route', choices=CONFIG['routes'], default='stelvio')
    p.add_argument('--output-dir', type=Path, default=PRESETS / 'landscape')
    p.add_argument('--dry-run', action='store_true')
    return p.parse_args()

def route_hash(points):
    # Match buildRoute's default five-point elevation smoothing and lap wrap.
    a, b = points[0], points[-1]
    lat = math.radians(b['lat'] - a['lat'])
    lon = math.radians(b['lon'] - a['lon'])
    h = math.sin(lat/2)**2 + math.cos(math.radians(a['lat'])) * math.cos(math.radians(b['lat'])) * math.sin(lon/2)**2
    lap = len(points) > 3 and 2 * 6371008.8 * math.asin(math.sqrt(h)) < 10
    ring = points[:-1] if lap else points
    def height(i):
        values = [ring[j % len(ring)]['elevationM'] for j in range(i - 2, i + 3)] if lap else [p['elevationM'] for p in ring[max(0, i-2):i+3]]
        return sum(values) / len(values)
    elevations = [height(i) for i in range(len(ring))]
    if lap:
        elevations.append(elevations[0])
    canonical = '\n'.join(','.join(str(math.floor(n * 1e6 + .5)) for n in (p['lat'], p['lon'], e)) for p, e in zip(points, elevations))
    return hashlib.sha256(canonical.encode()).hexdigest()


def tile_name(lat, lon):
    y, x = 3 * math.floor(lat / 3), 3 * math.floor(lon / 3)
    return f'{"N" if y >= 0 else "S"}{abs(y):02}{"E" if x >= 0 else "W"}{abs(x):03}'


def hash2(a, b, seed):
    # src/world/noise.ts hash2, in unsigned 32-bit arithmetic.
    mask = np.uint64(0xffffffff)
    imul = lambda v, k: (v * np.uint64(k)) & mask
    u32 = lambda v: np.asarray(v, dtype=np.int64).astype(np.uint64) & mask
    h = imul(u32(a), 374761393) ^ imul(u32(b), 668265263) ^ imul(np.uint64(seed), 2246822519)
    h = imul(h ^ (h >> np.uint64(13)), 1274126177)
    return ((h ^ (h >> np.uint64(16))) & mask).astype('f8') / 4294967296

def field_tint(x, z):
    # src/world/fields.ts fieldTint: parcels, crops and headlands.
    angle, row_m = 0.47, 150
    crops = np.array([[0.8, 1.06, 0.72], [0.9, 1.06, 0.82], [1.17, 1.04, 0.78], [1.08, 1, 0.84], [0.84, 0.7, 0.56]])
    margin = np.array([0.74, 0.84, 0.66])
    u = x * math.cos(angle) + z * math.sin(angle)
    w = z * math.cos(angle) - x * math.sin(angle)
    row = np.floor(w / row_m)
    length = 110 + 150 * hash2(row, 0, 5)
    along = u + 400 * hash2(row, 1, 5)
    col = np.floor(along / length)
    edge = np.minimum.reduce([w - row * row_m, (row + 1) * row_m - w, along - col * length, (col + 1) * length - along])
    kind = np.searchsorted([0.3, 0.5, 0.75, 0.85], hash2(row, col, 9), side='right')
    m = np.clip((4 - edge) / 2.5, 0, 1)[..., None]
    return crops[kind] * (1 - m) + margin * m


# Step 13: routes with staged parcels (scripts/gen-parcels.py) and the parcel kinds each
# uses. Vine row spacing in metres is illustrative: single stakes on the Mosel slopes,
# trained rows in Chianti.
PARCELS = {
    'mosel': dict(kinds=('vineyard', 'orchard', 'field'), vineyard=1.6),
    'chianti': dict(kinds=('vineyard', 'olive', 'orchard', 'field'), vineyard=2.4),
    'flanders': dict(kinds=('orchard', 'field'), vineyard=2.0),
}
PARCEL_KINDS = ('vineyard', 'olive', 'orchard', 'field')
# Row-averaged colour factors over the meadow. Rows and crowns add detail near the rider only.
PARCEL_TINTS = np.array([[0.56, 0.66, 0.46], [1.02, 1.0, 0.8], [0.8, 0.92, 0.7]])


def parcel_seed(osm):
    """A stable 31-bit number per OSM element ('w123', 'r45'); src/world/fields.ts parcelSeed."""
    return int(osm[1:]) + (1 << 30 if osm[0] == 'r' else 0)


def parcel_tint(kind, osm, heading, x, z, edge):
    # src/world/fields.ts parcelTint. A mapped field keeps its verified boundary and is split
    # into illustrative strips along its own heading (decidegrees), each with one crop and a
    # headland. Other kinds take a row-averaged tint, fading to meadow over the last two metres.
    edge = np.asarray(edge, 'f8')
    if kind == 'field':
        seed, row_m = parcel_seed(osm), 110
        crops = np.array([[0.8, 1.06, 0.72], [0.9, 1.06, 0.82], [1.17, 1.04, 0.78], [1.08, 1, 0.84], [0.84, 0.7, 0.56]])
        a = heading * (math.pi / 1800)
        u = x * math.cos(a) + z * math.sin(a)
        w = z * math.cos(a) - x * math.sin(a)
        row = np.floor(w / row_m)
        length = 90 + 120 * hash2(row, seed, 6)
        along = u + 300 * hash2(row, seed, 7)
        col = np.floor(along / length)
        inner = np.minimum.reduce([w - row * row_m, (row + 1) * row_m - w, along - col * length, (col + 1) * length - along])
        crop = crops[np.searchsorted([0.3, 0.5, 0.75, 0.85], hash2(row * 7919 + col, seed, 9), side='right')]
        m = np.clip((4 - np.minimum(edge, inner)) / 2.5, 0, 1)[..., None]
        return crop * (1 - m) + np.array([0.74, 0.84, 0.66]) * m
    m = np.clip((2 - edge) / 2, 0, 1)[..., None]
    return PARCEL_TINTS[PARCEL_KINDS.index(kind)] * (1 - m) + m
