#!/usr/bin/env python3
"""
Bake the real road surface into each preset route, src/route/presets/<id>.json, as
"surfaces": [[from, to, type], ...] (point indices; only the stretches that aren't asphalt).

Each 10 m stretch of the route is matched to the OpenStreetMap road it runs along (the
nearest way segment pointing the same way) and takes that way's `surface` tag:
sett / cobblestone / unhewn_cobblestone / paving_stones → cobbles, concrete* → concrete,
anything else (including untagged roads) → asphalt. Stretches shorter than MIN_RUN_M are
merged into their neighbours (junctions, where a crossing road can match). The rest of the
preset file is left as it is, so run this again after gen-elevation.py.

Usage:  python3 scripts/gen-surface.py [preset_id ...]
"""
import glob
import hashlib
import importlib
import json
import math
import os
import sys
import time
import urllib.parse
import urllib.request

HERE = os.path.dirname(__file__)
PRESETS_DIR = os.path.join(HERE, '..', 'src', 'route', 'presets')
CACHE_DIR = os.path.join(HERE, '.cache')
UA = 'spinroad-preset-generator/0.1'
OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter',
            'https://overpass.private.coffee/api/interpreter']
HIGHWAYS = '^(trunk|primary|secondary|tertiary|unclassified|residential|living_street|pedestrian|service|track)(_link)?$'
MIN_RUN_M = 30.0
R = 6371008.8
CELL_M = 50.0

COBBLES = {'sett', 'cobblestone', 'unhewn_cobblestone', 'paving_stones'}


def surface_type(tag):
    if tag in COBBLES:
        return 'cobbles'
    if tag and tag.startswith('concrete'):
        return 'concrete'
    return 'asphalt'


def fetch_ways(points):
    lats = [p['lat'] for p in points]
    lons = [p['lon'] for p in points]
    box = '(%f,%f,%f,%f)' % (min(lats) - 0.002, min(lons) - 0.003, max(lats) + 0.002, max(lons) + 0.003)
    query = '[out:json][timeout:120];way["highway"~"%s"]%s;out tags geom;' % (HIGHWAYS, box)
    os.makedirs(CACHE_DIR, exist_ok=True)
    cache = os.path.join(CACHE_DIR, 'overpass-%s.json' % hashlib.sha1(query.encode()).hexdigest()[:12])
    if os.path.exists(cache):
        with open(cache) as f:
            return json.load(f)['elements']
    body = urllib.parse.urlencode({'data': query}).encode()
    last = None
    for endpoint in OVERPASS * 2:
        try:
            req = urllib.request.Request(endpoint, data=body, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=180) as r:
                raw = r.read()
            elements = json.loads(raw)['elements']  # mirrors answer errors as HTML
            with open(cache, 'wb') as f:
                f.write(raw)
            return elements
        except Exception as e:  # noqa: BLE001 - try the next mirror
            last = e
            print('    %s failed: %s' % (endpoint, e), file=sys.stderr)
            time.sleep(5)
    raise RuntimeError('all Overpass endpoints failed: %s' % last)


