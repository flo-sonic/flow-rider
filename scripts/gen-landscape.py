"""Bake a preset corridor offline. Requires numpy, Pillow and rasterio.
The origin matches RouteBuilder. Row order is north to south (Three.js +z).
"""
import base64
import gzip
import json
import math
import subprocess
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image

ROOT = Path(__file__).resolve().parent
CACHE = ROOT / '.cache'
CACHE.mkdir(exist_ok=True)
PRESETS = ROOT.parent / 'src/route/presets'
from world_inputs import arguments, CONFIG, route_hash, tile_name
ARGS = arguments()
POINTS = json.loads((PRESETS / f'{ARGS.route}.json').read_text())['points']
PROFILE = CONFIG['routes'][ARGS.route]
# Match styleOf() in Environment.ts without changing the shared regional defaults.
STYLE = {**CONFIG['styles'][PROFILE['style']], **PROFILE.get('styleOverrides', {})}
ORIGIN = POINTS[len(POINTS) // 2]
DEG = math.pi * 6371008.8 / 180
STEP = 24
ZOOM = 12


def fetch(url, name):
    path = CACHE / name
    if not path.exists():
        temp = path.with_suffix('.part')
        subprocess.run(['curl', '--retry', '3', '-fsSL', url, '-o', str(temp)], check=True)
        temp.replace(path)
    return path


def axis(coordinates):
    return STEP * np.arange(math.floor(min(coordinates) / STEP) - 100,
                            math.ceil(max(coordinates) / STEP) + 101)


def elevation(lat, lon, zoom=ZOOM):
    # Bilinear Terrarium sampling across tile boundaries, pixel centres at +0.5.
    scale = 256 * 2 ** zoom
    u = (lon + 180) * scale / 360 - .5
    v = (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) * scale / 2 - .5
    x0, y0 = int(u.min() // 256), int(v.min() // 256)
    cols = int((u.max() + 1) // 256) - x0 + 1
    rows = int((v.max() + 1) // 256) - y0 + 1
    dem = np.empty((rows * 256, cols * 256))
    for j in range(rows):
        for i in range(cols):
            key = f'{zoom}/{x0+i}/{y0+j}'
            file = fetch(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{key}.png',
                         'terrarium-' + key.replace('/', '-') + '.png')
            r, g, b = np.asarray(Image.open(file).convert('RGB'), dtype=float).transpose(2, 0, 1)
            dem[j*256:(j+1)*256, i*256:(i+1)*256] = r * 256 + g + b / 256 - 32768
    u -= x0 * 256
    v -= y0 * 256
    x, y = u.astype(int), v.astype(int)[:, None]
    fx, fy = u - x, v[:, None] - y
    top = dem[y, x] * (1-fx) + dem[y, x+1] * fx
    bottom = dem[y+1, x] * (1-fx) + dem[y+1, x+1] * fx
    return np.rint(top * (1-fy) + bottom * fy).astype('<i2')


def cover(lat, lon, lon_scale, codes=None):
    # Sample each source tile separately, including all nine offsets. This
    # handles the prime meridian and land-cover boundaries without clamping.
    # A published package keeps its own channels; the relief follows them.
    codes = tuple(codes or STYLE.get('coverCodes', [10, 50, 60]))
    counts = np.zeros((len(codes), len(lat), len(lon)), dtype='u1')
    for dy in (-8, 0, 8):
        ys = lat + dy / DEG
        for dx in (-8, 0, 8):
            xs = lon + dx / lon_scale
            for by in np.unique(3 * np.floor(ys / 3)).astype(int):
                iy = np.flatnonzero((ys >= by) & (ys < by + 3))
                for bx in np.unique(3 * np.floor(xs / 3)).astype(int):
                    ix = np.flatnonzero((xs >= bx) & (xs < bx + 3))
                    name = tile_name(by, bx)
                    filename = f'ESA_WorldCover_10m_2021_v200_{name}_Map.tif'
                    url = f'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/{filename}'
                    # Reuse the pre-existing Stelvio cache, otherwise key by source.
                    cached = 'worldcover.tif' if name == 'N45E009' and (CACHE / 'worldcover.tif').exists() else filename
                    with rasterio.open(fetch(url, cached)) as src:
                        transform = src.transform
                        px = np.floor((xs[ix] - transform.c) / transform.a).astype(int)
                        py = np.floor((ys[iy] - transform.f) / transform.e).astype(int)
                        if px.min() < 0 or py.min() < 0 or px.max() >= src.width or py.max() >= src.height:
                            raise ValueError(f'Coverage error in {filename}')
                        x0, y0 = px.min(), py.min()
                        window = ((y0, py.max() + 1), (x0, px.max() + 1))
                        data = src.read(1, window=window)
                        samples = data[(py - y0)[:, None], px - x0]
                        if np.any(samples == 0):
                            raise ValueError(f'No land-cover data in {filename}')
                        for k, code in enumerate(codes):
                            counts[k][np.ix_(iy, ix)] += samples == code
    return counts.tobytes()


def main():
    lon_scale = DEG * math.cos(math.radians(ORIGIN['lat']))
    x = axis([(p['lon'] - ORIGIN['lon']) * lon_scale for p in POINTS])
    z = axis([(ORIGIN['lat'] - p['lat']) * DEG for p in POINTS])
    lon, lat = ORIGIN['lon'] + x / lon_scale, ORIGIN['lat'] - z / DEG
    if ARGS.dry_run:
        # Cover the relief core too, beyond the near-terrain corridor.
        south, north = lat.min() - 3408 / DEG, lat.max() + 3408 / DEG
        west, east = lon.min() - 3408 / lon_scale, lon.max() + 3408 / lon_scale
        tiles = [tile_name(a, b) for a in range(3 * math.floor(south / 3), 3 * math.floor(north / 3) + 1, 3) for b in range(3 * math.floor(west / 3), 3 * math.floor(east / 3) + 1, 3)]
        print(json.dumps(dict(route=ARGS.route, cols=len(x), rows=len(z), coverTiles=tiles, routeHash=route_hash(POINTS))))
        return
    dem = elevation(lat, lon)
    payload = dem.tobytes() + cover(lat, lon, lon_scale)
    # Non-uniform ridge mesh. Concentrate samples in the Ortler group and
    # retain the full extent of the original skyline in the distance.
    ridge_step = CONFIG['routes'][ARGS.route].get('ridgeStepM', 90)
    if ridge_step not in (60, 90):
        raise ValueError('Supported ridge spacing is 60 or 90 m')
    quarter = ridge_step / 4
    offset_m = math.floor(quarter)
    def ridge_axis(axis):
        core = np.arange(axis[0] - 3400, axis[-1] + 3400, ridge_step)
        fringe = np.cumsum(np.linspace(155, 1100, 48)).astype(int)
        return np.concatenate([core[0] - fringe[::-1], core, core[-1] + fringe])
    east, south = ridge_axis(x), ridge_axis(z)
    # Use a coarser tile pyramid away from the core to keep the offline bake small.
    ridges = elevation(ORIGIN['lat'] - south / DEG, ORIGIN['lon'] + east / lon_scale, 9)
    # Sample actual crests and gullies. Allow each interior vertex to move
    # up to 1/4 cell in either axis, keeping both triangles positively oriented.
    # A curvature measure rejects large absolute heights on uniform slopes.
    x_core, z_core = east[48:-48], south[48:-48]
    offsets = np.zeros((*ridges.shape, 2), dtype='i1')
    dense_x = np.arange(x_core[0], x_core[-1] + 1, quarter)
    dense_z = np.arange(z_core[0], z_core[-1] + 1, quarter)
    # Round half metres towards each anchor to match byte offsets exactly.
    dense_x[1::4], dense_x[3::4] = x_core[:-1] + offset_m, x_core[1:] - offset_m
    dense_z[1::4], dense_z[3::4] = z_core[:-1] + offset_m, z_core[1:] - offset_m
    dense = elevation(ORIGIN['lat'] - dense_z / DEG, ORIGIN['lon'] + dense_x / lon_scale)
    ridges[48:-48, 48:-48] = dense[::4, ::4]
    curvature = np.abs(4*dense - sum(np.roll(dense, k, axis=a) for k in (-2, 2) for a in (0, 1)))
    best = curvature[4:-4:4, 4:-4:4].copy() + 8
    for dz in (-1, 0, 1):
        for dx in (-1, 0, 1):
            area = np.s_[4+dz:-4+dz:4, 4+dx:-4+dx:4]
            better = curvature[area] > best
            best[better] = curvature[area][better]
            ridges[49:-49, 49:-49][better] = dense[area][better]
            offsets[49:-49, 49:-49][better] = (offset_m*dx, offset_m*dz)
    payload += ridges.tobytes() + offsets.tobytes()
    record = dict(coverCodes=STYLE.get('coverCodes', [10, 50, 60]), version=2, routeId=ARGS.route, routeHash=route_hash(POINTS), generatorVersion=2,
                  reliefBounds=[float(x_core[0]), float(z_core[0]), float(x_core[-1]), float(z_core[-1])],
                  sources=['OSM route geometry', 'Terrarium elevation tiles', 'ESA WorldCover 2021 v200'],
                  crestOffsets=True, hairpinLabel=CONFIG['routes'][ARGS.route]['hairpinLabel'], east=east.tolist(), south=south.tolist(),lat=ORIGIN['lat'], lon=ORIGIN['lon'], x=int(x[0]), z=int(z[0]),
                  cols=len(x), rows=len(z), step=STEP,
                  data=base64.b64encode(gzip.compress(payload, mtime=0)).decode())
    out = ARGS.output_dir / f'{ARGS.route}.json'
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(record, separators=(',', ':')) + '\n')
    print(out, dem.shape, dem.min(), dem.max(), out.stat().st_size)


if __name__ == '__main__':
    main()
