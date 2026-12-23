"""Stage verified agricultural parcels next to a landscape package (plan step 13).

Only explicit OpenStreetMap tags assign a type. landuse=vineyard is a vineyard. An orchard
is an olive grove only with trees=olive_trees or crop=olive; any other orchard stays a generic
orchard. landuse=farmland is a field. Everything else keeps the generic landscape.

Row direction is a documented approximation, not survey data. Where the DEM slope across a
parcel exceeds ROW_SLOPE, vine and orchard rows follow the fall line. Elsewhere, and for all
fields and olive grids, they follow the parcel's long axis. Spacings are illustrative.

Writes <output-dir>/<route>.parcels.json:
  {version, routeId, routeHash, source, retrieved, osmBase, confidence,
   parcels: [[osm, kind, heading_decidegrees, spacing_cm, ring, ...], ...]}
Rings are integer micro-degrees, the first node absolute and the rest deltas, as in
src/route/presets/buildings. The first ring is the outer boundary, later rings are holes.
Heading is the row direction in the route's local frame (x east, z south), 0–1800.
"""
import datetime
import hashlib
import json
import math
import runpy
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np

from world_inputs import PARCELS, route_hash

geo = runpy.run_path(str(Path(__file__).with_name('gen-landscape.py')))
ARGS, POINTS, ORIGIN, DEG = geo['ARGS'], geo['POINTS'], geo['ORIGIN'], geo['DEG']
if ARGS.route not in PARCELS:
    raise SystemExit(f'{ARGS.route} has no staged parcels')
SETTINGS = PARCELS[ARGS.route]
CACHE = Path(__file__).resolve().parent / '.cache'
UA = 'spinroad-preset-generator/0.1'
OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter',
            'https://overpass.kumi.systems/api/interpreter']
RADIUS_M = 1500  # beyond the 1.15 km terrain tiles; the relief fades to generic tint
ROW_SLOPE = 0.08
SIMPLIFY_M = 0.5
MIN_AREA_M2 = 150
SAMPLE_M = 12
SPACING_CM = {'orchard': 500, 'olive': 650, 'field': 75}
LON_SCALE = DEG * math.cos(math.radians(ORIGIN['lat']))


def classify(tags):
    landuse = tags.get('landuse')
    if landuse == 'vineyard':
        return 'vineyard'
    if landuse == 'orchard':
        olive = tags.get('trees') == 'olive_trees' or str(tags.get('crop', '')).startswith('olive')
        return 'olive' if olive else 'orchard'
    if landuse == 'farmland':
        return 'field'
    return None


