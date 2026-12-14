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
