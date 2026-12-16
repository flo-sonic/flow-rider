# Pull request integration validation

This change was applied to main `f2c66b6` in an isolated checkout on 2026-12-16.
The current main rider, HUD, pause map and cornering work are retained. The
separate pending rider-realism PR is not part of this environment change.

Fresh checks: clean `npm ci`; TypeScript passes; default `npm test` passes 433
tests across 61 files. All original source route files match main byte for byte,
and Richmond's bundled package matches its recorded output checksums.

The preceding acceptance, hardening and rollout captures are historical results
from before integration onto this main revision. They include the rider visible
in that working tree. They do not establish frame-rate parity for the current
combined revision. No new performance improvement or stable 60 FPS is claimed.

The first cold-install smoke run exceeded the general demo test's five-second
canvas startup wait while assets were loading. The general check now waits up
to 30 seconds for the canvas and the loading progress bar to finish, matching
the route checks' startup allowance. Its ride clock, FPS, controls, screenshot
and summary assertions remain in place. This changes test synchronization,
not application loading or rendering quality.

The final full Electron smoke rerun passed all five tests (1.2 minutes), including
all four upgraded routes. See `e2e.log`. No application rendering setting or
ride-clock/FPS assertion was relaxed.
