#!/usr/bin/env python3
"""
Generate the bundled preset routes in src/route/presets/<id>.json (run once, offline;
the output is committed so preset rides never touch the network at runtime).

1. Road geometry from OpenStreetMap: a climb's road `ref` or selected `highway` types
   inside a bounding box via Overpass, or selected way IDs via the OSM data API.
   The shortest path through the ordered `via` points drops side branches and can
   also close a loop when start and finish are the same.
2. Resampled to an even 10 m spacing.
3. Elevation per point, from one of the sources below, then cleaned (clean_profile):
   --source opentopography  SRTM GL1 (30 m) GeoTIFF from OpenTopography, sampled with
                            rasterio. Needs `pip install rasterio` and a free API key in
                            OPENTOPOGRAPHY_API_KEY. This is the plan's reference source.
   --source terrain-tiles   AWS Open Data terrain tiles (Terrarium PNG, ~30 m SRTM/EU-DEM),
                            bilinear-sampled. No key; needs Pillow. Used for the committed
                            presets.
   --source open-meteo      Copernicus GLO-90 (90 m) via api.open-meteo.com. No key, but too
                            coarse for hairpin roads (gradient noise of +-100 %).

Usage:  python3 scripts/gen-elevation.py [--source terrain-tiles|open-meteo|opentopography] [preset_id ...]
"""
import argparse
import hashlib
import heapq
import json
import math
import os
import sys
import time
import urllib.parse
import urllib.request

OUT_DIR = os.path.join(os.path.dirname(__file__), '..', 'src', 'route', 'presets')
CACHE_DIR = os.path.join(os.path.dirname(__file__), '.cache')
UA = 'spinroad-preset-generator/0.1'
OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter',
            'https://overpass.private.coffee/api/interpreter']
SPACING_M = 10.0
ROADS = '^(primary|secondary|tertiary|unclassified|residential|living_street)$'  # paved roads, no tracks or paths

