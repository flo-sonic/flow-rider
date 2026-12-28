# Scripts

| Script | What |
|---|---|
| `dev-electron.mjs` | Starts Electron for `npm run dev` through `open`, so macOS lets it use Bluetooth (see the README). |
| `gen-elevation.py` | Builds the preset routes, `src/route/presets/*.json` (below). |
| `gen-surface.py` | Bakes the real road surface (cobbles, concrete) from OpenStreetMap into the presets: `python3 scripts/gen-surface.py`. Run it again after `gen-elevation.py`. |
| `gen-buildings.py` | Bakes the real buildings within 220 m of the road from OpenStreetMap into `src/route/presets/buildings/<id>.json`: `python3 scripts/gen-buildings.py [id ...]`. Imported routes get theirs in the app on their first ride (`src/world/osmBuildings.ts`, same query and footprints). |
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

The Nürburgring, Mosel and Paris–Roubaix use the selected OSM way IDs in
`curated-routes.json` to follow their reference courses through junctions and track
connections. The Nürburgring's paddock return follows the event trace. Paris–Roubaix
ends at the first pass of the finish line in the velodrome.
Run the same preset bakes for those routes:

```sh
python3 scripts/gen-elevation.py --source terrain-tiles nurburgring mosel paris-roubaix
python3 scripts/gen-surface.py nurburgring mosel paris-roubaix
python3 scripts/gen-buildings.py nurburgring mosel paris-roubaix
python3 scripts/gen-skyline.py nurburgring mosel paris-roubaix
python3 scripts/gen-world.py --route nurburgring mosel paris-roubaix --publish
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

## Surface scans and ridge detail

`python3 scripts/gen-material-detail.py` reproduces the packed turf/stone lookup from two
checksummed Poly Haven CC0 albedo JPEGs. Source URLs and licensing are recorded in
`src/world/assets/CREDITS.md`. The app uses the committed packed PNG offline.

Route configuration can set `ridgeStepM` to 60 or 90 and `reliefSize` to 2048 or 3072.
The offline generator keeps its signed-height payload, route hash and projection contract.
The six mountain routes, Chianti, Mosel and the Nürburgring use 60 m ridge spacing.
Stelvio also uses the larger colour map. The other four presets use 90 m spacing.
Regional `assets.groundDetail` and `surfaceReliefM` settings control the nearby material.

Validated presets use procedural branch trees, ground detail, weather lighting and textured
asphalt. The regional `mountainPass` flag adds relief shading, rock cuts and masonry.
Use `styleOverrides` on a route in `profiles.json` for local variations such as the tree line
and stone colour. The generator and renderer both apply these as a shallow overlay on the
style. This leaves imported routes and other presets using that style unchanged.
After changing bake inputs, regenerate only the affected landscape packages, for example
`python3 scripts/gen-world.py --route zoncolan tourmalet mont-ventoux --publish`.
For a visual check, run `ROUTE=tourmalet VIEWS=7500,13000,17500 node scripts/flagship/run.mjs reports/tourmalet shots`.
Add `WEATHER=1` for seven lighting and weather conditions per location. The runner checks
the canvas before JPEG encoding and reports any pixels that reveal the page behind the terrain.
For all 13 presets, the same runner supports `bench` and `motion` at the distances in
`previews.json` using `STATIONS`.

### Regional scenery

The three hilly regional routes use gentler relief shading without alpine rock cuts or snow.
Changing ridge spacing requires rebuilding the landscape and its relief. Changing only
the colour palette needs a relief bake, including the second image on parcel routes.

The seven regional presets use `src/world/regional.ts` for illustrative roadside planting.
Their manifests and route fingerprints are checked before planting. The renderer excludes
buildings, water, mapped crops and the carriageway from new roadside rows. The direction
and colour of the ripples on the Mosel and Oosterschelde are simulated. The river samples
the baked terrain to approximate reflections of the banks.

For a quick visual review of cypresses, vineyard slopes, the river bend and the storm barrier,
run the following from the repository root.

```sh
ROUTE=chianti VIEWS=18730 node scripts/flagship/run.mjs reports/chianti shots
ROUTE=mosel VIEWS=8200,23000 node scripts/flagship/run.mjs reports/mosel shots
ROUTE=oosterschelde VIEWS=4200 node scripts/flagship/run.mjs reports/oosterschelde shots
```

## Natural fir canopy

Run `python3 scripts/prepare-fir-source.py` with Pillow, then `node scripts/bake-fir.mjs`.
The first command downloads and verifies the required Poly Haven source byte range and
textures into the ignored cache. The second renders eight canopy views using a temporary
Electron build. Only the 1024² `fir-views.png`, its dimensions and conservative canopy
envelope JSON, and the 512² `fir-twig.png` ship. Each canopy view occupies 256 × 512 pixels.
See `src/world/assets/CREDITS.md`. Regional `assets.coniferViews` enables this representation.

## Broadleaf canopy views

Run `node scripts/bake-broadleaf.mjs` to bake the existing deterministic broadleaf
branch and foliage model into eight views. This needs no downloads. Its 1024²
atlas and envelope metadata use the same camera-facing rendering, angular blend,
wind and shadow system as the fir. `assets.broadleafViews` enables it per regional style.
Alpe's French Alpine style enables near fir geometry and broadleaf views.
Flanders' lowland and Richmond's English styles enable broadleaf views and
leave conifer loading off. The branch/foliage source is
procedural and is not a scanned or botanically surveyed tree asset. Nearby trees
retain the existing branch and leaf geometry and use the new baked crown core.
The shared runtime envelope uses four conservative bands (eight triangles),
enclosing the bake's finer silhouette profile to reduce vertex work.

## Stelvio acceptance assets

After preparing the existing fir source, run `node scripts/prepare-fir-lod.mjs`.
It emits the reduced wood geometry and bark texture in `fir-near.glb`. Near
foliage uses a curved envelope and the same authored eight-view canopy atlas as
the distant trees, preserving its coverage throughout the transition. The
`assets.closeConiferM` regional setting enables this on Stelvio and Alpe at 36 m, with a
12 m dissolve. The two representations use complementary pixel masks.

Run `node scripts/prepare-rock.mjs` for the checksummed CC0 boulder mesh, diffuse
and normal maps. `gen-material-detail.py` also emits the restrained terrain colour
variation map. These assets load before the scene is prepared.

The regional `assets` object independently selects scanned rocks, ground detail,
ground colour, shoulder blending and near conifer geometry. Only actual dependencies
are resolved (near conifers require the fir views; colour requires packed ground detail).
An optional asset failing to load keeps the validated geography and other successful
assets. Alpe uses the mountain assets; Flanders and Richmond use broadleaf
views and softer ground/verge settings, with no scattered Alpine rocks.

The foliage regression checks cover all three tree families. The full matrix checks nine
route/quality/camera combinations, 71 distances and 12 azimuths, including low-eye
perspective cameras with unequal instance scales. It asserts handover coverage against
both stable endpoints, a maximum 12% coverage change per metre, and the stricter 85%
distant-coverage floor for Stelvio's authored fir. These are isolated fixed-size crown
checks, not a guarantee of botanically accurate silhouettes or no pixel shimmer.

```sh
node docs/alpine/tree-transition.mjs /tmp/foliage-check --matrix --assert
node docs/alpine/measure.mjs /tmp/stelvio-soak --diagnostic --performance --soak
```

The soak defaults to six 45-second moving intervals at 36/72 km/h, with five-second
settling periods. It revisits forest and village locations after exposed mountain views.
`SOAK_SECONDS` changes each moving interval. Output includes average FPS, 1% lows,
frame percentiles, CPU submission/GPU timing, draw calls, triangles, natural heap
samples, post-GC heap and Electron process memory. Explicit diagnostic GC and teleports
are outside timed intervals. It aborts on hidden/background frames, lost contexts,
resolution/AA/shadow changes or missing terrain 50 m ahead. No quality adaptation occurs.
Run GPU checks sequentially, with other graphical workloads idle for comparisons.

An optional faster motion capture uses the existing offline video tool:

```sh
CLIP_SECONDS=12 CLIP_SPEED_MS=16 node docs/alpine/clip.mjs /tmp/stelvio-motion --route stelvio --stations 8000
```

## Regional acceptance rollout

Richmond Park now has a bundled schema-2 landscape and relief image, generated
using the existing `gen-world.py` pipeline. Its OSM route JSON is unchanged.
See the [regional validation report](../docs/alpine/acceptance/regional-rollout/README.md).

## Every route mapped

Zoncolan, Tourmalet, Mont Ventoux, Chianti, Sa Calobra and Oosterschelde have bundled
packages too (`python3 scripts/gen-world.py --route zoncolan tourmalet mont-ventoux chianti sa-calobra oosterschelde --publish`),
so every preset is mapped. Pyrenean and limestone styles use the mountain assets (near fir,
scanned rock); Mediterranean uses broadleaf views and scanned rock. Zoncolan and Sa Calobra
have narrower roads (`roadWidthM`).

Every style now also counts WorldCover water (class 80). The relief image paints it, and the
near terrain lays water below 10 m flat at sea level (kept just under a causeway whose route
heights are at sea level, as on the Oosterscheldekering). Packages baked before this have no
water channel and are unchanged.

Imported routes get the same world, made in the app on their first ride by
`src/world/landscapeBake.ts`, a port of `gen-landscape.py` and `gen-relief.py` that gives
byte-identical grids for the same inputs. Terrarium tiles come straight from AWS; WorldCover
blocks are range-read from ESA's cloud-optimised GeoTIFFs by the Electron main process
(`electron/landcover.mjs`, no CORS there) and kept in the app's cache, as is the finished
landscape. The style follows the route's region and altitude (`importedStyle`). Routes over
~48 km across get a coarser grid. Offline on a first ride, or outside Electron, the ride keeps
the procedural world.

Audit tools accept `--asset-baseline` to reconstruct the pre-rollout Alpe/Flanders
asset settings, or Richmond's former procedural renderer, in a disposable build.
The foliage matrix can select routes using `--routes alpe-dhuez,richmond-park`.
Synthetic stress tests accept `STRESS_FROM` and wrap route distance as the riding
engine does, allowing Richmond's finish/start transition to be checked.

## Cultivated parcels and relief-only rebakes

`scripts/gen-parcels.py` stages OpenStreetMap vineyards, orchards and farmland within 1.5 km
of the Mosel, Chianti and Flanders routes (`PARCELS` in `world_inputs.py`). Orchards become olive
groves only when tagged `trees=olive_trees` or `crop=olive*`. Row headings follow the DEM fall
line on slopes over 8 %, otherwise the parcel's long axis; they are illustrative. The Overpass
answer is cached by query in `scripts/.cache`, so a rebake is offline and repeatable.

`gen-relief.py` writes the parcels into a second image, `<route>.parcels.jpg`, and leaves the base
relief unchanged. Turning `parcels` off in the route's scenery manifest therefore restores the
original relief as well as the near terrain. `parcel_tint` in `world_inputs.py` and `parcelTint`
in `src/world/fields.ts` share `tests/world/parcel-tints.json`.

`--relief-only` reuses the published landscape JSON and reruns only the relief (and parcels):

```sh
python scripts/gen-world.py --route mosel flanders chianti --relief-only --output-dir reports/cultivated/stage --publish
```

Parcels publish to `src/route/presets/parcels/`. The landscape packages stay byte-identical.
