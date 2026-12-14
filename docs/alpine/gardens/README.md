# Stelvio • Gardens

[Compare before and after at three views in Prato](index.html) · [Previous pass: village buildings](../buildings/README.md)

Use the same settings as before: **Free ride → Passo dello Stelvio**, **Settings → Stelvio performance mode** on, **Live time and weather** off. Prato is the first 600 m of the climb.

## What changed

All of this applies only to routes with a local landscape (Stelvio).

**Lawns.** The land-cover map marks village ground as "built", which used to be painted the grey-brown of a yard. Below 1,750 m it is now mown lawn, broken by irregular gravel yards. The lawn fades out by 2,000 m, so the hotels and car parks at the pass keep their grey ground.

**Gardens.** Four in five houses, and about a third of the larger buildings, get a garden ([gardens.ts](../../../src/world/gardens.ts)). It sits on the side of the house facing away from the road where there is room, otherwise on the next-best side. It runs out 4.5–14 m from the wall and reaches 0.8–3.4 m beyond the house on each side. A garden is placed only where it:
- stays 2.5 m clear of the road edge
- stays 1.2 m clear of every other building
- doesn't overlap a neighbour's garden
- sits on ground that falls less than 3 m across it

Along the Stelvio route, 201 of the 603 buildings get one.

**What a garden contains:**
- **Fences:** 6.5 km in total, around the open sides and along the wall line beyond the house. Each garden gets one of two kinds:
  - rail fences: posts every 2 m and two rails (116 gardens)
  - picket fences: two rails and pointed pales every 21 cm (85 gardens)

  Each garden has a 1.2 m gate in one side. Fences follow the ground from post to post.
- **Fruit trees:** 372 in total, one to four per garden on plots at least 6 m deep. They are kept apart from each other and from the house, the fence and the bed. They are drawn by the forest, so they sway in the wind and cast shadows. Near the rider they gain the same 3D crowns and ground shading as the forest trees. They are smaller, rounder and brighter than wild broadleaf trees.
- **Hedges:** a quarter of the gardens (50) have a hedge instead of a fence along the far side, planted as a row of shrubs.
- **Vegetable beds:** 74, in the larger gardens: dark soil with three rows of lettuce and kale, parallel to the house.

Fences and beds are part of the houses' fine detail: drawn within 300 m, casting no shadows. Herds of animals are kept out of the gardens.

## Performance

Performance mode, 2880 × 1694, Intel Iris Plus 645.

**Paired comparison.** [ab.mjs](../ab.mjs) rides Prato from 20 m at 10 m/s in one session. It alternates between the buildings with and without gardens (fences, beds and the planted trees and hedges all removed), six times each ([raw](ab-performance.txt)):

| | Mean frame |
|---|---:|
| With gardens | 19.87 ms |
| Without gardens | 19.90 ms |
| No buildings | 16.82 ms |

No measurable cost.

**Full benchmark.** The [final](final/) run, on a cool machine, measured 52.0 / 40.3 / 49.8 / 54.1 FPS at the four stations:
- **Prato (52.0):** back to the 52.3 measured before the building pass. That supports the earlier reading that the building pass's 45.6 was mostly the machine's heat.
- **Forest at km 8.0 (40.3):** lower because of a few long frames. Its median frame (23.7 ms) is unchanged from the previous passes.

**Load time.** Building the village is a one-off cost when the ride starts. Planning the gardens takes about 90 ms. The fences first added 530 ms, so I made two changes:
- fences now read the ground height once per post instead of three times per pale
- house geometry now converts each colour from sRGB once instead of at every vertex

All Stelvio buildings and gardens now build in 0.87 s, against 0.79 s for the buildings alone before this pass.

## Validation

- 403 unit tests, both Electron ride tests and TypeScript checks pass.
- **New gardens test:** on Stelvio there are more than 40 gardens. Points inside each garden are checked against the road, against every building and against the other gardens. Every fruit tree stands inside its own garden, every garden has a gate, and hedges and vegetable beds both occur. The forest draws every planted tree and hedge within 90 m of the rider at the position the garden gave it.

## What remains

- **Gardens out of sight.** Most gardens are behind the houses, as intended, so from the road the clearest change is the lawn.
- **No other garden features.** There are no flowerbeds along the walls, washing lines, woodpiles, benches or garden sheds.
- **No fences or walls in the open countryside.** The meadows, and the stone wall in the [Trafoi photograph](../photos/Trafoi_01.jpg), are still missing.
- **Even lawn colour.** The lawn is the same green in every village; the real ones range from dry yellow to fresh green.