PRESETS = {
    'alpe-dhuez': {
        'name': "Alpe d'Huez", 'subtitle': "Le Bourg-d’Oisans → Alpe d'Huez (D211)",
        'ref': '^D ?211$', 'bbox': (45.04, 6.02, 45.10, 6.08),
        'start': (45.0556, 6.0346), 'end': (45.0918, 6.0688),
        'hairpins': 21,  # the numbered "virages"; the game numbers the first 21 it detects
    },
    'mont-ventoux': {
        'name': 'Mont Ventoux', 'subtitle': 'Bédoin → summit (D974)',
        'ref': '^D ?974$', 'bbox': (44.10, 5.15, 44.19, 5.34),
        'start': (44.1243, 5.1806), 'end': (44.1738, 5.2786),
    },
    'stelvio': {
        'name': 'Passo dello Stelvio', 'subtitle': 'Prato allo Stelvio → pass (SS38)',
        'ref': '^SS ?38$', 'bbox': (46.52, 10.44, 46.64, 10.61),
        'start': (46.6190, 10.5900), 'end': (46.5285, 10.4530),
        'hairpins': 48,  # the numbered "tornanti" on the Prato side
    },
    'sa-calobra': {
        'name': 'Sa Calobra', 'subtitle': 'Port de sa Calobra → Coll dels Reis (Ma-2141, Mallorca)',
        'ref': '^Ma-?2141$', 'bbox': (39.80, 2.79, 39.86, 2.83),
        'start': (39.85057, 2.79951), 'end': (39.82658, 2.81741),  # as Strava's "Sa Calobra" segment
    },
    # Routes that change roads (or whose ref has gaps in OSM): all roads of these types,
    # routed through `via` points.
    'tourmalet': {
        'name': 'Col du Tourmalet', 'subtitle': 'Luz-Saint-Sauveur → col via Barèges (D918)',
        'highway': ROADS, 'bbox': (42.86, -0.02, 42.92, 0.16),
        'start': (42.87318, -0.00327), 'via': [(42.8964, 0.0645)], 'end': (42.908388, 0.145297),  # via Barèges
    },
    'zoncolan': {
        'name': 'Monte Zoncolan', 'subtitle': 'Ovaro → summit via Liariis (the Giro side)',
        'highway': ROADS, 'bbox': (46.47, 12.85, 46.51, 12.94),
        'start': (46.4839, 12.86567), 'via': [(46.492087, 12.876009)], 'end': (46.501830, 12.926844),
        'max_grade': 0.22,  # real ramps reach ~22 %; the default 15 % cap would flatten them
    },
    'flanders': {
        'name': 'Flemish Ardennes', 'subtitle': 'Kluisbergen → Melden over the Oude Kwaremont, Paterberg and Koppenberg (Tour of Flanders cobbles)',
        'highway': ROADS, 'bbox': (50.76, 3.51, 50.83, 3.60),
        # Start, via and end points follow Strava's Oude Kwaremont, Paterberg and Koppenberg segments.
        'start': (50.78949, 3.52419),  # foot of the Oude Kwaremont
        'via': [(50.784, 3.52513), (50.77897, 3.5255), (50.77519, 3.52613), (50.76855, 3.53052),  # up to its top
                (50.78266, 3.54406), (50.78205, 3.54888),  # Paterberg foot, top
                (50.81278, 3.57219)],  # Koppenberg foot
        'end': (50.81084, 3.57948),  # Koppenberg top
        'max_grade': 0.22,  # Koppenberg and Paterberg pass 20 %
    },
    'richmond-park': {
        'name': 'Richmond Park', 'subtitle': 'Anticlockwise lap from Sheen Cross, London',
        # The park's own roads; parts are closed to cars (pedestrian / private) but open to bikes.
        'highway': '^(secondary|secondary_link|tertiary|unclassified|residential|pedestrian)$',
        'name_re': "^(Queen'?s Road|Sawyer's Hill|Dark Hill|Broomfield Hill|Robin Hood Gate|Roehampton Gate|Kingston Gate)$",
        'bbox': (51.415, -0.305, 51.458, -0.25),
        'start': (51.45192, -0.26748),  # Sheen Cross, where Strava's anticlockwise lap starts
        'via': [(51.450117, -0.296178), (51.420253, -0.286384), (51.436349, -0.256322), (51.453993, -0.257132)],  # Richmond, Kingston, Robin Hood, Roehampton Gates
        'end': (51.45192, -0.26748),  # a loop: the ride repeats it
    },
    # Flat and rolling roads, so endurance rides and trainings aren't always uphill.
    'oosterschelde': {
        'name': 'Oosterscheldekering', 'subtitle': 'Burgh-Haamstede → Vrouwenpolder over the storm barrier (N57)',
        'ref': '^N ?57$', 'bbox': (51.57, 3.58, 51.72, 3.80),
        'start': (51.6930, 3.7440), 'end': (51.5890, 3.6230),
    },
    'chianti': {
        'name': 'Chiantigiana', 'subtitle': 'Grassina → Greve in Chianti (SR222)',
        'ref': '^SR ?222$', 'bbox': (43.57, 11.22, 43.76, 11.37),
        'start': (43.7330, 11.2990), 'end': (43.5850, 11.3150),
    },
}
with open(os.path.join(os.path.dirname(__file__), 'curated-routes.json')) as f:
    CURATED_ROUTES = json.load(f)
PRESETS.update(CURATED_ROUTES)


def haversine(a, b):
    R = 6371008.8
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    dp, dl = p2 - p1, math.radians(b[1] - a[1])
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


def http(url, data=None, tries=4):
    delay = 2
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, data=data, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001 - network errors of all kinds are retried
            if attempt == tries - 1:
                raise
            rate_limited = getattr(e, 'code', None) == 429
            print('    retry after error: %s' % e, file=sys.stderr)
            time.sleep(65 if rate_limited else delay)  # Open-Meteo limits are per minute
            delay *= 2


def fetch_curated_ways(ids):
    """Fetch the selected ways and their nodes in batches from the OSM data API."""
    def elements(kind, ids):
        size = 150
        out = []
        for i in range(0, len(ids), size):
            batch = ','.join(map(str, ids[i:i + size]))
            url = f'https://api.openstreetmap.org/api/0.6/{kind}.json?{kind}={batch}'
            out.extend(json.loads(http(url))['elements'])
        return out

    cache = os.path.join(CACHE_DIR, 'osm-ways-%s.json' % hashlib.sha1(str(ids).encode()).hexdigest()[:12])
    if os.path.exists(cache):
        with open(cache) as f:
            return json.load(f)
    ways = elements('ways', ids)
    nodes = elements('nodes', sorted({node for way in ways for node in way['nodes']}))
    coordinates = {node['id']: {'lat': node['lat'], 'lon': node['lon']} for node in nodes}
    for way in ways:
        way['geometry'] = [coordinates[node] for node in way['nodes']]
    os.makedirs(CACHE_DIR, exist_ok=True)
    with open(cache, 'w') as f:
        json.dump(ways, f, separators=(',', ':'))
    return ways