def match_surfaces(points, ways):
    """Surface type of each stretch [i, i+1] (None where no road is near)."""
    cos_lat = math.cos(math.radians(points[len(points) // 2]['lat']))

    def xy(lat, lon):
        return math.radians(lon) * R * cos_lat, math.radians(lat) * R

    grid = {}
    for way in ways:
        kind = surface_type(way.get('tags', {}).get('surface'))
        g = [xy(p['lat'], p['lon']) for p in way.get('geometry', [])]
        for a, b in zip(g, g[1:]):
            n = max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) // CELL_M) + 1)
            cells = {(int((a[0] + (b[0] - a[0]) * k / n) // CELL_M), int((a[1] + (b[1] - a[1]) * k / n) // CELL_M))
                     for k in range(n + 1)}
            for cell in cells:
                grid.setdefault(cell, []).append((a, b, kind))

    out = []
    for p, q in zip(points, points[1:]):
        a, b = xy(p['lat'], p['lon']), xy(q['lat'], q['lon'])
        m = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        dx, dy = b[0] - a[0], b[1] - a[1]
        length = math.hypot(dx, dy) or 1
        best, best_score = None, 25.0  # metres; a way 90° off scores +40
        cx, cy = int(m[0] // CELL_M), int(m[1] // CELL_M)
        for ix in (cx - 1, cx, cx + 1):
            for iy in (cy - 1, cy, cy + 1):
                for s, e, kind in grid.get((ix, iy), ()):
                    ex, ey = e[0] - s[0], e[1] - s[1]
                    el = math.hypot(ex, ey) or 1
                    t = max(0.0, min(1.0, ((m[0] - s[0]) * ex + (m[1] - s[1]) * ey) / el / el))
                    dist = math.hypot(s[0] + t * ex - m[0], s[1] + t * ey - m[1])
                    align = abs((dx * ex + dy * ey) / length / el)
                    score = dist + (1 - align) * 40
                    if score < best_score:
                        best, best_score = kind, score
        out.append(best)
    return out


def runs(kinds, points):
    """[[from, to, type], ...] point-index runs of the same type; short runs are merged away."""
    filled = list(kinds)
    for i, k in enumerate(filled):  # unmatched stretches continue the road before them
        if k is None:
            filled[i] = filled[i - 1] if i else next((x for x in kinds if x), 'asphalt')
    rs = []
    for i, k in enumerate(filled):
        if rs and rs[-1][2] == k:
            rs[-1][1] = i + 1
        else:
            rs.append([i, i + 1, k])

    def length(r):
        return sum(haversine(points[j], points[j + 1]) for j in range(r[0], r[1]))

    while len(rs) > 1:
        short = min(range(len(rs)), key=lambda j: length(rs[j]))
        if length(rs[short]) >= MIN_RUN_M:
            break
        # Merge into the longer neighbour.
        left = rs[short - 1] if short else None
        right = rs[short + 1] if short + 1 < len(rs) else None
        into = left if right is None or (left is not None and length(left) >= length(right)) else right
        into[0], into[1] = min(into[0], rs[short][0]), max(into[1], rs[short][1])
        del rs[short]
        merged = []
        for r in rs:  # neighbours of the same type join up
            if merged and merged[-1][2] == r[2]:
                merged[-1][1] = r[1]
            else:
                merged.append(r)
        rs = merged
    return [r for r in rs if r[2] != 'asphalt']


def haversine(a, b):
    p1, p2 = math.radians(a['lat']), math.radians(b['lat'])
    dp, dl = p2 - p1, math.radians(b['lon'] - a['lon'])
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


def main(ids):
    elevation_generator = importlib.import_module('gen-elevation')
    files = sorted(glob.glob(os.path.join(PRESETS_DIR, '*.json')))
    for path in files:
        with open(path) as f:
            preset = json.load(f)
        if ids and preset['id'] not in ids:
            continue
        pts = preset['points']
        course = elevation_generator.CURATED_ROUTES.get(preset['id'])
        if course:
            overrides = course.get('surface_overrides', {})
            ways = elevation_generator.fetch_curated_ways(course['way_ids'])
            for way in ways:
                if str(way['id']) in overrides:
                    way['tags']['surface'] = overrides[str(way['id'])]
        else:
            ways = fetch_ways(pts)
        surfaces = runs(match_surfaces(pts, ways), pts)
        preset.pop('surfaces', None)
        if surfaces:
            preset['surfaces'] = surfaces
        print('%s:' % preset['id'], ', '.join('%.2f-%.2f km %s' % (
            sum(haversine(pts[j], pts[j + 1]) for j in range(a)) / 1000,
            sum(haversine(pts[j], pts[j + 1]) for j in range(b)) / 1000, k) for a, b, k in surfaces) or 'all asphalt')
        with open(path, 'w') as f:
            json.dump(preset, f, separators=(',', ':'))


if __name__ == '__main__':
    main(sys.argv[1:])
