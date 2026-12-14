# Scripts

| Script | What |
|---|---|
| `dev-electron.mjs` | Starts Electron for `npm run dev` through `open`, so macOS lets it use Bluetooth (see the README). |
| `gen-elevation.py` | Builds the preset routes, `src/route/presets/*.json` (below). |
| `gen-surface.py` | Bakes the real road surface (cobbles, concrete) from OpenStreetMap into the presets: `python3 scripts/gen-surface.py`. Run it again after `gen-elevation.py`. |
| `gen-buildings.py` | Bakes the real buildings within 220 m of the road from OpenStreetMap into `src/route/presets/buildings/<id>.json`: `python3 scripts/gen-buildings.py [id ...]`. |
| `gen-skyline.py` | Bakes the far-terrain skyline into the presets: `python3 scripts/gen-skyline.py` (needs Pillow). |

## Preset routes

`gen-elevation.py` builds `src/route/presets/*.json` once, offline (committed): OSM ways with the
climb's road `ref` (or, for routes that change roads, all paved roads routed through `via`
points; a route can be a loop) → shortest path start→finish → resample to 10 m → elevation →
`clean_profile` (median, ~200 m average, 15 % local gradient cap, 22 % on Zoncolan and the
Flemish bergs; DEM samples on hairpins are otherwise ±50 % noise). Where a terrain tile has no
data, the next-coarser zoom is used.

```bash
python3 scripts/gen-elevation.py --source terrain-tiles      # what the committed files use
OPENTOPOGRAPHY_API_KEY=... python3 scripts/gen-elevation.py  # SRTM GL1 30 m (needs rasterio)
```

## Stelvio landscape

The optional landscape is separate from route geometry, gradients and the footprint database.
The committed file works offline. To rebuild with Python 3, curl, NumPy, Pillow and rasterio installed, run
`python3 scripts/gen-landscape.py` from the repository root. The first run downloads the WorldCover
N45E009 GeoTIFF (about 107 MB) and Terrarium tiles into the ignored scripts cache.
This script is configured for the Prato side of Stelvio. A different area needs its own WorldCover tile
selection and signage. Never overwrite the route JSON with the resampled terrain.

See [the Stelvio implementation report](../docs/alpine/prototype/README.md) for grid axes, attribution and verification.

Run `python3 scripts/gen-relief.py` after baking the Stelvio JSON to regenerate the optional
2048 × 2048 distant colour texture. It uses the same cache and dependencies, including the 48
outer bands in the grid layout, and fetches additional zoom 12 Terrarium tiles if required.
Use the same WorldCover coverage checks when preparing another area. The baked colours
include inferred snow and surface variation. Source credits are in the prototype report.

## Multiple world packages

`python3 scripts/gen-world.py --all --dry-run` lists geographical coverage without downloads.
`python3 scripts/gen-world.py --route alpe-dhuez flanders` builds changed packages into the ignored
`scripts/.cache/worlds` staging directory. `--output-dir` chooses another folder. `--force` bypasses
output reuse. `--publish` installs the generated package, while per-route enablement remains in
`src/world/environment/profiles.json`. Terrain generation preserves existing route files.

The low-level scripts accept `--route` and `--output-dir`. Their default still rebuilds Stelvio
in the existing landscape folder. The batch wrapper is recommended for staged work.
Land-cover tiles are selected per sampled coordinate and cached by tile ID, including source
boundaries and negative longitudes. Version 2 packages contain full-route fingerprints and
explicit relief bounds. See [the foundation report](../docs/alpine/foundation/README.md).