def fetch_ways(preset):
    if 'way_ids' in preset:
        return fetch_curated_ways(preset['way_ids'])
    s, w, n, e = preset['bbox']
    tag = '["highway"]["ref"~"%s"]' % preset['ref'] if 'ref' in preset else '["highway"~"%s"]' % preset['highway']
    box = '(%f,%f,%f,%f)' % (s, w, n, e)
    if 'name_re' in preset:
        # Only roads with these names, plus unnamed connectors (e.g. a park's own roads, so the
        # path can't leave the park).
        query = '[out:json][timeout:90];(way%s["name"~"%s"]%s;way%s[!"name"]%s;);out geom;' % (
            tag, preset['name_re'], box, tag, box)
    else:
        query = '[out:json][timeout:90];way%s%s;out geom;' % (tag, box)
    os.makedirs(CACHE_DIR, exist_ok=True)
    cache = os.path.join(CACHE_DIR, 'overpass-%s.json' % hashlib.sha1(query.encode()).hexdigest()[:12])
    if os.path.exists(cache):
        with open(cache) as f:
            return json.load(f)['elements']
    body = urllib.parse.urlencode({'data': query}).encode()
    last = None
    for endpoint in OVERPASS:
        try:
            raw = http(endpoint, body)
            data = json.loads(raw)
            with open(cache, 'w') as f:
                f.write(raw.decode())
            return data['elements']
        except Exception as e:  # noqa: BLE001
            last = e
            print('    %s failed: %s' % (endpoint, e), file=sys.stderr)
            time.sleep(1)
    raise RuntimeError('all Overpass endpoints failed: %s' % last)


def shortest_path(ways, stops, bridge_gaps=True):
    # Geometry only: one-way tags are ignored (village loops are often one-way downhill),
    # and way endpoints are bridged to any other way within GAP_M (untagged OSM gaps in a
    # single road's ref; a network of all roads is connected through shared nodes).
    GAP_M = 40.0
    coords, adj, way_nodes = {}, {}, []

    def link(a, b, d):
        adj.setdefault(a, []).append((b, d))
        adj.setdefault(b, []).append((a, d))

    for way in ways:
        nodes, geom = way['nodes'], way['geometry']
        way_nodes.append(nodes)
        for i, (nid, g) in enumerate(zip(nodes, geom)):
            coords[nid] = (g['lat'], g['lon'])
            if i:
                link(nodes[i - 1], nid, haversine(coords[nodes[i - 1]], coords[nid]))
    for wi, nodes in enumerate(way_nodes if bridge_gaps else []):
        for end_node in (nodes[0], nodes[-1]):
            for wj, other in enumerate(way_nodes):
                if wj == wi:
                    continue
                best = min(other, key=lambda n: haversine(coords[n], coords[end_node]))
                d = haversine(coords[best], coords[end_node])
                if 0 < d < GAP_M:
                    link(end_node, best, d)

    def leg(src, dst):
        dist, prev, heap = {src: 0.0}, {}, [(0.0, src)]
        while heap:
            d, u = heapq.heappop(heap)
            if u == dst:
                break
            if d > dist.get(u, math.inf):
                continue
            for v, w in adj.get(u, []):
                if d + w < dist.get(v, math.inf):
                    dist[v], prev[v] = d + w, u
                    heapq.heappush(heap, (d + w, v))
        if dst not in dist:
            raise RuntimeError('%s and %s are not connected by the fetched ways' % (coords[src], coords[dst]))
        path = [dst]
        while path[-1] != src:
            path.append(prev[path[-1]])
        return path[::-1]

    nodes = [min(coords, key=lambda n: haversine(coords[n], p)) for p in stops]
    path = [nodes[0]]
    for a, b in zip(nodes, nodes[1:]):
        for n in leg(a, b)[1:]:
            # A via point at the end of a spur (e.g. a park gate) makes the path go out and
            # straight back: drop the out-and-back, keep the road.
            if len(path) >= 2 and path[-2] == n:
                path.pop()
            else:
                path.append(n)
    return [coords[n] for n in path]


