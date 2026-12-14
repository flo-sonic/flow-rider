# Shared environment foundation

Implemented the shared configuration, geographical generation and regional profile work from steps 2–4 of the rollout. Performance recovery from step 1 remains under investigation. Stelvio is the only enabled route. Other presets keep their current rendering until their packages and presentation have been reviewed.

## Runtime

`src/world/environment/profiles.json` provides per-route enablement and independent controls for road treatment, bend correction, vegetation, building detail and atmosphere. Terrain is the prerequisite for the mapped path. `Environment.ts` resolves profiles for the loader, terrain, vegetation, buildings and scene setup. The loader is shared by rides and flyovers. Alpe, Pyrenean, Mediterranean, limestone, lowland and English settings control climate ranges, exposed stone, near-ground colour, forest cutoff and tree selection. Stelvio's current palette and distribution thresholds are retained.

These profiles use the existing vegetation and architecture assets. Olive, cypress and coastal pine geometry, vineyard rows, detailed water boundaries, tunnels and bridge decks are future capabilities. Existing generic broadleaf trees provide an initial approximation in warm climates. A regional profile still requires visual review on a route before enablement.

Landscape schema 2 records route ID, full-route SHA-256, source labels, generator version and explicit relief bounds. The fingerprint includes the default elevation smoothing used by RouteBuilder and loop closure. A matching midpoint alone no longer admits an incompatible schema 2 package. Schema 1 files remain supported. The upgraded Stelvio payload and image are byte-identical to their previous versions. The package metadata has changed.

## Offline generation

Use the Python environment that contains NumPy, Pillow and rasterio. Generation reads the existing route points. It writes staging by default and leaves source route JSON untouched.

```sh
python3 scripts/gen-world.py --all --dry-run
python3 scripts/gen-world.py --route alpe-dhuez flanders
python3 scripts/gen-world.py --route stelvio --output-dir /tmp/stelvio-package
python3 scripts/gen-world.py --route alpe-dhuez --publish
```

The last command installs a staged package into the discovered asset directory. Enable the route in `profiles.json` after reviewing it. Existing Stelvio was migrated to schema 2 as part of this work. No other world is enabled.

The batch generator tracks hashes of source routes, regional configuration, generator scripts and both output files. Unchanged packages reuse their outputs. Changing a generator or configuration invalidates the package. `--force` rebuilds it. JSON and JPEG are installed through temporary files. Land-cover sources are keyed by dataset and tile name. The old Stelvio cache is reused. Nine land-cover samples around every terrain position are assembled across source tile boundaries. Missing data fails the bake. Signed heights are preserved for coastal terrain. Dry run reports coverage including the distant relief core.

Per-route manifests are stored beside staged outputs. Downloaded source tiles and staged packages use the ignored scripts cache by default. Keep the existing source attribution and licence documentation when distributing generated data. The loader fetches only the selected landscape and releases its textures when the ride is disposed.

## Validation and performance

The full route fingerprints were compared between Python and TypeScript for all ten presets. Source-boundary tests use synthetic rasters around the prime meridian and verify all nine samples, including negative longitudes. A full Stelvio rebake reproduced the current compressed terrain payload and JPEG exactly. A second invocation reused cached outputs.

A CPU colour-sampling experiment was rejected. In three alternating upper-route pairs it averaged 23.88 ms versus 22.50 ms for the existing vertex shader. These short runs were affected by changing background load. The production implementation retains GPU colour sampling and avoids the extra decoded image buffer.

A second experiment applied the daylight spotlight shortcut to distant mountains. Alternating timing did not establish a reliable benefit, so this change was also removed. The production renderer retains its original shader work. No resolution, shadow resolution or visibility reduction was used.

The 60 FPS target and recovery of the earlier roughly 9% regression have not been established. Longer alternating profiles on a quiet machine are needed before broader default enablement. Source generation and shared configuration can proceed independently.

## Next milestone

Review the staged Alpe d’Huez environment in the simulator, then prepare Flanders. Match the same rider positions and lighting, test surface intervals and all exceptional bends or structures, and profile each scene before enabling it. This remains the next implementation phase in [the rollout plan](../rollout-plan.md).

The Alpe d’Huez package was generated into staging, including its relief image across two WorldCover source tiles. Its decoded payload length and monotonic grid axes passed validation. It has not been enabled or visually reviewed in the simulator. The ten-route dry run is included with this report.

The rejected spotlight trial can be reproduced without editing application sources. The harness injects it into a disposable build.

```sh
CONFIGS="$(cat docs/alpine/foundation/spotlight-config.json)" FROM=16100 ROUNDS=3 DURATION=10 node docs/alpine/foundation/spotlight-ab.mjs --diagnostic --performance
```

Final verification passed 407 unit tests across 55 files, two source-boundary tests and both end-to-end ride tests. The final rider captures are in `views/` at 0.18, 8.10, 13.224, 16.14 and 22.14 km. These verify retained presentation after extraction, and do not establish a performance improvement. Both rejected experiment timing logs are included.
