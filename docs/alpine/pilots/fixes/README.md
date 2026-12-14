# Shared fixes after the pilot review, 14 December 2026

This step works through the six shared issues from the [step 8 review](../review/README.md). All three enabled worlds use the shared code, so Stelvio was re-captured too. Captures use Performance mode, fixed morning light and a 2880 × 1694 drawing buffer, resized here.

| # | Issue | Status |
|---|---|---|
| 1 | Cut faces between hairpin legs: stretched texture | **Fixed.** The cause was not terrain. It was the road shoulder's outer edge dropping to the ground as a vertical gravel curtain. |
| 2 | Forested valley walls render grey | **Improved.** Forest survives on steep slopes in the bake and near tiles, and gets less rock detail. Some grey remains where the walls really are steep rock. |
| 3 | Near broadleaf crowns noisy | **Partly fixed.** Edge-on streaks removed and crown widths vary. The speckled foliage texture remains. |
| 4 | Lowland houses too tall | **Fixed.** Lowland storey defaults are lower, and brick houses have no shutters. |
| 5 | One ground dressing everywhere | **Fixed for cropland.** Field patchwork near and far; wild plants only along the road edge. |
| 6 | 7 m road everywhere | **Fixed.** Width intervals per route; Flanders cobbled climbs and concrete are 3.4–4.6 m. |

## 1 · Retaining walls instead of a gravel curtain

| Before | After |
|---|---|
| ![](cut-face-before.jpg) | ![](cut-face-after.jpg) |
| ![](../review/alpe-dhuez-2300.jpg) | ![](alpe-dhuez-2300.jpg) |

**The cause.** The shoulder ribbon's outer edge followed the ground. Between stacked hairpin legs the ground lies well below the upper road. The ribbon therefore became a vertical curtain, 0.2 m outside the stone parapet, with the across-road gravel gradient stretched down it.

**The fix:**
- The shoulder now stays within 0.35 m of road level.
- Below it, a separate earth-and-rock **bank** (grass-toned in the lowlands) drops to the ground, with its texture tiled in metres.
- On mapped routes, roadside walls are now **retaining walls**. They have a 0.85 m coping and a battered face that runs down to the ground, with stone courses at the same scale on every face.
- The terrain shader also projects its ground grain from the side on steep faces, so genuine cliffs and cuttings no longer streak.

Changes are in `RoadMesh.ts`, `RoadsideMesh.ts` and `TerrainMesh.ts`.

## 2 · Forest on steep valley walls