def course_path(preset, ways):
    stops = [preset['start'], *preset.get('via', ()), preset['end']]
    bridge_gaps = 'ref' in preset or 'name_re' in preset
    if 'paddock_return' not in preset:
        return shortest_path(ways, stops, bridge_gaps)
    # The event uses an adjacent lane on the paved apron here. OSM's connected
    # graph would send it back along the same GP straight used at the start.
    paddock = [tuple(point) for point in preset['paddock_return']]
    approach = shortest_path(ways, [stops[0], *preset['paddock_approach'], paddock[0]], bridge_gaps)
    remainder = shortest_path(ways, [paddock[-1], *stops[1:]], bridge_gaps)
    return [*approach, *paddock[1:-1], *remainder]


def resample(points, spacing):
    out, carry = [points[0]], 0.0
    for a, b in zip(points, points[1:]):
        seg = haversine(a, b)
        t = spacing - carry
        while t <= seg:
            f = t / seg
            out.append((a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f))
            t += spacing
        carry = seg - (t - spacing)
    if haversine(out[-1], points[-1]) > 1:
        out.append(points[-1])
    return out


def elevations_open_meteo(points):
    elev = []
    for i in range(0, len(points), 100):
        chunk = points[i:i + 100]
        url = 'https://api.open-meteo.com/v1/elevation?latitude=%s&longitude=%s' % (
            ','.join('%.6f' % p[0] for p in chunk), ','.join('%.6f' % p[1] for p in chunk))
        elev += json.loads(http(url))['elevation']
        time.sleep(0.3)
    return elev


