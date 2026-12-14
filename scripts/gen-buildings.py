#!/usr/bin/env python3
"""
Bake the real buildings along each preset route from OpenStreetMap into
src/route/presets/buildings/<id>.json, so preset rides show the villages and farms they pass
without touching the network.

Every building way within RADIUS_M of the road is kept with its footprint (lightly
simplified), its `building` tag, levels, height and roof shape where mapped. Footprints are
stored as integer micro-degrees, the first node absolute and the rest as deltas:

  {"source": "...", "buildings": [[tag, levels, height_dm, roof, lat0, lon0, dlat1, dlon1, ...], ...]}

levels / height_dm are 0 where unmapped; roof is '' or the `roof:shape` tag.

Usage:  python3 scripts/gen-buildings.py [preset_id ...]
"""
import glob
import hashlib
import json
import math
import os
import sys
import time
import urllib.parse
import urllib.request

HERE = os.path.dirname(__file__)
PRESETS_DIR = os.path.join(HERE, '..', 'src', 'route', 'presets')
OUT_DIR = os.path.join(PRESETS_DIR, 'buildings')
CACHE_DIR = os.path.join(HERE, '.cache')
UA = 'spinroad-preset-generator/0.1'
OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter',
            'https://overpass.private.coffee/api/interpreter']
SOURCE = 'Buildings (c) OpenStreetMap contributors (ODbL)'
RADIUS_M = 220  # the trees reach 90 m from the road, the view a few hundred
POLY_STEP = 3  # every 3rd route point (30 m) is close enough for the `around` filter
SKIP = {'construction', 'ruins', 'no', 'roof', 'collapsed', 'demolished', 'proposed', 'destroyed', 'bunker'}
MIN_AREA_M2 = 6
SIMPLIFY_M = 0.3
R = 6371008.8


def fetch(points):
    poly = ','.join('%.6f,%.6f' % (p['lat'], p['lon']) for p in points[::POLY_STEP] + [points[-1]])
    query = '[out:json][timeout:180];way["building"](around:%d,%s);out tags geom;' % (RADIUS_M, poly)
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
            with urllib.request.urlopen(req, timeout=240) as r:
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


def number(s):
    try:
        return float(str(s).replace(',', '.').split()[0].rstrip('m'))
    except (ValueError, IndexError):
        return 0.0


def simplify(ring, cos_lat):
    """Drops nodes that sit within SIMPLIFY_M of the line through their neighbours."""
    xy = [(math.radians(p['lon']) * R * cos_lat, math.radians(p['lat']) * R) for p in ring]
    keep = list(range(len(ring)))
    changed = True
    while changed and len(keep) > 3:
        changed = False
        for k in range(len(keep)):
            a, b, c = xy[keep[k - 1]], xy[keep[k]], xy[keep[(k + 1) % len(keep)]]
            ex, ey = c[0] - a[0], c[1] - a[1]
            length = math.hypot(ex, ey)
            dist = abs((b[0] - a[0]) * ey - (b[1] - a[1]) * ex) / length if length else 0
            if dist < SIMPLIFY_M:
                del keep[k]
                changed = True
                break
    return [ring[k] for k in keep], [xy[k] for k in keep]


def area(xy):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(xy, xy[1:] + xy[:1]))) / 2


def bake(points, elements):
    cos_lat = math.cos(math.radians(points[len(points) // 2]['lat']))
    out = []
    for el in elements:
        tags = el.get('tags', {})
        tag = tags.get('building', 'yes')
        geom = el.get('geometry') or []
        if tag in SKIP or tags.get('location') == 'underground' or len(geom) < 4:
            continue
        if number(tags.get('layer', 0)) < 0:
            continue
        ring = geom[:-1] if geom[0] == geom[-1] else geom
        ring, xy = simplify(ring, cos_lat)
        if len(ring) < 3 or area(xy) < MIN_AREA_M2:
            continue
        coords = [(round(p['lat'] * 1e6), round(p['lon'] * 1e6)) for p in ring]
        flat = [coords[0][0], coords[0][1]]
        for (la, lo), (pla, plo) in zip(coords[1:], coords):
            flat += [la - pla, lo - plo]
        levels = round(number(tags.get('building:levels', 0)))
        height = round(number(tags.get('height', 0)) * 10)
        out.append([tag, levels, height, tags.get('roof:shape', '')] + flat)
    out.sort(key=lambda b: (b[4], b[5]))  # stable files: diffs stay readable
    return out


def main(ids):
    os.makedirs(OUT_DIR, exist_ok=True)
    for path in sorted(glob.glob(os.path.join(PRESETS_DIR, '*.json'))):
        with open(path) as f:
            preset = json.load(f)
        if ids and preset['id'] not in ids:
            continue
        print(preset['id'])
        buildings = bake(preset['points'], fetch(preset['points']))
        with open(os.path.join(OUT_DIR, preset['id'] + '.json'), 'w') as f:
            json.dump({'source': SOURCE, 'buildings': buildings}, f, separators=(',', ':'))
            f.write('\n')
        print('    %d buildings' % len(buildings))
        time.sleep(2)  # be polite between queries


if __name__ == '__main__':
    main(sys.argv[1:])
