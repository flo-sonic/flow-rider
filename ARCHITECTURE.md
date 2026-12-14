# Architecture

Switchback is a desktop app (Electron) whose renderer is a React + Three.js web app. Everything
runs locally, and every network call is optional (terrain tiles, OpenStreetMap for imported
routes, Open-Meteo weather, Strava). The one backend is opt-in: a small friends server (`server/`)
that shares ghosts and ranks laps per route.

```mermaid
flowchart LR
  subgraph Hardware
    T[Smart trainer<br/>FTMS]
    S[Power / cadence /<br/>HR sensors]
  end

  subgraph Renderer["Renderer (React + Three.js)"]
    direction TB
    SRC["SensorSource<br/>BLE or demo"] --> DS[(DeviceStore)]
    DS --> ENG[RideEngine<br/>rAF loop]
    RS[(RouteStore)] --> ENG
    WX[(WeatherStore)] -->|wind| ENG
    ENG -->|speed model| RIDE[(RideStore)]
    ENG -->|1 Hz samples| MB[(MetricsBuffer)]
    ENG -->|1 Hz grade / ERG| SRC
    ENG --> W[WorldScene<br/>terrain, road, rider]
    RIDE --> HUD[HUD]
    RIDE --> RADIO[Race radio<br/>director]
    MB --> SUM[Summary, FIT, history,<br/>flyover video, screenshots]
    SOC[Strava segments,<br/>friends leaderboards + ghosts]
    SUM --> BR[bridge.ts]
    RADIO --> BR
    SOC <--> BR
  end

  subgraph Main["Electron main"]
    IPC[IPC] --> FS[(userData:<br/>settings, rides,<br/>cache)]
    IPC --> STRAVA[Strava OAuth, upload,<br/>segments]
    IPC --> FRIENDS[Friends client<br/>token in Keychain]
    IPC --> TTS[Text-to-speech<br/>macOS say]
    IPC --> BT[Bluetooth<br/>device chooser]
  end

  T <-->|Web Bluetooth| SRC
  S -->|Web Bluetooth| SRC
  BR <-->|preload| IPC
  BT -.->|device list| SRC
  METEO[(Open-Meteo)] -->|HTTPS| WX
  FRIENDS <-->|HTTPS| SRV[(Friends server<br/>Vercel + Turso)]
```

## The ride loop

`RideEngine` (`src/ride/RideEngine.ts`) runs on `requestAnimationFrame`, about 60 times a second.
Each tick:

1. Reads power, cadence and heart rate from `DeviceStore`. Readings older than 5 s count as 0 W.
2. Steps the speed with momentum (`stepSpeed`: `m·dv/dt = P/v − gravity − rolling − air`),
   including the live headwind along the road.
3. Decides whether the rider is moving (`autoPause.ts`). The clock starts with the first
   pedal stroke and stops when the rider stops.
4. Advances the rider along the route and renders the world.
5. Once a second: logs a sample to `MetricsBuffer` (summary, FIT, history) and commands the
   trainer: the route's grade 5 s ahead, smoothed, or the training's target power in ERG mode.

Chromium pauses rAF while the window is hidden, so a 250 ms timer ticks the engine whenever
no frame has run; the rider keeps pedalling with the window covered.

## Layers

| Layer | Where | Responsibility |
|---|---|---|
| Sensors | `src/sensors/`, `src/ble/` | `SensorSource` interface with a BLE and a demo implementation. Pure parsers for FTMS, Cycling Power, CSC and Heart Rate. Remembered devices reconnect in the background. |
| Physics | `src/physics/` | Speed from power (Newton-Raphson on the power balance), momentum, wind, grade smoothing. |
| Route | `src/route/` | Presets baked offline, GPX import, OSM relation import, resampling, climbs and segments. |
| Ride | `src/ride/` | Engine, stores, auto-pause, summary (NP, power curve, zones), history, ghosts, pacing, crash recovery. |
| Training | `src/workout/` | Interval definitions, ERG targets, intensity nudges, results per effort, ramp FTP test. |
| World | `src/world/` | Three.js scene: road ribbon, streamed terrain, skyline, roadside objects, rider avatar, sky, weather; trees and grass bending in the real wind, birds; the real buildings along preset routes (from OpenStreetMap) in regional styles; grazing herds of the region (deer, cows, sheep). |
| Output | `src/fit/`, `src/flyover/` | FIT encoder; 15 s portrait MP4 of the ride (WebCodecs + `mp4-muxer`). |
| Race radio | `src/radio/` | The team director: what to say and when, from the route, wind, pace partner and power; spoken with the main process's text-to-speech. |
| Weather | `src/weather/` | Current weather at the route from Open-Meteo: wind for the physics, rain and cloud for the world. |
| Strava, friends | `src/strava/`, `src/friends/` | Renderer side of the integrations: connection status, Strava segments along the route, friends leaderboards and ghosts. Everything goes through the main process. |
| Settings, support | `src/settings/`, `src/support/` | Rider and app settings; an in-memory diagnostics log the rider can copy into a bug report. |
| Main process | `electron/` | Window, Bluetooth chooser, file I/O, Strava OAuth and upload, friends server client, text-to-speech. |
| Friends server | `server/` | One Web-standard handler on libSQL: a Vercel function on Turso, or a local Node server on SQLite. Invite-code sign-up, hashed bearer tokens, best lap per rider and route. |

