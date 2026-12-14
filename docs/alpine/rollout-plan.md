# Scaling the Stelvio environment to all ten presets

Planning snapshot · 14 December 2026 · No runtime changes

## Decision

Keep one Three.js renderer, a small library of regional styles and one offline data package per route. Pilot Alpe d’Huez first. Then use Flanders to prove the same tools can produce convincing lowlands without carrying Alpine assumptions into the scenery. Keep Stelvio as the reference for regression testing throughout.

Success means a new route using existing capabilities can be prepared with a profile, an offline bake and review captures, without changing renderer code. A distinct landmark or a genuinely new capability such as a bridge deck can still require authored work. Imported GPX rides keep their existing fallback and are outside this preset rollout.

## Existing assets and rollout order

The repository contains ten routes, ten sets of OSM building records and ten skyline files. Only Stelvio has a landscape grid and regional colour texture. The counts below are stored records before runtime filtering. They indicate where to stress-test settlements, not the number of visible buildings. Tile IDs are calculated from the current route coordinates and generator extent including relief margins. Verify coverage against source rasters during the bake.

| Wave | Route | Building records | Expected WorldCover tiles | Main review subject |
|---|---|---:|---|---|
| Reference | Stelvio | 698 | N45E009 | Recover performance, retain the colour correction and village details |
| 1A | Alpe d’Huez | 854 | N45E003, N45E006 | All 21 turns, adjacent road levels, valley settlements, French signage and resort approach |
| 1B | Flanders | 365 | N48E003 | Cobbles and concrete on the three climbs, hedged farmland, brick villages, low horizons |
| 2 | Tourmalet | 1,132 | N42W003, N42E000 | Barèges, Pyrenean stone and slate, pasture above the woods, prime meridian seam |
| 2 | Zoncolan | 472 | N45E012 | Dense woodland on steep grades, slope clearance, verify tunnel locations and portal treatment |
| 3 | Mont Ventoux | 1,199 | N42E003 | Bédoin, forest transition, pale limestone summit without inferred Alpine snow |
| 3 | Chianti | 1,408 | N42E009 | Vineyard alignment, olive and cypress planting, Tuscan farmsteads, settlement cost |
| 3 | Richmond Park | 273 | N51W003 | Open grassland, mature broadleaf trees, verges, fences and seamless lap closure |
| 4 | Sa Calobra | 38 | N39E000 | Dry limestone cliffs, sea, parapets, stacked road at the loop crossing |
| 4 | Oosterschelde | 1,061 | N51E003 | Dry land below sea level, open water, deck clearance and repeated storm barrier spans |

These are proposed art and validation targets. Verify local details against route mapping and licensed references before building them. No new terrain tiles were downloaded for this plan.

## Work sequence

### 0 · Measure before enabling anything

1. Parameterise the route selection and station list in [measure.mjs](measure.mjs), [shots.mjs](shots.mjs) and [ab.mjs](ab.mjs). They currently select Stelvio. Derive test stations from curvature, grade, road surface transitions, buildings per visible cell, elevation and land cover. Include route-specific landmarks, start and finish. Keep the station lists fixed for comparisons.
2. Capture the current build for each route before switching it over. Compare each route with itself. Record hardware, build, seed, camera path, weather, speed, resolution, AA and shadow settings. Keep demo and flyover captures separate.
3. Investigate the [Stelvio regression](geology/README.md) using alternating runs on the same machine. Isolate regional colour blending, face detail, building trim, ground planting, shadow cost and terrain generation. Optimise the largest measured contributor first. Do not infer the cause from draw counts alone.
4. Proceed with offline tooling during profiling. Hold default enablement until the performance gate below passes. The previous four short samples averaged 49.45 → 45.13 FPS on Iris Plus 645 in Performance mode. This is a warning, not a budget for other routes.

### 1 · Make the offline bake repeatable

- Generalise [gen-landscape.py](../../scripts/gen-landscape.py) and [gen-relief.py](../../scripts/gen-relief.py) around a shared route input and projection. Remove the hardcoded route, single WorldCover source, shared cache filename, sign text, output paths and implicit 48-ring contract. Store projection, extent, grid spacing and relief bounds in the package.
- Compute required tiles from the entire sampled area including margins. Mosaic only windows that intersect it. Cache by dataset, version, zoom and tile ID. Detect missing pixels, nodata and seams. Preserve signed elevations. The present positive-height assertion would reject valid coastal terrain.
- Retain the current compressed grid and JPEG initially. Keep forest, built and bare fractions. Add optional water, cropland, grassland and scrub coverage where useful. Use OSM polygons or lines for features such as vineyards, hedges, shorelines and bridges when available. Crop classification alone cannot determine row direction or crop type.
- Use the existing preset points as read-only inputs. Never regenerate route geometry to refresh scenery. Hash the route points and relevant inputs, record schema and generator versions, provenance, licences, checksums and deterministic seed. Replace the midpoint-only compatibility check with validation against the full route. Keep existing Stelvio data readable during migration.
- Add a batch command with route selection, dry run, cache reuse, changed-input detection and a validation report. Bake into staging outside the production asset glob. Publish only validated packages. A palette-only change should reuse elevation and land-cover caches.
- Keep loading local and lazy. The current Stelvio package is roughly 2.7 MiB on disk. Nine similar packages would add about 24 MiB, a planning estimate only. A 2048² RGBA8 texture with mipmaps can occupy about 21 MiB when decoded. Load only the active environment and verify disposal on switching routes. Defer streaming or compressed GPU textures until measurements justify them.

