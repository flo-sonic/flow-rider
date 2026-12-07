<h1 align="center">Spinroad</h1>

<p align="center">
  <b>Indoor cycling on real mountain roads.</b><br>
  Pair a smart trainer and climb the Stelvio, Alpe d'Huez or Sa Calobra, rebuilt in 3D from<br>
  OpenStreetMap and terrain data. A desktop app for macOS, with a browser demo that needs no hardware.
</p>

<p align="center">
  <a href="https://flo-sonic.github.io/flow-rider/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/media/hero-dark.gif">
      <img src="docs/media/hero-light.gif" width="880" alt="Spinroad: riding Sa Calobra, racing a ghost, an ERG training and a snowy dusk on Mont Ventoux">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://flo-sonic.github.io/flow-rider/"><b>Try it in your browser</b></a>
  &nbsp;·&nbsp;
  <a href="docs/media/spinroad-demo.mp4"><b>Watch the 60 s demo</b></a>
  &nbsp;·&nbsp;
  <a href="ARCHITECTURE.md">Architecture</a>
  <br><br>
  <a href="https://github.com/flo-sonic/flow-rider/actions/workflows/ci.yml"><img src="https://github.com/flo-sonic/flow-rider/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

## What it does

**Riding**
- **Real climbs in 3D**: ten preset routes (Alpe d'Huez, Mont Ventoux, Stelvio, Tourmalet, Zoncolan,
  Sa Calobra, the Flemish bergs, Richmond Park and more), or import any GPX file or OSM relation.
- **Smart-trainer control** over Bluetooth (FTMS): resistance follows the gradient 5 s ahead,
  plus power meters, cadence sensors and heart-rate straps that reconnect on their own.
- **A speed model**: your watts, weight, position, the slope and the live wind decide your speed,
  with momentum when you stop pedalling.
- **Structured trainings**: ten interval sessions and a ramp FTP test, with ERG mode, live targets,
  5 s countdowns into every effort, and an easier/harder nudge mid-session.