| Relief colour before → after (Alpe d'Huez) |
|---|
| ![](relief-alpe-dhuez.jpg) |

- **Offline bake.** The relief bake (`scripts/gen-relief.py`) turned every slope steeper than about 30–45° to rock, even where WorldCover maps forest. Mapped forest now holds up to about 45° and fades out by about 56°.
- **Near tiles.** The same rule applies to near terrain: forest holds up to 60° and gives way to rock by about 72°.
- **Distant ridges.** The fractured-rock detail texture now applies at 30% strength on forest-green ground. It used to make whole forested ridges read as grey rock.
- **Distance.** Colour drains slightly less over distance: 6–47% instead of 12–57%.
- **Rebaked images.** The relief images for all three enabled worlds were rebaked. The terrain JSON files are unchanged; the regenerated copies differ only by an explicit default `coverCodes` field.

The effect is visible but moderate at the Alpe start. The Oisans walls above Bourg d'Oisans are genuinely steep and partly bare, so the remaining grey there is largely correct.

## 3 · Broadleaf crowns

| Before | After |
|---|---|
| ![](crowns-before.jpg) | ![](crowns-after.jpg) |

- **Edge-on sprays.** Near foliage sprays seen edge-on now dissolve. The test uses the triangle's true face normal, from screen-space derivatives, because the lighting normals are bent outward. These sprays were the dark streaks across crowns.
- **Crown variety.** Broadleaf crowns get a deterministic elliptical spread of up to ±12%, including garden trees. It's hash-based, so every other placement is unchanged, and it adds no draw calls.
- **Remaining.** The speckled texture of the foliage cards and the core panels is unchanged. Replacing it needs new foliage art, which is the remaining part of #3.

## 4 · Lowland houses

Lowland houses without mapped levels are now mostly one storey with living space under the 42° roof (60%), otherwise two storeys. Unmapped farm complexes get one or two storeys; buildings mapped as apartments or hotels keep three or more. Window shutters were drawn on every house, because the lowland flag only removed the sills. Shutters are now omitted on lowland brick, and every dressed house gets a stone sill. Change: `buildings.ts` (`lowRise`), `BuildingMesh.ts`. This also applies to the legacy scenery of the other lowland routes.

## 5 · Cropland

| Relief colour before → after (Flanders) |
|---|
| ![](relief-flanders.jpg) |

- **Patchwork.** Mapped cropland is now a patchwork of strip parcels with headlands. The crops are green row crops, grass ley, ripe cereal, stubble and ploughed soil.
- **One parcel layout, near and far.** The same parcel function (`src/world/fields.ts`) is used for near terrain and mirrored in the offline bake (`scripts/world_inputs.py`). A shared fixture keeps the two identical: `tests/world/field-tints.json`, checked from both TypeScript and Python.
- **Ground dressing.** Flowers and tufts now stay in a 2.5 m strip along the road where land is cropland.
- **Coverage.** About 39% of the Flanders corridor is mapped cropland and 29% grassland, so many roadside views remain pasture.

## 6 · Road widths

| Paterberg, 3.4 km | Koppenberg, 8.5 km |
|---|---|
| ![](flanders-3400.jpg) | ![](flanders-8500.jpg) |

**Configuration.** Routes can now set `roadWidthM` and `[fromM, toM, widthM]` intervals in `profiles.json`, with 15 m smooth tapers; touching intervals meet halfway.

**Flanders widths** (estimates from the race references; the OSM `width` tags could not be fetched here):

| Section | Width |
|---|---|
| Default | 5.5 m |
| Oude Kwaremont | 4.6 m |
| Paterberg | 3.6 m |
| Concrete sections | 3.4 m |
| Koppenberg | 3.4 m |

All other routes stay at 7 m.

**What follows the width:**
- **Road surface.** Texture coordinates are metric, so setts and slabs keep their size, and narrow asphalt loses its edge lines.
- **Shoulder.** It scales to 30% of the half-width, up to 1 m.
- **Roadside.** Rails, walls, signs, road paint and wild plants follow the edge. Paint spans the whole lane when the road is narrow.
- **Buildings.** They are now kept up to 1 m from the actual carriageway edge instead of a fixed 4.5 m from the centre line.
- **Rider and ghost.** Both move towards the middle on narrow lanes, keeping their 0.9 m separation.

The forest and garden clearances stay at their previous conservative distances.

## Stelvio

| 8.1 km | 16.14 km |
|---|---|
| ![](stelvio-8100.jpg) | ![](stelvio-16140.jpg) |

Stelvio is visually unchanged apart from the wider wall coping and the retaining walls where hairpin legs stack. Its asphalt mapping is mathematically identical.

## Remaining from the review

- Foliage texture art (#3) and region-specific tree species for lowlands and parks.
- Hedgerows and field boundaries from mapped data; the Overpass service was unreachable again.
- Fan paint in bends ("COURAGE" at Alpe 7.0 km) is still distorted.
- Measured road widths from OSM instead of estimates.
- Stable 60 FPS.

## Verification

- TypeScript check, **414 unit tests** and the 3 Python generator tests passed. New tests cover:
  - parcel parity between TypeScript and Python
  - the width profile and its smooth tapers
  - lowland storeys
  - the vertical bank geometry
- **All 4 end-to-end tests** passed on the production build, including both pilots' scenery, rollback and checkpoint rides.
- **Full-route sweeps:** 140 Alpe and 91 Flanders positions fully loaded, with no missing tiles and no context losses.
- **High-speed runs:** 45 s at 20 m/s on both pilots, with no missing tiles 50 m ahead.
- **Paired timing** in one session at Alpe 2.25 km (hairpins and walls in view), 4 rounds × 10 s:
  - all changes on: 21.10 ms
  - side projection off: 21.01 ms
  - banks hidden: 21.23 ms

  These differences are within run-to-run noise, so the new terrain shading and banks have no measurable cost.
- **Benchmark sample** on this build, Performance mode, Iris Plus 645:
  - Alpe d'Huez: 38.7–46.4 FPS at the five stations
  - Flanders: 42.3–54.2 FPS

  These are higher than the earlier pilot samples. That earlier run overlapped other work, so the comparison is not controlled, and I do not claim a speed-up. Neither world reaches 60 FPS.
