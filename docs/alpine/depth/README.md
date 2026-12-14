# Stelvio • Depth and near trees

[Compare before and after at four stations](index.html) · [Watch the 9-second replay](ride.mp4) · [Previous pass: terrain and woodland](../relief/README.md)

Use the same settings as before: **Free ride → Passo dello Stelvio**, **Settings → Stelvio performance mode** on, **Live time and weather** off, then **Preview forest from km 8.0**.

## What changed

**Lighting and atmosphere (step 8)**

- **Contact shading.** Each tree, rock, shrub and log within 130 m gets a soft dark patch where it meets the ground. The patch follows the slope and fades out from 95 m to 130 m. All of them are drawn in one call.
- **Aerial perspective.** Mapped routes use clearer air near the rider: the near fog is about a quarter as dense as before. The far mountain mesh now continues the haze from the edge of the local terrain (700 m), loses colour first and then fades toward the sky colour. Each ridge behind another is a step paler, and even the farthest keep a faint outline. Previously the far mesh started almost clear, so slopes a few hundred metres away looked as saturated as the meadow in front of them.

**Near trees (steps 5 and 6)**

- **3D crowns.** Trees near the rider (54 m in performance mode, 72 m in standard) now have lit foliage: two crossed panels with the painted crown, plus a tilted spray on each branch of the existing trunk-and-branch frame ([crownCards](../../../src/world/alpineGeometry.ts)). The sun lights one side and the inside of the crown is darker. The old leaf blades on the branch frames are gone; the sprays replace them.
- **Seamless transition.** Over 20 m, the painted planes dissolve out and the lit crown dissolves in, in cells of about 12 cm fixed to the tree. Nothing changes shape at a single distance, and the pattern doesn't crawl across the screen. The painted planes still cast all tree shadows.

**Forest composition (step 7)**

- **Stands.** Low-frequency noise sorts the forest into young stands (smaller, lighter trees with saplings between them) and old stands (larger, darker trees).
- **Glades.** Natural clearings open inside the forest, with extra scrub at their edges.
- **Understory.** Within 110 m of the road, ferns grow at the foot of some trees. Occasional fallen trunks lie on gentle ground.

Route distance, elevation profile, gradients and cycling physics are unchanged.

## Performance

Performance mode, 2880 × 1694, Intel Iris Plus 645.

**Paired comparison (the reliable figure).** [ab.mjs](../ab.mjs) replays km 8.0–8.4 at 10 m/s in one session, alternating between two configurations three times:

| Run | Previous pass (approximated) | This pass |
|---|---:|---:|
| 1 | 22.68 ms | 23.07 ms |
| 2 | 23.40 ms | 22.91 ms |

"Previous" turns off the near crowns, contact patches, stands, glades and understory at runtime. The difference is within ±0.5 ms. Per feature, on km 8.0–8.1:
- **Near crowns:** about 0.5 ms in performance mode, 1.9 ms in standard mode (43.8 → 45.7 ms).
- **Contact patches:** no measurable cost.

Before settling on this design, I measured three panels per crown plus an upright spray on every branch. That cost 2–4 ms, so I removed both.

**Full benchmark.** The [final](final/) run measured 52.3 / 42.9 / 48.0 / 44.2 FPS at the four stations and 43.2 FPS on the stress replay. This morning's runs of the previous pass measured 50.7 / 48.8 / 52.1 / 47.8 and 49.4. However, the paired runs show no such gap. By this point the laptop had been benchmarking for over an hour, and separate runs of identical code varied by up to 3 ms per frame. I think most of the gap is the machine's heat, not the new scene. Confirming that needs a rerun on a cool machine.

## Validation

- 401 unit tests, both Electron ride tests and TypeScript checks pass.
- **Contact patches test:** each patch lies on the ground surface, faces up the slope and stays inside the contact range.
- **Near crowns:** the existing forest test now also checks that they use exactly the trees' own transforms and cast no shadows.
- **Unchanged:** the tree-tracking test across the old 74–110 m switch still passes.

## What remains

- **60 FPS** is still not reached in performance mode (about 43–52 FPS depending on station and machine state).
- **Standard mode** remains around 22 FPS.
- **Near crown colour** is close to, but not identical to, the painted crowns. Larches in the crossfade band can look slightly paler for a moment.
- **Rock faces** still have no surface relief up close.
- **Open slopes beyond the forest radius** (about 400 m) stay grass-green where the land-cover data shows no forest. That's geographically correct, but brighter than the concept.