def overpass(query):
    CACHE.mkdir(exist_ok=True)
    cache = CACHE / ('overpass-%s.json' % hashlib.sha1(query.encode()).hexdigest()[:12])
    if cache.exists():
        return json.loads(cache.read_text())
    body = urllib.parse.urlencode({'data': query}).encode()
    last = None
    for attempt in range(12):
        endpoint = OVERPASS[attempt % len(OVERPASS)]
        try:
            req = urllib.request.Request(endpoint, data=body, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=300) as r:
                raw = r.read()
            reply = json.loads(raw)  # mirrors answer errors as HTML
            if 'remark' in reply and 'error' in reply['remark'].lower():
                raise RuntimeError(reply['remark'])
            cache.write_bytes(raw)
            return reply
        except Exception as e:  # noqa: BLE001 - try the next mirror
            last = e
            print(f'    {endpoint} failed: {e}', file=sys.stderr)
            time.sleep(min(60, 5 * 2 ** (attempt // len(OVERPASS))))
    raise RuntimeError(f'all Overpass endpoints failed: {last}')


def local(lat, lon):
    return (lon - ORIGIN['lon']) * LON_SCALE, (ORIGIN['lat'] - lat) * DEG


def rings_of(element):
    """Groups of closed rings [(lat, lon), ...], each an outer ring followed by its holes.
    Multipolygon members are joined end to end."""
    if element['type'] == 'way':
        g = [(p['lat'], p['lon']) for p in element.get('geometry', [])]
        return [[g]] if len(g) > 3 and g[0] == g[-1] else []
    found = {'outer': [], 'inner': []}
    for role in found:
        parts = [[(p['lat'], p['lon']) for p in m.get('geometry', [])] for m in element.get('members', [])
                 if m['type'] == 'way' and (m.get('role') or 'outer') == role]
        parts = [p for p in parts if len(p) > 1]
        while parts:
            ring = parts.pop(0)
            while ring[0] != ring[-1]:
                for i, p in enumerate(parts):
                    if p[0] == ring[-1]:
                        ring += p[1:]
                    elif p[-1] == ring[-1]:
                        ring += p[-2::-1]
                    else:
                        continue
                    parts.pop(i)
                    break
                else:
                    break
            if ring[0] == ring[-1] and len(ring) > 3:
                found[role].append(ring)
    return [[outer] + [hole for hole in found['inner'] if inside(hole[0], outer)] for outer in found['outer']]


def inside(point, ring):
    x, y = point
    hit = False
    for (ax, ay), (bx, by) in zip(ring, ring[1:]):
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            hit = not hit
    return hit


def simplify(ring):
    """Drop nodes within SIMPLIFY_M of the line through their neighbours. Open ring in, open ring out."""
    xy = [local(*p) for p in ring]
    keep = list(range(len(ring)))
    changed = True
    while changed and len(keep) > 3:
        changed = False
        for k in range(len(keep)):
            a, b, c = xy[keep[k - 1]], xy[keep[k]], xy[keep[(k + 1) % len(keep)]]
            ex, ey = c[0] - a[0], c[1] - a[1]
            length = math.hypot(ex, ey)
            if not length or abs((b[0] - a[0]) * ey - (b[1] - a[1]) * ex) / length < SIMPLIFY_M:
                del keep[k]
                changed = True
                break
    return [ring[k] for k in keep], [xy[k] for k in keep]


def area(xy):
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(xy, xy[1:] + xy[:1])) / 2


def long_axis(xy):
    """Unit vector along the long side of the smallest box with one side on a polygon edge."""
    best = None
    for a, b in zip(xy, xy[1:] + xy[:1]):
        length = math.hypot(b[0] - a[0], b[1] - a[1])
        if length < 1e-6:
            continue
        u = ((b[0] - a[0]) / length, (b[1] - a[1]) / length)
        along = [p[0] * u[0] + p[1] * u[1] for p in xy]
        across = [-p[0] * u[1] + p[1] * u[0] for p in xy]
        w, h = max(along) - min(along), max(across) - min(across)
        if best is None or w * h < best[0]:
            best = (w * h, u if w >= h else (-u[1], u[0]))
    return best[1]


def mask(xy, xs, zs):
    """Even-odd containment of the grid points (xs × zs) in polygon xy."""
    px, pz = np.meshgrid(xs, zs)
    hit = np.zeros(px.shape, bool)
    for (ax, az), (bx, bz) in zip(xy, xy[1:] + xy[:1]):
        if az == bz:
            continue
        crosses = (az > pz) != (bz > pz)
        hit ^= crosses & (px < (bx - ax) * (pz - az) / (bz - az) + ax)
    return hit


def encode(ring):
    coords = [(round(lat * 1e6), round(lon * 1e6)) for lat, lon in ring]
    flat = [coords[0][0], coords[0][1]]
    for (la, lo), (pla, plo) in zip(coords[1:], coords):
        flat += [la - pla, lo - plo]
    return flat


def main():
    poly = ','.join('%.6f,%.6f' % (p['lat'], p['lon']) for p in POINTS[::3] + [POINTS[-1]])
    landuse = '"landuse"~"^(vineyard|orchard|farmland)$"'
    query = (f'[out:json][timeout:240];(way[{landuse}](around:{RADIUS_M},{poly});'
             f'relation[{landuse}]["type"="multipolygon"](around:{RADIUS_M},{poly}););out tags geom;')
    reply = overpass(query)
    parcels = []
    for element in reply['elements']:
        kind = classify(element.get('tags', {}))
        if not kind or kind not in SETTINGS['kinds']:
            continue
        for rings in rings_of(element):
            outer, xy = simplify(rings[0][:-1])
            if len(outer) < 3 or abs(area(xy)) < MIN_AREA_M2:
                continue
            holes = [simplify(r[:-1])[0] for r in rings[1:]]
            parcels.append((element['type'][0] + str(element['id']), kind, outer, xy, [h for h in holes if len(h) >= 3]))
    if not parcels:
        raise SystemExit(f'No mapped parcels near {ARGS.route}')
    # One DEM grid over every parcel, sampled like the landscape package.
    allx = [p[0] for parcel in parcels for p in parcel[3]]
    allz = [p[1] for parcel in parcels for p in parcel[3]]
    xs = np.arange(math.floor(min(allx) / SAMPLE_M) * SAMPLE_M, max(allx) + SAMPLE_M, SAMPLE_M)
    zs = np.arange(math.floor(min(allz) / SAMPLE_M) * SAMPLE_M, max(allz) + SAMPLE_M, SAMPLE_M)
    dem = geo['elevation'](ORIGIN['lat'] - zs / DEG, ORIGIN['lon'] + xs / LON_SCALE).astype('f8')
    out, totals, slopes = [], {}, {'fall': 0, 'axis': 0}
    for osm, kind, outer, xy, holes in sorted(parcels, key=lambda p: p[0]):
        i0, i1 = np.searchsorted(xs, [min(p[0] for p in xy), max(p[0] for p in xy)])
        j0, j1 = np.searchsorted(zs, [min(p[1] for p in xy), max(p[1] for p in xy)])
        inner = mask(xy, xs[i0:i1 + 1], zs[j0:j1 + 1])
        heading, fall = long_axis(xy), False
        if kind in ('vineyard', 'orchard') and inner.sum() >= 4:
            gz, gx = np.meshgrid(zs[j0:j1 + 1], xs[i0:i1 + 1], indexing='ij')
            a = np.column_stack([gx[inner], gz[inner], np.ones(inner.sum())])
            (dx, dz, _), *_ = np.linalg.lstsq(a, dem[j0:j1 + 1, i0:i1 + 1][inner], rcond=None)
            if math.hypot(dx, dz) > ROW_SLOPE:
                length = math.hypot(dx, dz)
                heading, fall = (dx / length, dz / length), True
        if kind in ('vineyard', 'orchard'):
            slopes['fall' if fall else 'axis'] += 1
        angle = round(math.degrees(math.atan2(heading[1], heading[0])) % 180 * 10) % 1800
        spacing = round(SETTINGS['vineyard'] * 100) if kind == 'vineyard' else SPACING_CM[kind]
        out.append([osm, kind, angle, spacing, encode(outer)] + [encode(h) for h in holes])
        totals[kind] = totals.get(kind, 0) + abs(area(xy))
    record = dict(version=1, routeId=ARGS.route, routeHash=route_hash(POINTS), generatorVersion=1,
                  source='Parcels © OpenStreetMap contributors (ODbL)', osmBase=reply['osm3s']['timestamp_osm_base'],
                  retrieved=datetime.date.today().isoformat(),
                  confidence=dict(type='verified', boundaries='verified', rows='illustrative'),
                  parcels=out)
    path = ARGS.output_dir / f'{ARGS.route}.parcels.json'
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(record, separators=(',', ':')) + '\n')
    print(json.dumps(dict(route=ARGS.route, parcels=len(out), hectares={k: round(v / 1e4, 1) for k, v in sorted(totals.items())},
                          rows=slopes, size=path.stat().st_size)))


if __name__ == '__main__':
    main()