def elevations_terrain_tiles(points, zoom=14):
    """Bilinear sample of AWS Open Data terrain tiles (Terrarium PNG; SRTM / EU-DEM ~30 m)."""
    from io import BytesIO
    from PIL import Image  # bundled with most Python distributions (Anaconda)

    tiles = {}
    NODATA = -32768  # an all-black pixel; whole z14 tiles can be empty (e.g. at the prime meridian)

    def tile(z, tx, ty):
        if (z, tx, ty) not in tiles:
            os.makedirs(CACHE_DIR, exist_ok=True)
            path = os.path.join(CACHE_DIR, 'terrarium-%d-%d-%d.png' % (z, tx, ty))
            if not os.path.exists(path):
                url = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/%d/%d/%d.png' % (z, tx, ty)
                with open(path, 'wb') as f:
                    f.write(http(url))
            tiles[(z, tx, ty)] = Image.open(BytesIO(open(path, 'rb').read())).convert('RGB').load()
        return tiles[(z, tx, ty)]

    def height(z, px, py):  # global pixel coordinates at zoom z
        tx, ty = int(px // 256), int(py // 256)
        r, g, b = tile(z, tx, ty)[int(px) % 256, int(py) % 256]
        return r * 256 + g + b / 256 - 32768

    def sample(lat, lon, z):
        n = 2 ** z
        x = (lon + 180) / 360 * n * 256 - 0.5
        lr = math.radians(lat)
        y = (1 - math.log(math.tan(lr) + 1 / math.cos(lr)) / math.pi) / 2 * n * 256 - 0.5
        x0, y0 = math.floor(x), math.floor(y)
        fx, fy = x - x0, y - y0
        hs = [height(z, x0, y0), height(z, x0 + 1, y0), height(z, x0, y0 + 1), height(z, x0 + 1, y0 + 1)]
        if min(hs) <= NODATA and z > 10:
            return sample(lat, lon, z - 1)  # a hole in the dataset: the coarser tile has data
        h00, h10, h01, h11 = hs
        return (h00 * (1 - fx) + h10 * fx) * (1 - fy) + (h01 * (1 - fx) + h11 * fx) * fy

    return [sample(lat, lon, zoom) for lat, lon in points]


def elevations_opentopography(points, bbox):
    import rasterio  # only needed for this source

    key = os.environ.get('OPENTOPOGRAPHY_API_KEY')
    if not key:
        sys.exit('Set OPENTOPOGRAPHY_API_KEY (free at https://portal.opentopography.org/)')
    s, w, n, e = bbox
    url = ('https://portal.opentopography.org/API/globaldem?demtype=SRTMGL1&south=%f&north=%f&west=%f&east=%f'
           '&outputFormat=GTiff&API_Key=%s') % (s - 0.01, n + 0.01, w - 0.01, e + 0.01, key)
    os.makedirs(CACHE_DIR, exist_ok=True)
    tif = os.path.join(CACHE_DIR, 'srtm-%f-%f-%f-%f.tif' % (s, w, n, e))
    if not os.path.exists(tif):
        with open(tif, 'wb') as f:
            f.write(http(url))
    with rasterio.open(tif) as ds:
        return [float(v[0]) for v in ds.sample([(p[1], p[0]) for p in points])]


def clean_profile(elev, spacing=SPACING_M, max_grade=0.15):
    """
    DEM samples along switchbacks are noisy: 30 m pixels on a steep mountainside, plus
    OSM/DEM misregistration, give 10 m gradients of +-50 %. Clean in three steps:
    median (kills spikes) → ~200 m moving average → cap local gradients at max_grade by
    pushing the excess climb into neighbouring segments (sum-preserving).
    """
    import statistics

    n = len(elev)
    med = [statistics.median(elev[max(0, i - 7):i + 8]) for i in range(n)]
    avg = [sum(med[max(0, i - 10):i + 11]) / len(med[max(0, i - 10):i + 11]) for i in range(n)]
    slopes = [(b - a) / spacing for a, b in zip(avg, avg[1:])]
    for _ in range(5000):
        moved = False
        for i, sl in enumerate(slopes):
            if abs(sl) > max_grade:
                excess = sl - math.copysign(max_grade, sl)
                slopes[i] -= excess
                left, right = max(0, i - 1), min(len(slopes) - 1, i + 1)
                slopes[left] += excess / 2
                slopes[right] += excess / 2
                moved = True
        if not moved:
            break
    out = [elev[0]]
    for sl in slopes:
        out.append(out[-1] + sl * spacing)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--source', choices=['terrain-tiles', 'open-meteo', 'opentopography'], default='opentopography')
    ap.add_argument('presets', nargs='*', default=list(PRESETS))
    args = ap.parse_args()
    os.makedirs(OUT_DIR, exist_ok=True)

    for pid in args.presets:
        p = PRESETS[pid]
        print('%s: fetching OSM ways' % pid)
        path = course_path(p, fetch_ways(p))
        path.extend(tuple(point) for point in p.get('finish_points', ()))
        pts = resample(path, SPACING_M)
        print('  %d OSM nodes → %d points at %.0f m' % (len(path), len(pts), SPACING_M))
        if args.source == 'terrain-tiles':
            elev = elevations_terrain_tiles(pts)
            source = 'AWS Open Data terrain tiles (Terrarium; SRTM/EU-DEM ~30 m)'
        elif args.source == 'open-meteo':
            elev = elevations_open_meteo(pts)
            source = 'Copernicus GLO-90 via Open-Meteo'
        else:
            elev = elevations_opentopography(pts, p['bbox'])
            source = 'SRTM GL1 via OpenTopography'
        length = sum(haversine(a, b) for a, b in zip(pts, pts[1:]))
        raw_gain = sum(max(0.0, b - a) for a, b in zip(elev, elev[1:]))
        elev = clean_profile(elev, max_grade=p.get('max_grade', 0.15))
        gain = sum(max(0.0, b - a) for a, b in zip(elev, elev[1:]))
        steepest = max((b - a) / SPACING_M * 100 for a, b in zip(elev, elev[1:]))
        print('  %.2f km, %.0f → %.0f m, gain %.0f m (raw %.0f m), max %.1f %%'
              % (length / 1000, elev[0], elev[-1], gain, raw_gain, steepest))
        geometry = 'Geometry (c) OpenStreetMap contributors (ODbL)'
        if 'course_source' in p:
            geometry += '; ' + p['course_source']
        out = {
            'id': pid, 'name': p['name'], 'subtitle': p['subtitle'],
            'source': geometry + '; elevation: ' + source,
            **({'hairpins': p['hairpins']} if 'hairpins' in p else {}),
            'points': [{'lat': round(a, 6), 'lon': round(b, 6), 'elevationM': round(z, 1)}
                       for (a, b), z in zip(pts, elev)],
        }
        with open(os.path.join(OUT_DIR, pid + '.json'), 'w') as f:
            json.dump(out, f, separators=(',', ':'))


if __name__ == '__main__':
    main()