### 2 · Separate capabilities from geography

[WorldScene.setRoute](../../src/world/WorldScene.ts) currently uses landscape presence to select lighting, cloud cover, road rounding, forest, road materials and rendering behaviour. [Landscape.ts](../../src/world/Landscape.ts) automatically discovers matching files. A file drop can therefore change the rider line and scene together.

| Layer | Responsibility |
|---|---|
| Shared renderer | Terrain tiles, shared textures, fog, material and geometry batches, instancing, visibility, shadow scheduling and disposal |
| Regional style | Stone, soil, snow response, local treeline, plant mix, architecture, road furniture and lighting defaults |
| Route package | Measured terrain and mapped objects, style selection, progress-based transitions, signed elevation, local signs, landmark anchors and preview stations |
| Release controls | Per-route approval and independent features for terrain, buildings, vegetation, road treatment, bend correction, water and structures |

Reuse the five existing building palettes in [buildings.ts](../../src/world/buildings.ts). Separate building style from geology and vegetation so a change of altitude does not automatically turn every high village Alpine. Move fixed thresholds from Forest, TerrainMesh, SkylineMesh and the relief bake into shared settings. Blend across altitude, exposure and mapped boundaries. Stable object seeds should survive changes to unrelated details.

Use the same profile resolver in rides and flyovers. Make the current 8 km Stelvio shortcut a small set of route-specific demo previews. Generalise the settings label while retaining the saved preference. Do not activate bend correction just because a colour texture exists. Keep legacy rendering available per route and support the current procedural fallback if a package is missing or incompatible.

### 3 · Produce and review the two pilots

**Alpe d’Huez** tests the shortest route to reuse. Validate the two-tile mosaic first, then enable terrain and atmosphere, vegetation, settlements and finally road features in separate measured steps. Check every numbered turn for duplicate signs, overlapping triangles, rail contact and retaining-wall clearance. Verify the village and resort at cyclist height. Preserve the existing route distance and elevation samples.

**Flanders** tests whether the design generalises. Reuse the same bake and renderer with lowland settings. Preserve every cobble and concrete interval, check hedge gaps and brick façades, and review the horizon for artificial peaks or snow. If this requires a second terrain renderer, revisit the shared settings before expanding.

Both pilots need a reference sheet with mapped locations, matching before/after rider captures, a moving pass, timing data and a tested per-route rollback. Review with the rider before committing to the remaining waves.

### 4 · Expand by shared capability

- Wave 2 reuses the mountain workflow. Validate tunnel and gallery locations separately, and keep unverified structures off. An elevation grid cannot represent both a road inside a mountain and the ground above it.
- Wave 3 shares rural and park vegetation, plot boundaries, regional building kits and exposed limestone. Keep mapped rows and fences in spatial batches. Add a small number of verified route landmarks after the general scene passes.
- Wave 4 shares water masks and structure handling. Begin a small engineering test for the Sa Calobra crossing and a barrier span early. Near-road terrain currently cuts below nearby road segments. Grade-separated roads need independent decks, supports, barriers and terrain exclusions. Use explicit water boundaries instead of the current skyline elevation shortcut, which can misclassify polders.
- Run offline generation in batches. Review and release each route independently. A failed bridge, tunnel or performance check blocks that route or capability only.

## Proposed acceptance gates

| Area | Release check |
|---|---|
| Geography | Compare mapped road, settlement, shoreline and landmark positions with source data. Review at least four distinct rider views per route plus every exceptional crossing. Label invented detail separately from mapped evidence. |
| Cycling | Identical stored route-point and surface hashes, distance, elevation, gradients, segment timing and finish. Verify trainer/demo controls, ghost alignment and flyover. Test loop closure where applicable. |
| Geometry | Sweep every 100 m and at each bend, crossing and portal. Test continuous high-speed rides through chunk boundaries separately. No new clipping, floating supports, missing tiles, severe popping or context loss. |
| Performance | Target 60 FPS and 16.67 ms on supported hardware. Compare three or more alternating baseline/candidate pairs per demanding scene after warm-up, at least 30 s each. Require no repeatable regression in mean frame time, p95 or 1% lows. Investigate differences over 3% or any new visible hitch. Repeat noisy results. Record p99, CPU/GPU timings, calls, triangles and memory. |
| Endurance | A 30-minute continuous run for each environment family, repeated switches between heavy and light routes, and start/finish tests in both quality modes. Check for rising texture or geometry counts, heap growth, shader stalls and thermal degradation. |
| Delivery | Offline start, corrupt package fallback, attribution, deterministic rebuild, before/after viewer and one-switch rollback tested. Avoid committing unapproved assets to the discovered folder. |

## Planning estimate

Allow roughly 2–3 engineer-weeks for performance work, shared tooling and controls, 1–2 for the two pilots, 2–4 for waves 2–3 and 2–4 for coastal and grade-separated structures. That is **7–13 engineer-weeks** for one experienced developer, assuming source coverage is sufficient and a limited set of authored landmarks. This is a provisional estimate, excluding custom landmark surveys, extensive source repairs and imported GPX support. Re-estimate after the two pilots using actual preparation, profiling and review time.

The first review milestone is a repeatable Alpe d’Huez bake, a validated Flanders comparison and an independent rollback for each. Keep other routes on their current renderer until they pass.
