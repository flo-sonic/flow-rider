# Stelvio • prototype report

**Latest Stelvio pass** · [Compare the forest approach](../forest/index.html) · [Updated rendering settings and measurements](../forest/README.md). The earlier settings below describe the archived prototype.

[Compare the four camera positions](index.html) · [12-second video](stelvio.mp4) · [Original audit](../README.md) · [Reference photography](../board.html)

Select **Free ride → Passo dello Stelvio**. For the lighting used in the comparisons, turn off **Live time and weather**. Keep it enabled to ride with current conditions. **Settings → Stelvio performance mode** is opt-in. The other routes and flyover exports ignore that setting. Leave it off when evaluating the visuals on a higher-end GPU.

## What follows the real climb

The SS38 alignment from Prato, all 2,485 route samples, mapped OSM footprints, route length of 24,717.46 m, gradients, elevation profile, control inputs and cycling physics are unchanged. The renderer uses the same smoothed curve and original 60° chase camera. The flyover uses the same new landscape.

The surrounding valley now uses measured elevation. A 642 × 611 grid at 24 m spacing supplies the shape between the roads. A separate 298 × 291 elevation grid samples the surrounding ridges at 110 m in the core and progressively wider spacing in the distance. Sampling intervals describe the stored grids. They do not imply survey accuracy. The near mesh retains 5 m triangles and blends back into the real elevation model beyond the road bench. Retaining walls and barriers still use the simulator’s bend and drop rules.

The table shows geographic checks on the actual baked asset. Coordinates are the nearest source route points to each view. Fractions average nine land-cover samples per grid point across a 240 m radius, rounded to whole percentages. Other land-cover classes make up the remainder. These figures describe the data before road clearance or plant filtering.

| View | Latitude, longitude | Terrain range | Trees | Built | Bare | Files |
|---|---|---:|---:|---:|---:|---|
| Prato | 46.616091, 10.589377 | 907–964 m | 27% | 57% | 0% | [Original](before/180-view.jpg) · [New](after/180-view.jpg) |
| Forest | 213 → 226 | 695,279 → 348,856 | 5.9 → 5.4 | 35.48 → 29.44 | 37.28 → 31.64 | 2.16 → 1.68 |
| Treeline | 232 → 261 | 1,178,955 → 420,903 | 5.8 → 5.5 | 43.51 → 30.03 | 45.47 → 33.45 | 1.74 → 1.95 |
| High road | 46.530834, 10.459461 | 2,409–2,705 m | 0% | 0% | 16% | [Original](before/22140-view.jpg) · [New](after/22140-view.jpg) |

**Where interpretation remains.** Species, individual plants, patch colours, wall courses, roof treatments, doors, shutters and road wear are generated. Satellite classifications date from 2021. They cannot resolve every roadside patch or recent change. A soft altitude limit suppresses isolated tree pixels on the high traverse. The mixed German/Italian bend label comes from the route profile. The position and numbering logic still follows the existing hairpin detector. The width and automated markings retain the app’s road model. No claim is made that individual buildings, lane paint, drainage or roadside furniture match street photography. Bridges, galleries, tunnels and side streets have not been independently reconstructed.

**Geometry checks.** The [corridor tests](../../../tests/world/landscape.test.ts) built 603 structures from the 698 original footprint records. The existing road and slope clearance rules omit 95. Pitched roofs use oriented rectangles, so their outlines are simplified. Tests sampled the road centre and both edges every 1.25 m along the climb. All sampled terrain heights were below the road. Around the projection origin, 2,111 repeated edge vertices matched in elevation, normal, colour and texture coordinates. Forest instance counts repeated across two simulated climbs at 100 m intervals. These checks cover geometry and deterministic placement only.

## Rendering and data flow

