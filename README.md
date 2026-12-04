# Spinroad

Solo indoor cycling for macOS: pair a smart trainer (or ride in demo mode), climb real roads
rebuilt in 3D from OpenStreetMap and terrain data, and export the ride as a FIT file.

Electron + React + Three.js + Web Bluetooth. V1 scope: free ride with gradient simulation;
no multiplayer, workouts or ERG mode.

## Run

```bash
npm install
npm run dev        # Vite + Electron window
npm test           # vitest: parsers, physics, routes, FIT, summary
npm run typecheck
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

1. **Pairing**: *Demo mode* (scripted 20-min intervals, or interactive: ↑/↓ = ±10 W,
   Shift = ±50 W) or *Connect devices* (trainer via FTMS, power meter, cadence, HR).
2. **Route**: one of the bundled climbs (offline), or any OSM route relation by ID.
3. **Ride**: `Space` pause · `Esc` end · `F` fullscreen · `D` debug overlay (raw readings,
   physics, commanded grade, fps).
4. **Summary**: totals, NP, power curve, then **Upload to Strava?** (title and description
   editable). If an upload fails you can save the FIT file instead.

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

## Architecture

| Layer | Files | Notes |
|---|---|---|
| Sensors | `src/sensors/` | `SensorSource` interface; `BLESensorSource` + `MockSensorSource` push into `DeviceStore`. Nothing downstream knows which is active. |
| BLE | `src/ble/`, `electron/main.js` | Electron has no device chooser: main handles `select-bluetooth-device` and streams devices to our React picker over IPC. Parsers are pure functions. FTMS sends *Request Control* before op `0x11`, falls back to `0x04`. |
| Physics | `src/physics/` | Steady-state power→speed (Newton, warm-started), gradient, PID slew filter for grade commands. |
| Route | `src/route/` | Presets in `src/route/presets/*.json`; custom routes via Overpass (+ mirror, cached in `userData`) and optional live elevation. |
| World | `src/world/` | Rider stays at the origin, the world translates. Road ribbon in 500 m chunks, terrain tiles streamed within a 4 ms/frame budget, instanced trees/rocks. |
| Ride | `src/ride/` | rAF loop, 1 Hz trainer commands + 1 Hz `MetricsBuffer` samples. BLE data older than 5 s counts as 0 W. |
| UI | `src/flux.css`, `src/styles.css`, `src/ui/` | Flux design system: tokens copied from the Flux artifact into `flux.css` (fonts bundled via `@fontsource`, no network), app styles in `styles.css` are built on them and follow its component specs. |
| Strava | `electron/strava.mjs`, `electron/main.js`, `src/strava/`, `src/ui/Strava*.tsx` | OAuth (browser + one-shot `127.0.0.1` callback), token refresh, upload + processing poll. Renderer only sees status. |
| FIT | `src/fit/` | Hand-rolled encoder: file_id, user_profile, event, record, lap, session (virtual ride), activity. |

## Preset routes

`scripts/gen-elevation.py` builds `src/route/presets/*.json` once, offline (committed):
OSM ways with the climb's road `ref` → shortest path start→finish → resample to 10 m →
elevation → `clean_profile` (median, ~200 m average, 15 % local gradient cap; DEM samples
on hairpins are otherwise ±50 % noise).

```bash
python3 scripts/gen-elevation.py --source terrain-tiles      # what the committed files use
OPENTOPOGRAPHY_API_KEY=... python3 scripts/gen-elevation.py  # SRTM GL1 30 m (needs rasterio)
```

| Preset | Distance | Gain | Real-world reference |
|---|---|---|---|
| Alpe d'Huez (D211) | 13.9 km | ~1110 m | 13.8 km, ~1120 m |
| Mont Ventoux from Bédoin (D974) | 21.3 km | ~1585 m | 21.5 km, ~1610 m |
| Stelvio from Prato (SS38) | 24.7 km | ~1875 m | 24.3 km, ~1840 m |

Road geometry © OpenStreetMap contributors (ODbL). Elevation: AWS Open Data terrain tiles.

## Manual checks (not automated)

- **Strava upload** with a real account (OAuth consent, upload, activity page). Automated
  gates: the FIT decode round-trip and CRC tests in `tests/fit/`, and the OAuth/upload client
  against a fake Strava API in `tests/strava/`.
- **KICKR Core**: pairing, FTMS power/cadence, grade changes felt on a climb, reconnect after
  power-cycling the trainer mid-ride (30 s window). Tune the PID per `TUNING.md`.