- **Pace partner**: race a see-through ghost of your own past ride, or a plan for a target time.
- **Friends leaderboard**: race your friends' fastest laps on each route. Still solo, nothing is
  live: a tiny server shares ghosts and ranks them ([Friends server](#friends-server)).

**The world**
- **Live sun and weather** at the route's real location: dusk, night, rain, snow, fog and wind.
- **Roadside detail generated from the route**: guard rails on hairpins, numbered hairpin signs,
  kilometre posts, town signs, a 35 km skyline of real terrain.
- **Race radio**: a team director calls out climbs, gaps, wind and when to eat.

**After the ride**
- **Summary** with normalized power, power curve, heart-rate zones and per-effort results.
- **FIT export and Strava upload** (OAuth; secrets kept in the macOS Keychain).
- **A 30 s portrait flyover video** of the ride, rendered on demand.
- **History, weekly goals** by distance, climbing or time, and **crash recovery**: an unfinished
  ride is saved every 30 s and offered back on the next launch.

## How it's built

Electron + React + Three.js + Web Bluetooth, in strict TypeScript. Riding runs locally and every
network call is optional; the one backend is the opt-in friends server (a Vercel function on Turso).

- **Every input goes through one `SensorSource` interface**: the physics, HUD and FIT export never
  know whether a trainer or the demo is riding. That's why the browser demo and the end-to-end
  test need no hardware.
- **A 60 fps ride loop** with a once-a-second control path to the trainer (a slew-limited grade
  command, since trainers don't report the grade they applied).
- **A world that streams**: the rider stays at the origin to keep float precision, terrain builds
  within a 4 ms per-frame budget, and the far skyline is drawn in its own depth pass.
- **A hand-written FIT encoder**, checked against an independent decoder.
- **Tests**: 270+ unit tests on the pure modules (BLE parsers, physics, routes, FIT, training,
  radio), a Playwright end-to-end test of a demo ride in the real Electron app, and CI on macOS
  for every pull request.

[ARCHITECTURE.md](ARCHITECTURE.md) has the data-flow diagram and the design decisions behind it.

## Browser demo

`npx vite build` produces a static site (`dist/`) that runs the same renderer without Electron.
GitHub Pages publishes it from `main` (`.github/workflows/pages.yml`). Demo rides, trainings,
the 3D world and the summary all work; settings and history stay in the browser's storage. In
Chrome you can also try pairing a trainer over Web Bluetooth. Strava upload, saving files, and
the race radio's macOS voices need the desktop app.

## Run

```bash
npm install
npm run dev        # Vite + Electron window
npm test           # vitest: parsers, physics, routes, FIT, summary
npm run typecheck
npm run e2e        # Playwright drives the Electron app through a demo ride
npx vite build     # the web demo alone (dist/, any static host)
npm run build      # vite build + electron-builder (.dmg in release/)
```

Requires Node 22.12+ and macOS 13+. Demo mode needs no hardware.

**Bluetooth in development.** `npm run dev` starts Electron through `open` (see
`scripts/dev-electron.mjs`), not as a child of your terminal: macOS would otherwise hold the
terminal responsible for Electron's Bluetooth use and kill the app on the first scan. The first
time you pair, macOS asks whether **Electron** may use Bluetooth (the packaged app asks for
**Spinroad**). If you declined, re-enable it in System Settings → Privacy & Security → Bluetooth.
If `npm run dev` reports that Electron failed to install, run `node node_modules/electron/install.js`.

## Riding

1. **First launch**: a short setup (weight and units, pair your trainer, optionally Strava). Every
   step can be skipped.
2. **Home**: **Free ride** on top, **Training** below. Pick a route (six climbs, the Flemish Ardennes'
   cobbled bergs, a flat road, a rolling road and the Richmond Park lap, or your own via **Import a route…**: a GPX file or an OSM relation ID; imported
   routes are kept and can be removed from their panel). The panel on the right shows the
   profile, an estimated time at 2.5 W/kg and whether your trainer is ready. Paired devices are remembered and reconnect on
   their own; the chips in the header show their status and open the **Devices** panel. With
   no trainer connected, **Start demo ride** uses simulated power (scripted intervals, or
   interactive: ↑/↓ = ±10 W, Shift = ±50 W).
   **Training** offers ten interval trainings (2 × 20 threshold, 4 × 5 VO2max, over-unders,
   sprints, …) with targets at your FTP (Settings), plus a **Ramp FTP Test** (1-minute steps,
   +6 % FTP each; your FTP is 75 % of your best minute; the result is saved with the ride in History, and
   one click on the summary or in History makes it your FTP).
   Pick one, then a route. In **ERG mode** (default, `E` toggles in the ride) the trainer holds
   each target power; all-out sprints and ERG off ride the road's gradient. During a training,
   `-` / `+` make every target 5 % easier / harder and `N` skips to the next step (in the ramp
   test: ends the test). The summary and History show each effort's target against what you rode.
   Past the top of a route you start again at the bottom; the ride ends when you end it.
   **Pace partner** (free rides): race a see-through **ghost** of one of your past rides on the
   same route (ridden after this feature; each ride keeps its distance every 5 s of moving time),
   or set a **target time** for one lap. The plan solves the speed model for a power that rises on
   the steep parts and eases on flats and descents (±3 % per 1 % of gradient, 60–120 % of the
   base), shows the target power at each point on the HUD, and a ghost rides the plan.
   **Friends** (after joining a friends server in Settings): the route's leaderboard, fastest lap
   per rider; pick a row to race that rider's ghost.
3. **Ride**: the clock starts with your first pedal stroke and pauses itself when you stop.
   Move the mouse for on-screen controls, or use `Space` pause · `Esc` end · `F` fullscreen ·
   `D` debug overlay (raw readings, physics, commanded grade, fps). The HUD shows W/kg, your
   power zone (from FTP), the ride's average power, calories (estimated from your work, ~1 kcal
   per kJ), the share of the route's distance and climbing done and, with a max heart rate set
   in Settings, your heart-rate zone. In a training, a 5 s countdown runs into and out of every
   effort, and each finished effort's average power is shown (as bars once there are several;
   the summary and History chart them too). The Mac's display stays awake during a ride.
4. **Summary**: totals, NP, power curve and time in heart-rate zones. Upload to Strava (title
   and description editable) or save the FIT file; nothing uploads on its own. Real rides are
   saved to **History**. **Create video** renders a 30 s portrait (1080×1920) flyover of the
   ride with your numbers as an MP4, on demand, in about half a minute. Strava's API only takes
   activity files, so add the video to the activity yourself in the Strava app.

**Live time and weather** (Settings, on by default): sky and light follow the real sun at the
route's location (dusk and a moonlit night included), and the current weather there from
Open-Meteo (route start rounded to ~1 km; no key) brings clouds, rain, snow, fog and wind. The
wind along the road (half the 10 m forecast speed, at rider height) changes your speed and is
added to the trainer's gradient as the equivalent drag. Offline or off: a clear morning, no wind.

**The world around the road.** Roadside detail is derived from the route itself: guard rails on
the outside of hairpins and tight bends, low stone walls where the ground drops away, kilometre
posts (on climbs, cyclist signs with the distance to the summit and the next kilometre's
gradient), numbered hairpin signs ("Virage 21" … "1" on Alpe d'Huez, "Tornante 48" on the
Stelvio; French or Italian from the location), a summit sign, town signs from the route's
subtitle, painted cheers on the steep parts, and grass, flowers and boulders within 20 m of the
road. Beyond the streamed terrain (700 m), a **skyline** of real terrain reaches 35 km past the
route (AWS Open Data terrain tiles, 400 m grid), drawn in its own pass behind the near world and
hazed with distance. Presets ship with it baked (`python3 scripts/gen-skyline.py`, needs
Pillow); imported routes download it once and keep it in the cache, or ride without it offline.

**Calibration.** Devices → Smart trainer → **Calibrate (spin-down)** runs an FTMS spin-down
(op `0x13`, progress from Fitness Machine Status `0x2ADA`). Offered when the trainer's feature
flags allow it; mainly useful for wheel-on trainers.

**Support.** Settings → **Copy diagnostics** copies a plain-text report (versions, settings,
device states, the last 300 events: connections, warnings, errors, messages) for bug reports.
Settings → **About, privacy and licences** lists supported devices, what goes over the network,
a health notice and third-party licences.

## Strava

Spinroad uses Strava's standard OAuth 2.0 sign-in (the same flow Zwift uses) with **your own**
Strava API application: create one at <https://www.strava.com/settings/api> (any name and
website, Authorization Callback Domain `localhost`), then enter its Client ID and Client Secret
under Settings → Strava (or in the prompt after a ride) and approve uploads in the browser.
The secret and tokens are kept in the main process, encrypted with the macOS Keychain
(`safeStorage`); access tokens refresh automatically.

