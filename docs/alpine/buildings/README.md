# Stelvio • Village buildings

[Compare before and after at three views in Prato](index.html) · [Previous pass: depth and near trees](../depth/README.md)

Use the same settings as before: **Free ride → Passo dello Stelvio**, **Settings → Stelvio performance mode** on, **Live time and weather** off. Prato is the first 600 m of the climb.

## What changed

All of this applies to routes with a local landscape (Stelvio). Other routes keep the plain houses; a test checks that.

**Surfaces.** Walls, roofs and timber now carry a texture, measured in metres on each surface, so a plank or a stone is the same size on every house:
- plaster with soft blotches and rain streaks, darker at the foot of the wall where it splashes
- vertical boards on timber floors, barns and gables
- rubble stone on the base, set 6 cm proud of the wall with a ledge on top
- shingles on brown roofs and slate plates on grey ones
- sawn balcony boards with cut-outs
- geraniums
- packed gravel

The eight textures are generated at start-up (no image files) and stored as layers of one array texture, so the GPU repeats them and filters them itself.

**Windows.** Every window gets a sloped stone sill. About two in three houses also get a painted surround around each window and door, a shade lighter or darker than the plaster, and painted quoins (alternating long and short corner stones) that wrap around each corner, stopping below a timber upper floor.

**Balconies.** Two-storey houses (most chalets, a third of the others) get a wooden balcony across one or both gables on each upper floor. Each has a slab, fascia, soffit, three-sided sawn railing and, on three in four, a box of geraniums.

**Roofs.** Each roof has a 17 cm edge: a fascia along the eaves, a boarded underside to the overhang and verge boards up the gables. Four in five houses get a plastered chimney with a dark cap.

**Ground.** A 90 cm strip of packed gravel runs around each house, darker against the wall and narrowed where the road is close.

All choices are seeded by the building, so every ride shows the same village.

## Performance

Performance mode, 2880 × 1694, Intel Iris Plus 645.

**Paired comparison (the reliable figure).** [ab.mjs](../ab.mjs) rides Prato from 20 m at 10 m/s in one session. It swaps between the dressed buildings, the same buildings without this pass's dressing, and no buildings, seven times each ([raw](ab-performance.txt)):

| | Mean frame | vs. no buildings |
|---|---:|---:|
| Dressed (this pass) | 22.44 ms | +4.2 ms |
| Plain (before this pass) | 21.54 ms | +3.3 ms |
| No buildings | 18.25 ms | |

So the dressing costs about **0.9 ms** per frame in Prato (median per round 0.8 ms). Away from villages it costs nothing.

The first working version cost about 3.5 ms. Two changes brought it down:
- **Textures.** The surface textures first sat in one 2D atlas read with explicit gradients (`textureGrad`), which is slow on this GPU. An array texture with hardware repeat costs nothing measurable (24.39 vs 24.52 ms with patterns switched off).
- **Fine dressing.** Quoins, surrounds, sills and gravel aprons were 156 k of the 185 k triangles this pass adds along the route. They now sit in a second mesh per 200 m chunk. That mesh is drawn only within 300 m of the chunk's centre (sills and quoins are under a pixel or two beyond that) and casts no shadows. The sill went from two faces to one sloped face (−31 k triangles). Together these saved about 1.1 ms.

**Full benchmark.** The [final](final/) run measured 45.6 / 42.2 / 47.3 / 44.8 FPS at the four stations. The depth pass measured 52.3 / 42.9 / 48.0 / 44.2. Only Prato (km 0) should differ; the other three are within the usual session noise. Prato's drop is larger than the paired 0.9 ms predicts, but that run came after about two hours of benchmarking. As before, separate sessions of identical code vary by 2–3 ms.

The plain buildings themselves cost about 3.3 ms in Prato, before this pass. They are drawn out to 600 m and all cast shadows. That's the next place to look if Prato needs to be faster.

## Validation

- 402 unit tests, both Electron ride tests and TypeScript checks pass.
- **Mapped route:** the Stelvio settlement test now also checks that every building chunk carries surface patterns, and that plaster, boards, stone, railing, gravel and a roof covering all occur.
- **Other routes:** a new test checks that buildings outside a local landscape have no patterns or dressing.

## Compared with the reference photographs

The [Trafoi church](../photos/Trafoi_01.jpg) and [Prato from above](../photos/Prad_01.jpg) show the intended features: pale lime plaster, painted corner pilasters and window surrounds, a grey stone base, timber upper floors and dark roofs. The simulator now draws each of these.

What's still missing compared with the photographs:
- **Surroundings.** Real houses stand in gardens with fences, fruit trees and hedges; ours stand on bare meadow with a gravel strip.
- **Shape.** Every house is still a box with a gable or hip roof. There are no dormers, arcades, bay windows or attached barns, and no church tower with an onion dome.
- **Wall art.** No painted window decoration (Lüftlmalerei) or sundials.
- **Interiors.** Windows are a painted texture, so they show no reflection or depth at grazing angles.
