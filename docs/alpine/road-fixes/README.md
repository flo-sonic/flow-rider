# Stelvio road review

Electron rider camera, fixed lighting, performance mode, 8 m/s. Each pair uses the same ride distance and camera settings. The camera follows the corrected line, so its world position changes through bends.

| Distance | Before | After |
| --- | --- | --- |
| 8.193 km · uphill lettering | ![Paint cut by the grade](8193-before.jpg) | ![FORZA follows the lane](8193-after.jpg) |
| 8.246 km · rail and first apex | ![Posts ending above ground and folded shoulder](8246-before.jpg) | ![Supported rail and continuous shoulder](8246-after.jpg) |
| 8.341 km · second apex | ![Reversed inside edge](8341-before.jpg) | ![Continuous inside line](8341-after.jpg) |

The Stelvio render path opens tight apexes and separates nearby switchback legs at load time. At 2.5 m sample intervals the largest horizontal change from the previous smoothed line was 3.49 m in km 8.0–8.4 and 4.53 m across the climb. These are changes from the previous rendering, not surveyed offsets. Recorded distance, elevation samples and physics inputs stay intact. The separation step assumes an at-grade road. Review bridge and tunnel crossings before using it on another route.

The geometry tests in `tests/world/landscape.test.ts` check triangle orientation throughout the road and shoulders, spacing between nearby legs, sample heights and distances, and rail post contact on turn 48. The screenshots are visual checks. They do not measure frame pacing.
