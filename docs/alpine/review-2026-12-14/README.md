# Stelvio review, 14 December 2026

Reviewed the shared working directory, implementation reports and fresh production-renderer captures around 18:35–18:37 CET. The linked Claude session transcript was unavailable through the connected tools. This review therefore assesses the files and observed application state. No application code was changed. The other session corrected a garden test during this review.

## Current views

Fixed daylight, performance mode, 2880 × 1694 drawing buffer, existing rider camera. Captures are resized to 1280 pixels here. The rendering harness also ran timing probes, but its process overlapped verification work. Its timings are excluded from this review.

| View | Capture |
| --- | --- |
| Prato, 0.18 km | ![Prato](180.jpg) |
| Forest, 8.10 km | ![Forest](8100.jpg) |
| Treeline, 16.14 km | ![Treeline](16140.jpg) |
| High road, 22.14 km | ![High road](22140.jpg) |

The forest has more depth and variation, with radial foliage sprays, trunks, ferns, clearings and ground contact. The village has textured plaster and timber, sills, surrounds, stone bases, balconies, roof edges and planting. Broad mountain faces remain smooth, and repeated foliage and terrain grain remain visible. The high road benefits from outcrops but still needs a more convincing relationship between cliffs, fractured rock and scree. These are visual judgments from the captured views.

## Ten-step development phase

| Step | Current state | Remaining acceptance work |
| --- | --- | --- |
| 1. Fresh performance baseline | Implemented, with reports for successive passes | Repeat on the current garden build with controlled thermal state and background work |
| 2. Vegetation, culling and shadows | Implemented spatial placement, conservative rear rejection and bounded shadow submission | Stable 60 FPS and dependable tail latency remain outstanding |
| 3. Mountain resolution and silhouettes | Implemented 90 m central ridge mesh and measured crest offsets | Better nearby geological shapes and source-resolution assessment |
| 4. Geology and rock formations | Implemented jointed outcrops, scree and mineral textures | Surface relief, less repeated shapes and convincing steep cuttings |
| 5. Near tree assets | Implemented trunks, branches and spatially distributed foliage cards | More natural silhouette variation and less visible card construction |
| 6. Tree transitions | Implemented a gradual, tree-local dissolve over 20 m | Remaining larch colour mismatch and motion checks at several speeds |
| 7. Forest composition | Implemented age groups, glades, understory and fallen timber | Art tuning for density, gaps and elevation transitions |
| 8. Light, contact and atmosphere | Implemented soft contact patches and distance-related desaturation and haze | Consistency in weather, low sun, shadow motion and exposure |
| 9. Scalable quality | Partial, standard and full-resolution performance modes | Hardware-specific budgets and useful additional controls if profiling justifies them |
| 10. Complete route validation | Partial, four-station captures, short replays, geometry tests and prior accelerated route sweeps | Sustained sessions, memory plateau, repeated paired timings, input response and demanding motion scenarios |

Stages 1 and 2 of the original project have reports, references and a concept. Stages 3 and 4 have a working Stelvio prototype and reusable systems. Stage 5 remains incomplete because performance targets and long-session stability have not been established. Screenshots, motion clips and architectural notes exist. A current, consolidated acceptance report and rollout decision remain open.

## Geographic authenticity

The existing route data, distance and physics are retained. Elevation rasters, land-cover layers and OSM building footprints provide geographic structure. Tree age, glades, masonry, gardens and individual rocks are procedural interpretations. Building appearance and generated garden plots have not been matched to a street-level survey. They must not be described as exact reconstructions.

The original plan mentioned water, bridges, tunnels, landmarks and farms as possible environments. No general near-world river, waterfall, bridge or tunnel system was found. Implement these where actual route data supports them. Source coverage and placement should precede extra scenery. Broader rollout remains appropriately restricted to Stelvio.

## Performance evidence

The latest documented full benchmark is the building pass, before gardens, on Intel Iris Plus 645 at 2880 × 1694 in performance mode. It records 45.6 / 42.2 / 47.3 / 44.8 FPS at the four stations. See the [building report](../buildings/README.md). These are historical short samples, not a new benchmark of the reviewed code. The required 60 FPS and 16.67 ms frame budget are unmet on that device.

The paired building experiment measured approximately 0.9 ms of additional dressing cost in Prato. The [depth report](../depth/README.md) measured about 0.5 ms for near crowns in performance mode and about 1.9 ms in standard mode. Its full-feature paired comparison disables several features at runtime and approximates the previous build. These figures are useful diagnostics, not proof of no regression across the route. Garden cost remains unmeasured in those reports. Thermal explanations for run-to-run variation remain hypotheses.

## Next priorities

1. Finish validating the garden changes, update the building report and checkpoint the current work. The environment changes remain uncommitted in this checkout.
2. Establish repeated, serial, controlled benchmarks of the current code, concentrating on Prato and the forest. Prioritize pacing and resource stability before adding more rendering work.
3. Improve mountain faces, close geology and vegetation variation within a measured budget. Keep the actual Stelvio geography as the constraint when comparing with the generated concept.
4. Add authentic route landmarks and infrastructure where supported by source data, then perform extended validation before expanding to another route.

## Fresh verification

TypeScript checking passed. All 403 unit tests passed on the repeat using one worker and a 30-second per-test timeout. Both Electron application tests passed on their repeat. The initial default unit run had a five-second settlement timeout and a garden lookup assertion that the other session corrected to use a positional tolerance. The initial demo smoke test also missed its frame-count threshold while rendering work was active. These first-run failures remain relevant to the fragility of the test conditions. The repeat results do not establish a stable 60 FPS ride or trainer hardware compatibility.