- [Offline bake](../../../scripts/gen-landscape.py) projects into RouteBuilder’s midpoint frame. Positive x points east, positive z south. The base64 gzip payload holds row-major little-endian signed 16-bit heights, three unsigned byte planes of tree, built and bare counts, then signed ridge heights. Ground cover comes from 3 × 3 sub-samples at offsets of −8, 0 and 8 m. The payload decompresses to 2,134,746 bytes. The JSON is about 928 KiB.
- [Landscape loader](../../../src/world/Landscape.ts) imports that file only for a matching preset. It checks the origin and byte length before use. The ride waits for the local data to avoid changing terrain while the cyclist is moving. Missing or failed data falls back to the original procedural field. There are no new online dependencies at ride time.
- [Terrain](../../../src/world/TerrainMesh.ts) preserves multi-road clearance and uses central differences at shared tile edges. A triangle sampler seats plants and shoulder edges on the actual mesh. Mapped tiles aim for 1.5 ms of row work per frame. Finishing a tile can exceed this budget. The initial fill and lap-wrap budget remain unchanged.
- [Forest](../../../src/world/Forest.ts) uses 60 m world cells, seeded jitter and cell caching. It reads the same tree cover as the ground shading. Multiple bends on one hillside no longer multiply tree density. Near conifers have irregular branches and baked needle detail. Distant trees switch to lighter instanced crowns over staggered thresholds from 74 to 110 m. Rear rejection preserves the near shadow region. Forest geometry fades at the 355 m outer boundary. Grass and flowers taper over the last 45 m of a 115 m radius. Some LOD swaps can still be visible.
- [Surfaces](../../../src/world/surfaceTextures.ts) use seeded canvas textures, mipmaps, filtered road aggregate, separate long-scale wear, a sloping gravel shoulder, stone courses and a façade atlas shared across building cells. The 8 m marking cadence remains. Dry asphalt uses diffuse shading on this route. The baseline cobble and concrete materials are unchanged.
- [WorldScene](../../../src/world/WorldScene.ts) draws opaque foreground first and reserves the final 1% of the depth range for [ridge blocks](../../../src/world/SkylineMesh.ts). They share buffers and normals and are independently frustum culled. The sky fills the remaining background before transparent objects. Other routes retain two passes. The mapped route keeps 4096² default shadows and uses a [four-sample bilinear filter](../../../src/world/alpineMaterials.ts) on selected environment materials in place of the stock 16-sample soft kernel. The filter can produce sharper edges. This shader patch depends on the Three.js chunk layout and should be retested after upgrades.
- The renderer submits even empty forest batches once at startup to prepare their wind and shadow variants. Buildings, walls and rails share an opaque shadow material independent of façade textures. The scene compiles roadside materials against the ride lights before the ride starts. That moves some work to startup. Cold-start latency and first texture uploads still need measurement.

## Data credits