Each upload is what Zwift sends: the ride's FIT file (virtual ride, GPS track, power, heart
rate, cadence, speed, elevation, lap and session totals), flagged as a trainer ride and titled
"Spinroad - <route>", with an `external_id` so the same ride cannot be uploaded twice.

## Friends server

A tiny backend for a group of friends: shared ghosts and a leaderboard per route. Still solo
riding: nothing is live. `server/app.mjs` is one Web-standard handler (`Request` → `Response`) on
libSQL: deployed as a **Vercel** function on a **Turso** database, or run locally on a SQLite file.

```bash
cd server && npm install
SPINROAD_INVITE=<code> npm start   # http://localhost:8787, database ./spinroad.db (PORT, SPINROAD_DB)
```

The app accepts plain `http` only for `localhost`; anywhere else the server must be `https`. Each
friend enters the address, a name and the invite code under Settings → Friends leaderboard.

**Deploy (Vercel + Turso, both free at this scale)**

1. Sign up at [app.turso.tech](https://app.turso.tech) and create a database `spinroad-friends`
   (empty; the server creates its tables on the first request).
2. On its page, copy the URL (`libsql://…`) as `TURSO_DATABASE_URL` and create a read-write token
   as `TURSO_AUTH_TOKEN`. (Or with the CLI: `curl -sSfL https://get.tur.so/install.sh | bash`, then
   `turso db create`, `turso db show --url`, `turso db tokens create`.)
3. On vercel.com: **Add New → Project**, import this repository, set **Root Directory** to `server`
   (Framework Preset: Other, no build command). Add the environment variables `TURSO_DATABASE_URL`,
   `TURSO_AUTH_TOKEN` and `SPINROAD_INVITE` (any code you hand to your friends), then Deploy.
4. Check `https://<project>.vercel.app/health` answers `{"ok":true}` and give friends that address.

Changing the invite code later only affects new riders. Rotating the Turso token: create a new one,
update it in Vercel, redeploy, then `turso db tokens invalidate spinroad-friends`.

- **Auth**: joining needs the invite code and returns a random 256-bit bearer token. The server
  stores only its SHA-256; the app keeps it in the main process, encrypted with the Keychain
  (`safeStorage`), like the Strava tokens. Leaving deletes the rider and all their ghosts.
- **Sync**: after each real ride with a full lap, the app offers the ride's ghost trace (distance
  every 5 s of moving time; no power, heart rate or GPS). Opening a route's leaderboard also offers
  your fastest local lap, so rides from before joining count. The server computes the lap time
  itself, rejects implausible traces (backwards, over 30 m/s), and keeps only each rider's fastest lap.
