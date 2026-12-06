#!/usr/bin/env python3
"""
Bake the far-terrain skyline for each preset route into src/route/presets/skyline/<id>.json,
so preset rides show the real mountains on the horizon without touching the network.

Mirrors skylineBounds() and sampleGrid() in src/world/skyline.ts: the route's bounding box
plus 35 km on every side, a node every ~400 m, bilinear-sampled from the AWS Open Data
terrain tiles (Terrarium PNG) at zoom 9. Heights are stored as base64 little-endian int16.

Usage:  python3 scripts/gen-skyline.py [preset_id ...]     (needs Pillow)
"""
import base64
import glob
import json
import math
import os
import struct
import sys
import urllib.request
from io import BytesIO

HERE = os.path.dirname(__file__)
PRESETS_DIR = os.path.join(HERE, '..', 'src', 'route', 'presets')
OUT_DIR = os.path.join(PRESETS_DIR, 'skyline')
CACHE_DIR = os.path.join(HERE, '.cache')
UA = 'spinroad-preset-generator/0.1'
MARGIN_M = 35000.0
CELL_M = 400.0
ZOOM = 9
R = 6371008.8


def deg(m):
    return m / R * 180 / math.pi


def bounds(points):
    lats = [p['lat'] for p in points]
    lons = [p['lon'] for p in points]
    mid_lat = (min(lats) + max(lats)) / 2
    cos_lat = math.cos(math.radians(mid_lat))
    south, north = min(lats) - deg(MARGIN_M), max(lats) + deg(MARGIN_M)
    west, east = min(lons) - deg(MARGIN_M) / cos_lat, max(lons) + deg(MARGIN_M) / cos_lat
    rows = math.ceil(math.radians(north - south) * R / CELL_M) + 1
    cols = math.ceil(math.radians(east - west) * R * cos_lat / CELL_M) + 1
    return south, west, north, east, cols, rows


def to_pixel(lat, lon):
    n = 256 * 2 ** ZOOM
    phi = math.radians(lat)
    return (lon + 180) / 360 * n, (1 - math.log(math.tan(phi) + 1 / math.cos(phi)) / math.pi) / 2 * n


def main(ids):
    from PIL import Image
    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(CACHE_DIR, exist_ok=True)
    tiles = {}

    def tile(tx, ty):
        if (tx, ty) not in tiles:
            path = os.path.join(CACHE_DIR, 'terrarium-%d-%d-%d.png' % (ZOOM, tx, ty))
            if not os.path.exists(path):
                url = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/%d/%d/%d.png' % (ZOOM, tx, ty)
                req = urllib.request.Request(url, headers={'User-Agent': UA})
                with urllib.request.urlopen(req, timeout=60) as r, open(path, 'wb') as f:
                    f.write(r.read())
            tiles[(tx, ty)] = Image.open(BytesIO(open(path, 'rb').read())).convert('RGB').load()
        return tiles[(tx, ty)]

    def height(px, py):
        tx, ty = int(px // 256), int(py // 256)
        r, g, b = tile(tx, ty)[int(px - tx * 256), int(py - ty * 256)]
        return r * 256 + g + b / 256 - 32768

    for path in sorted(glob.glob(os.path.join(PRESETS_DIR, '*.json'))):
        preset = json.load(open(path))
        if ids and preset['id'] not in ids:
            continue
        south, west, north, east, cols, rows = bounds(preset['points'])
        heights = []
        for r in range(rows):
            lat = south + (north - south) * r / (rows - 1)
            for c in range(cols):
                lon = west + (east - west) * c / (cols - 1)
                px, py = to_pixel(lat, lon)
                x0, y0 = math.floor(px - 0.5), math.floor(py - 0.5)
                fx, fy = px - 0.5 - x0, py - 0.5 - y0
                h = (height(x0, y0) * (1 - fx) * (1 - fy) + height(x0 + 1, y0) * fx * (1 - fy)
                     + height(x0, y0 + 1) * (1 - fx) * fy + height(x0 + 1, y0 + 1) * fx * fy)
                heights.append(max(-500, min(9000, round(h))))
        out = {'south': south, 'west': west, 'north': north, 'east': east, 'cols': cols, 'rows': rows,
               'heights': base64.b64encode(struct.pack('<%dh' % len(heights), *heights)).decode()}
        with open(os.path.join(OUT_DIR, preset['id'] + '.json'), 'w') as f:
            json.dump(out, f, separators=(',', ':'))
        print('%s: %d x %d nodes, %.0f to %.0f m' % (preset['id'], cols, rows, min(heights), max(heights)))


if __name__ == '__main__':
    main(sys.argv[1:])
