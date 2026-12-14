# Pilot review against the visual target, 14 December 2026

Step 8 of the [rollout plan](../../rollout-plan.md): Alpe d'Huez and Flanders, compared with the original [concept image](concept.jpg) at cyclist height. The captures are the final pilot captures from [validation](../validation.md): Performance mode, fixed morning light, 2880 × 1694, resized here to 1280 px. The before/after pages remain at [Alpe d'Huez](../alpe-dhuez/compare.html) and [Flanders](../flanders/compare.html).

The concept is an Alpine scene. For Alpe d'Huez it is both the subject and the quality bar. For Flanders it is only the quality bar: light, depth, vegetation richness and a believable road. The subject there is the Flemish Ardennes: narrow cobbled lanes, brick farmhouses, hedges, pasture and woodland.

## Verdict

Both worlds are a clear step up from their legacy scenes: real valley shapes, mapped land cover, textured buildings and far less geometry. **Neither is yet close to the concept.** Alpe d'Huez is closer. Its 10.7 km view of open pasture, mixed conifers and Huez on the slope is the best frame in either pilot. Flanders reads as a generic green suburb more than the Ronde. The causes are mostly shared systems, not route data. Rolling out more worlds now would copy them into Tourmalet, Zoncolan and the rest.

**Recommendation:** do not start wave 2 yet. Fix the six shared issues below (estimated 4–7 days), re-capture both pilots, then decide. The performance gate (60 FPS) also remains unmet: 29–46 FPS on the Iris Plus 645.

## Scorecard

| Concept quality | Alpe d'Huez | Flanders |
|---|---|---|
| Light: warm low sun, soft long shadows, dappled shade on the road | Partial: neutral noon light; trees rarely shade the road | Partial: flat noon light, no shade on the road |
| Depth: layered ridges fading to blue, distant snow | Partial: good layering, but forested valley walls render grey | Partial: hard, clean horizon with little haze |
| Vegetation: dense natural forest masses, individual tree silhouettes | Far: near broadleaf crowns noisy and cloned; lower hairpins lack forest | Far: identical lollipop trees in rows; no hedgerows or woodland lanes |
| Ground: varied meadow with flowers, gravel shoulder | Partial: good shoulder; meadow dressing uniform | Far: one dressing everywhere, including cropland |
| Road and structures: crisp asphalt, stone retaining wall | Partial: asphalt and parapets good; cut faces and road text broken | Far → Partial after fix: cobbles were stretched (fixed below); lanes far too wide |
| Settlements | Partial: plausible footprints, repetitive grey blocks | Partial: brick reads right; 2–3 full storeys make farmhouses look like flats |

## Alpe d'Huez