State lives in small `zustand` stores. Modules that hold logic are pure functions over plain
data, so they're unit-tested without a browser: 40+ test files cover the parsers, physics,
routes, FIT, summary, training, radio and world placement.

## Decisions

### 1. Web Bluetooth inside Electron, not a native BLE library
One stack (TypeScript in the renderer) talks to the trainer, and the same code runs in Chrome.
The cost is that Electron has no device chooser: `main.js` intercepts `select-bluetooth-device`
and streams the device list to a React picker over IPC. On macOS the dev script starts
Electron through `open`. Otherwise macOS holds the terminal responsible for Bluetooth and
kills the app on its first scan.

### 2. Every input goes through `SensorSource`
Physics, HUD, FIT and history only read `DeviceStore`; none of them knows whether a trainer
or the demo source is active. That makes demo mode, the end-to-end test and the web demo
possible without hardware, and keeps the BLE code at the edge.

### 3. Grade control is a slew filter, not a closed loop
FTMS trainers don't report the grade they applied, so there's no measured value to close a
loop on. `PIDController` limits how fast the command changes (the "measured" value is our own
last command), aims at the grade 5 s ahead so the resistance arrives with the visual ramp,
and adds the wind's drag as equivalent grade. `TUNING.md` covers how to tune it on a trainer.

### 4. The rider stays at the origin; the world moves
Routes are tens of kilometres long, and float32 positions far from the origin make the road
and the rider jitter. The world group is translated under a rider fixed at (0, 0, 0). The
35 km skyline is drawn in its own pass with its own clipping planes, so depth precision
near the road isn't spent on mountains far away.

### 5. Streaming within a frame budget
Terrain tiles are built nearest-first within 4 ms per frame, and the road comes in 500 m
chunks. Roadside objects are placed by straight-line distance, not distance along the route:
on a climb, the hairpins above are a kilometre ahead on the road but only a hundred metres
away on the hillside you can see.

### 6. A hand-written FIT encoder, checked by an independent decoder
The FIT file is what Strava and every training tool import, so it has to be right. The
encoder (`src/fit/`) writes only the messages a virtual ride needs. Tests decode its output
with `fit-file-parser`, a separate implementation, and check the CRCs.

### 7. Local-first data, written safely
Settings, history and caches are JSON files in `userData`, written to a temp file and renamed
over the old one; a damaged history file is moved aside, never overwritten. During a ride a
snapshot is saved every 30 s, so a crash costs at most 30 s of riding (`src/ride/recovery.ts`).

### 8. Secrets stay in the main process
Strava's client secret and tokens are encrypted with the macOS Keychain (`safeStorage`) and
never reach the renderer, which only sees connection status. OAuth uses a one-shot
`127.0.0.1` callback server. The friends server token is kept the same way; the server itself
stores only its SHA-256.

### 9. Preset routes are baked offline
`scripts/gen-elevation.py` and `gen-skyline.py` turn OSM ways and terrain tiles into
committed JSON: cleaned elevation profiles (DEM noise on hairpins is otherwise ±50 %) and a
far-terrain grid. Presets work offline and load instantly; only imported routes need the
network.

## Testing

| Level | Command | What |
|---|---|---|
| Unit | `npm test` | Pure modules: parsers, physics, routes, FIT round-trip, summary, training, radio, world placement, recovery. |
| Types | `npm run typecheck` | Strict TypeScript over the app, tests and end-to-end tests. |
| End-to-end | `npm run e2e` | Builds the renderer and drives the real Electron app with Playwright: first launch, demo ride in the 3D world, summary. |
| Hardware | manual | Pairing, grade feel and reconnects on a Wahoo KICKR Core; Strava upload with a real account (see README). |

CI (`.github/workflows/ci.yml`) runs typecheck, unit and end-to-end tests on macOS for every
pull request.