- **Routes** are keyed by their start, finish and length (`routeKey` in `src/ride/ghost.ts`), not
  their name: renames keep the leaderboard, and friends importing the same GPX share one.

| Endpoint | |
|---|---|
| `POST /v1/riders` `{name, invite}` | join; returns `{id, name, token}` |
| `GET` / `DELETE /v1/me` | who am I / leave (deletes your ghosts) |
| `PUT /v1/routes/:key/ghost` `{routeName, startedAt, trace}` | offer a lap; `{kept, lapS, bestS, rank, of}` |
| `GET /v1/routes/:key/leaderboard` | top 50, fastest first |
| `GET /v1/routes/:key/ghosts/:riderId` | a rider's ghost trace to race |

## Preset routes

`scripts/gen-elevation.py` builds `src/route/presets/*.json` once, offline (committed):
OSM ways with the climb's road `ref` (or, for routes that change roads, all paved roads routed
through `via` points; a route can be a loop) → shortest path start→finish → resample to 10 m →
elevation → `clean_profile` (median, ~200 m average, 15 % local gradient cap, 22 % on Zoncolan
and the Flemish bergs; DEM samples on hairpins are otherwise ±50 % noise). Where a terrain tile
has no data, the next-coarser zoom is used.

```bash
python3 scripts/gen-elevation.py --source terrain-tiles      # what the committed files use
OPENTOPOGRAPHY_API_KEY=... python3 scripts/gen-elevation.py  # SRTM GL1 30 m (needs rasterio)
```

| Preset | Distance | Gain | Real-world reference |
|---|---|---|---|
| Alpe d'Huez (D211) | 13.9 km | ~1110 m | 13.8 km, ~1120 m |
| Mont Ventoux from Bédoin (D974) | 21.3 km | ~1585 m | 21.5 km, ~1610 m |
| Stelvio from Prato (SS38) | 24.7 km | ~1875 m | 24.3 km, ~1840 m |
| Oosterscheldekering (N57), flat | 16.5 km | ~55 m | storm-surge barrier, sea level |
| Chiantigiana (SR222), rolling | 20.2 km | ~360 m | Grassina → Greve in Chianti |
| Sa Calobra (Ma-2141), Mallorca | 10.0 km | ~750 m | Strava "Sa Calobra": 10.2 km |
| Col du Tourmalet from Luz (D918) | 18.7 km | ~1390 m | Strava: 18.8 km, 1388 m |
| Monte Zoncolan from Ovaro | 9.8 km | ~1195 m | 10.1 km, ~1210 m, ramps over 20 % |
| Flemish Ardennes: Oude Kwaremont, Paterberg, Koppenberg | 9.0 km | ~180 m | Tour of Flanders cobbles |
| Richmond Park, anticlockwise lap | 10.9 km | ~90 m | Strava lap: 10.9 km |

Road geometry © OpenStreetMap contributors (ODbL). Elevation: AWS Open Data terrain tiles.

## Manual checks (not automated)

- **Strava upload** with a real account (OAuth consent, upload, activity page). Automated
  gates: the FIT decode round-trip and CRC tests in `tests/fit/`, and the OAuth/upload client
  against a fake Strava API in `tests/strava/`.
- **KICKR Core**: pairing, FTMS power/cadence, grade changes felt on a climb, reconnect after
  power-cycling the trainer mid-ride (30 s window). Tune the PID per `TUNING.md`.