| | |
|---|---|
| ![Bourg d'Oisans, 0.18 km](alpe-dhuez-180.jpg) | ![Lower hairpins, 2.3 km](alpe-dhuez-2300.jpg) |
| **0.18 km, Bourg d'Oisans.** Mapped village layout and valley shape. Valley walls grey, although the baked land cover is mostly forest there. Repeated identical grey blocks. | **2.3 km, lower hairpins.** Stone parapet matches the concept. The face between hairpin legs is a stretched texture with no plants or rock (see crop). |
| ![7.0 km](alpe-dhuez-7000.jpg) | ![10.7 km](alpe-dhuez-10700.jpg) |
| **7.0 km.** Same cut-face problem under the upper wall. "COURAGE" paint is distorted and hard to read in the bend. | **10.7 km, towards Huez.** Closest to the concept: open pasture, mixed conifers and larches, mapped houses on the slope. |
| ![13.2 km](alpe-dhuez-13200.jpg) | ![Cut face crop](alpe-2300-cut-face.jpg) |
| **13.2 km, resort.** Credible scale. Dark blotches on the grass slope; a resort reads as a few plain boxes. | **Crop, 2.3 km.** The terrain under the upper road is textured top-down, so steep faces show vertical streaks. |

![Broadleaf crown crop, 0.18 km](alpe-180-crown.jpg)

*Crop at 0.18 km: near broadleaf crowns break up into square, noisy holes, and a garden tree stands in front of the door.*

## Flanders

| | |
|---|---|
| ![Kluisbergen, 0.18 km](flanders-180.jpg) | ![Oude Kwaremont, 1.7 km](flanders-1700.jpg) |
| **0.18 km.** Flat land and open sky are right. Fields are rough meadow with alpine flowers. Trees are identical and evenly spaced. | **1.7 km, Oude Kwaremont.** Brick works. The houses get 2–3 full storeys plus a 42° roof, and green shutters. The cobbles were stretched (fixed below). |
| ![Concrete, 4.3 km (fixed)](flanders-4300-fixed.jpg) | ![7.0 km](flanders-7000.jpg) |
| **4.3 km, concrete (after fix).** Slab joints now every 4 m. No ditches, hedges or field edges. | **7.0 km.** Gentle Ardennes relief is visible. Still a single meadow treatment to the horizon. |

**Koppenberg, 8.5 km: legacy, pilot as captured, pilot after the fix made during this review.** The real climb is a narrow sunken lane under trees. The pilot puts a 7 m road between three-storey blocks.

| Legacy | Pilot (captured) | Pilot (fixed in review) |
|---|---|---|
| ![](flanders-8500-legacy.jpg) | ![](flanders-8500.jpg) | ![](flanders-8500-fixed.jpg) |

## Fixed during this review

**Cobbles and concrete were stretched 4× along the road on mapped routes** (a regression from step 7). On mapped routes the road texture coordinates were rescaled from 8 m to 32 m per tile for the new asphalt. That also scaled the cobble and concrete textures, which are drawn for 8 m. Setts became 0.6–1.1 m long, and concrete joints fell every 16 m. Flanders is the first mapped route with these surfaces, so Stelvio never showed it. The road now keeps the 8 m coordinates and the asphalt texture repeats over 32 m instead. Stelvio's asphalt mapping is mathematically unchanged, as confirmed by a capture at 8.1 km. Change: `src/world/RoadMesh.ts`. Typecheck and 411 unit tests pass.

## Issues to fix before wave 2

Shared issues affect every future world. Cause status: **verified** means confirmed in code or by a test capture. **Suspected** means a likely cause that still needs a one-variable test.

| # | Issue | Where seen | Cause | Affects | Estimate |
|---|---|---|---|---|---|
| 1 | Steep cut faces: stretched texture, no plants or rock | Alpe 2.3, 7.0 km | **Verified:** terrain UVs are planar in XZ (`TerrainMesh.ts`), and the clearance cap forms long 1:1 faces between hairpin legs. | All mountain routes | 1–2 d: steep-face projection in the terrain shader, plus rock and scrub placement on cut faces. Measure GPU cost. |
| 2 | Forested valley walls render grey | Alpe 0.18, 2.3 km | **Suspected:** near tiles force rock above about 45° whatever the land cover (`TerrainMesh.ts` "Steep ground shows bare rock"). The far ridges also desaturate by 12–57% (`SkylineMesh.ts`). The baked colour map itself shows forest there. | All mountain routes | 0.5–1 d: gate slope rock by tree cover, retune desaturation per region |
| 3 | Near broadleaf crowns noisy and pixelated | Alpe 0.18, Flanders throughout | **Suspected:** alpha-dithered foliage cards at near range, one crown shape reused | Every broadleaf region | 1–2 d: smoother alpha edges and 3–4 crown variants with size and colour spread |
| 4 | Lowland houses too tall | Flanders 1.7, 8.5 km | **Verified:** with no mapped levels (356 of 365 buildings), a house over 70 m² defaults to 2–3 storeys in every region (`buildings.ts` `planBuilding`). | Flanders, Richmond, Oosterschelde, Chianti | 0.5 d: regional storey defaults (Flemish: 1–2 plus attic); drop shutters for brick |
| 5 | One ground dressing everywhere | Flanders all, Alpe 13.2 km | **Verified:** flowers and tufts vary only with forest and bare-rock cover (`GroundDetail.ts`), so cropland is dressed as meadow. Cropland gets a hay tint (`TerrainMesh.ts`), but no field pattern, edges or rows. | All lowland and park routes | 1–2 d: per-class dressing and a cropland field pattern from the existing WorldCover channel |
| 6 | Road widths: 7 m everywhere | Flanders cobbles, Alpe village | **Verified:** `ROAD_HALF_WIDTH = 3.5` is a constant. | Kwaremont, Paterberg, Koppenberg; Zoncolan and Sa Calobra later | 1 d: width per route interval (OSM `width`/`highway`, else 3–4 m for cobbled climbs) |

Route-specific polish, after the shared fixes:

- **Alpe:**
  - Readable fan paint in bends: fewer, straighter lettering runs.
  - Forest around bends 21–16.
  - Resort building variety.
  - Remove dark blotches on the upper slopes.
- **Flanders:**
  - Sunken lane with tree canopy on the Koppenberg.
  - Hedge and field edges. Mapped hedges need the Overpass fetch that failed in step 7.
  - Farm groupings and some haze on the horizon.
- **Both:** a low-sun lighting preset closer to the concept's warm, raking light. This needs measuring: longer shadows cost GPU time.

## Mapped versus invented

| Element | Alpe d'Huez | Flanders |
|---|---|---|
| Route line, distance, elevation, surfaces | Mapped (OSM, Terrarium), unchanged | Mapped, unchanged; cobble and concrete intervals intact |
| Terrain and land cover | Mapped (Terrarium ~30 m, WorldCover 10 m) | Mapped |
| Building footprints | Mapped: 854 | Mapped: 365 |
| Building heights and roofs | Invented: 0 mapped levels or heights | Invented: 9 mapped levels, 4 mapped roof shapes |
| Façade style, shutters, gardens, fences | Invented from the regional profile | Invented from the regional profile |
| Individual trees, rocks, flowers | Invented, placed inside mapped land-cover classes | Invented |
| Signs, bend numbers, road paint | Bend count mapped (21); signs and paint invented | Invented |

Invented detail should stay plausible and must not be presented as a survey. Issue 4 is where invention currently contradicts the place most visibly.

## Decision needed

1. Approve the six shared fixes as a short step before wave 2 (recommended), or accept the pilots as they are and continue.
2. Keep both pilots enabled as previews in the meantime. Rollback per route is already in place.