- Road geometry and building data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. Original project preset data retained.
- [Terrain Tiles on AWS Open Data](https://registry.opendata.aws/terrain-tiles/), accessed 14 December 2026. Mapzen / Tilezen Terrarium heights resampled and quantised. EU-DEM layers produced using Copernicus data and information funded by the European Union. See [terrain data attributions](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).
- [ESA WorldCover 2021 v200](https://esa-worldcover.org/en/data-access), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium. Classes 10, 50 and 60 were spatially aggregated for this prototype. The original source raster is excluded from the build.
- The artwork on the reference board and the generated concept stay in documentation. Runtime detail textures are built by the project.

## Measurements

All comparisons below were recorded on the Intel Iris Plus 645 MacBook Pro, i5-8257U, 16 GiB, Electron 45.6.1 and ANGLE Metal. The dry fixed-morning demo uses four sections of about 25 seconds each, following 8 seconds of settling after a jump. HUD and physics run normally. The original measurements are from the [Phase 1 fixed diagnostic](../fixed/setup.json), with its caveat that the first process was closing when the fixed run started. [Prototype setup](full/setup.json). Metrics describe renderer tick intervals. There is no independent measurement of delivered display frames or input latency.

### Default quality • 2880 × 1694, 4× MSAA, 4096² shadows

Each pair reads original → prototype. Times are milliseconds. The 1% low is 1000 divided by the average of the slowest 1% of intervals. Calls and submitted triangles include shadow work.

| Section | Avg FPS | 1% low FPS | Mean ms | p95 ms | p99 ms | Worst ms |
|---|---:|---:|---:|---:|---:|---:|
| [Village](full/0.json) | 16.03 → 20.55 | 11.60 → 16.04 | 62.37 → 48.67 | 79.4 → 56.6 | 84.4 → 60.6 | 89.8 → 64.8 |
| [Forest](full/8000.json) | 21.45 → 21.74 | 18.87 → 17.23 | 46.63 → 45.99 | 48.9 → 52.9 | 50.0 → 56.0 | 65.6 → 63.6 |
| [Treeline](full/16100.json) | 18.18 → 21.49 | 15.40 → 17.80 | 55.01 → 46.52 | 57.5 → 52.5 | 62.3 → 54.7 | 68.6 → 57.2 |
| [Upper road](full/22100.json) | 17.86 → 22.34 | 15.50 → 18.67 | 56.00 → 44.76 | 58.8 → 50.1 | 61.5 → 52.6 | 74.1 → 54.7 |

| Section | Calls p50 | Triangles p50 | World tick p95 | GPU world p50 | GPU world p95 | GPU shadow generation p50 |
|---|---:|---:|---:|---:|---:|---:|
| Village | 197 → 217 | 496,596 → 330,773 | 8.2 → 5.5 | 44.78 → 31.28 | 64.33 → 35.85 | 3.80 → 4.70 |
| Forest | 213 → 226 | 695,279 → 348,856 | 5.9 → 5.4 | 35.48 → 29.44 | 37.28 → 31.64 | 2.16 → 1.68 |
| Treeline | 232 → 261 | 1,178,955 → 420,903 | 5.8 → 5.5 | 43.51 → 30.03 | 45.47 → 33.45 | 1.74 → 1.95 |
| Upper road | 250 → 278 | 936,333 → 358,977 | 6.1 → 5.8 | 44.16 → 27.93 | 46.82 → 30.79 | 3.32 → 1.06 |

**Assessment.** Median world GPU time fell by 17–37% in the four windows. Submitted triangles fell by 33–64% while draw calls rose by 6–11%. Village, treeline and upper road recorded higher average and 1% low FPS. Forest average FPS was effectively unchanged. Its p95 interval increased from 48.9 to 52.9 ms and the 1% low fell from 18.87 to 17.23 FPS. Lower median GPU cost alone did not guarantee better pacing. These are single runs on one device. The 60 FPS goal and the original frame-pacing gate remain unmet.

The world GPU query covers the entire 3D tick on one frame in six. Shadow queries run three frames later. The shadow cost is already included in the world cost. Tick time includes driver waits. The coarse JS heap reading was 68 MB throughout this run. Renderer counts grew from 145 geometries and 14 textures to 281 geometries and 36 textures as new assets came into view. A long-session memory plateau remains unverified.

### Explicit performance mode • 1440 × 847, 4× MSAA, 2048² shadows

These are separate, shorter 7.5-second diagnostic windows. This mode changes pixel count and shadow resolution. Compare with full settings only to decide which tradeoff to use. It was excluded from the like-for-like results.

| Section | FPS | 1% low | Mean ms | p95 / p99 ms | GPU world p50 ms |
|---|---:|---:|---:|---:|---:|
| [Village](performance/0.json) | 47.08 | 35.40 | 21.24 | 26.9 / 27.8 | 10.37 |
| [Forest](performance/8000.json) | 37.29 | 26.39 | 26.82 | 32.6 / 37.1 | 13.86 |
| [Treeline](performance/16100.json) | 36.49 | 26.60 | 27.41 | 33.0 / 36.8 | 14.27 |
| [Upper road](performance/22100.json) | 47.83 | 24.74 | 20.91 | 30.1 / 36.0 | 8.25 |

A separate [45-second stress replay](performance/stress.json) drove just the scene from 8.14 to 9.04 km at 72 km/h through rapid bends and tile boundaries. The simulator still ran the normal demo physics in the background. Results were 38.63 FPS, 26.34 FPS 1% low, 31.6 ms p95, 35.6 ms p99 and 45.8 ms worst. There were 38–48 active tiles. The tile containing the road 50 m ahead was present in every sampled frame. This artificial high-speed traversal of an ascent cannot establish visual continuity everywhere, downhill behaviour or responsiveness on a trainer.

On this integrated GPU, use performance mode for riding. The four short samples met the interim 33.3 ms p95 budget with little margin in the forest and at treeline. The [earlier stress run](iterations/first-performance/stress.json) before shader preparation averaged 51.82 FPS. The difference is large and its cause remains undetermined. Repeat under controlled power, temperature and background load before extrapolating.

### Development checks

The [first full run](iterations/prewarm-baseline/) exposed three pauses near 78, 95 and 8,067 m. A [diagnostic trace](iterations/trace-before/stalls.json) with GPU queries disabled located them inside shadow draws for a building group, broadleaf trees and a rail. After changing how those draws are prepared, [the repeat trace](iterations/trace-after/stalls.json) saw no shadow calls over 12 ms in those windows. The repeat still showed a 228 ms render during the artificial jump to 8,000 m, including first use of rail and paint materials. The final build also precompiles these roadside materials. The benchmark excludes jumps and settling, so it cannot establish the remaining cost of a cold seek. The traces time nested calls and their durations overlap.

[Raw short runs](iterations/) retain CPU, GPU and memory observations for each major iteration. Values below are average FPS in order of village, forest, treeline and high road. Short windows, changing load and warming shaders make these directional results.

| Build | FPS by section | Decision |
|---|---|---|
| before | 17.24 / 21.26 / 17.47 / 17.73 | Keep identical camera and resolution for captures. |
| perf | 18.27 / 20.43 / 23.83 / 20.98 | Retain early depth rejection. Shadow timing was unavailable on this iteration. |
| road | 17.96 / 20.95 / 22.29 / 20.59 | Retain the fitted gravel and seeded surface. |
| plants | 18.93 / 16.78 / 17.43 / 19.56 | Reject the cost of the first dense forest. |
| lod | 20.04 / 23.03 / 19.92 / 23.14 | Reduce per-cell density, reject rear trees, introduce distant geometry sooner. |
| ridge | 20.33 / 18.33 / 19.17 / 22.44 | Partition the higher-resolution range. |
| cloud | 20.50 / 21.98 / 19.60 / 22.68 | Retain ridge block culling. |
| needles | 20.26 / 21.13 / 19.64 / 22.85 | Keep filtered branch detail, simplify distant crowns. |
| mode | 45.96 / 43.20 / 42.22 / 44.96 | Offer a separate opt-in mode. |

## Reproduction and follow-up

From the repository root with dependencies installed, choose unused output paths and run one command at a time. The [harness](../measure.mjs) builds to a temporary directory, exposes scene and route handles only in the instrumented build, then launches Electron with an isolated profile. `--diagnostic` disables live time/weather, and `QUICK=1` selects shorter settling and measurement windows. Keep the demo visible. All traces include process-relative timestamps.

```sh
node docs/alpine/measure.mjs /tmp/ride-detail --diagnostic --timing-only
node docs/alpine/measure.mjs /tmp/ride-shadow-trace --diagnostic --timing-only --trace
QUICK=1 node docs/alpine/measure.mjs /tmp/ride-fast --diagnostic --performance --timing-only --stress
MOVIE=1 QUICK=1 node docs/alpine/measure.mjs /tmp/ride-shots --diagnostic
node docs/alpine/stats.mjs docs/alpine/fixed docs/alpine/prototype/full docs/alpine/prototype/performance
```

The original comparison frames came from an instrumented production build of ad67b62 before runtime changes. Prototype captures precede the final shadow and shader preparation changes. Both versions use a separate fixed-step replay at 180, 8,100, 16,140 and 22,140 m after the measured window. The replay fills tiles, resets camera and cornering state, then advances from 16 m behind each mark for 50 steps of 40 ms at 8 m/s and 85 rpm. The exact station is rendered next. The JPEG captures show only the WebGL canvas. Rider pedalling phase, birds and wind may differ. The movie joins 75 frames per station, encoded at 25 FPS and scaled to 1600 px wide. Do not infer frame rate from it.

**Release boundary.** Repeat alternating old/new runs on a second hardware class, capture live weather and a real trainer, inspect the hairpins at speed, and run a 45-minute memory and frame-pacing soak before rollout. Budget startup decode and shader warm-up separately. Check distant crown transitions and the join between local terrain and the horizon from more headings. A road crossing over another road still needs explicit bridge or tunnel metadata. The [route-by-route rollout plan](../README.md) remains conditional on performance and visual review.

### Next passes on Stelvio

1. Reproduce the forest pacing difference across at least three alternating runs. Measure the frames around 5 m plant updates, tile completion and shadow submission. Compare rolling instance uploads with the current full batch updates. Hold the view, lighting and resolution constant.
2. Extend the existing OSM bake with surveyed road width, lane markings, bridge and tunnel intervals, side roads and mapped watercourses where available. Prioritise the Prato street edge and the valley floor in the forest. Check their positions against the unmodified route chainage before drawing geometry. Retain the current surface where evidence is missing.
3. Use ground-level references at numbered bends and the summit to check parapet transitions, building silhouettes, tree cover and snow. The current mountain faces can still look smooth at middle distance and the village lacks sidewalks and intersecting roads. Keep any landmark assets in local route packages.
4. After the pacing and geographic checks pass, test a second Alpine preset with the same renderer and a separate data file. Expand the offline script to select WorldCover tiles from route bounds and check for missing data before tackling routes spanning several tiles. Keep the existing fallback for imported tracks and unconverted presets.
