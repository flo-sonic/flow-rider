import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { fetchElevations } from '../route/ElevationSource'
import { fetchRoute, relationQuery } from '../route/OSMFetcher'
import { buildRoute, resampleWaypoints, routeStats, type RoutePoint } from '../route/RouteBuilder'
import { RouteStore } from '../route/RouteStore'
import { estimateRideTimeS, typicalPowerW } from '../route/estimate'
import { PRESETS } from '../route/presets'
import { DeviceStore } from '../sensors/DeviceStore'
import { MockSensorSource, type MockBehaviour } from '../sensors/MockSensorSource'
import { getActiveSource, setActiveSource } from '../sensors/activeSource'
import { bleSource } from '../sensors/bleSource'
import {
  SettingsStore, distanceUnit, elevationUnit, fmtDistance, fmtDuration, fmtElevation, physicsConfig,
} from '../settings/SettingsStore'
import { WorkoutStore, currentTargetW } from '../workout/WorkoutStore'
import { WORKOUTS, averageFraction, powerZone, totalDurationS, watts, type Workout } from '../workout/workouts'
import AppHeader from './AppHeader'
import { DEVICE_LABEL, openDevices, statusText } from './DeviceDrawer'
import ElevationProfile from './ElevationProfile'
import WorkoutChart from './WorkoutChart'
import { toast } from './toast'

interface RouteChoice { id: string; name: string; subtitle: string; points: RoutePoint[]; distanceM: number; elevationGainM: number }

export default function HomeScreen() {
  const firstRunDone = SettingsStore((s) => s.firstRunDone)
  const units = SettingsStore((s) => s.units)
  const [custom, setCustom] = useState<RouteChoice | null>(null)
  const [selectedId, setSelectedId] = useState(() => PRESETS.find((p) => p.name === RouteStore.getState().name)?.id ?? PRESETS[0].id)
  const [customOpen, setCustomOpen] = useState(false)
  // Training: pick a workout first, then a route.
  const [mode, setMode] = useState<'free' | 'training'>(() => (WorkoutStore.getState().workout ? 'training' : 'free'))
  const [workoutId, setWorkoutId] = useState(() => WorkoutStore.getState().workout?.id ?? WORKOUTS[0].id)
  const [pickingRoute, setPickingRoute] = useState(false)

  // Back from a demo ride: listen to the real devices again (this also reconnects remembered ones).
  useEffect(() => {
    if (getActiveSource()?.mode !== 'ble') void setActiveSource(bleSource)
  }, [])

  if (!firstRunDone) return <Navigate to="/welcome" replace />

  const routes: RouteChoice[] = custom ? [...PRESETS, custom] : PRESETS
  const selected = routes.find((r) => r.id === selectedId) ?? routes[0]
  const workout = WORKOUTS.find((w) => w.id === workoutId) ?? WORKOUTS[0]
  const training = mode === 'training'

  return (
    <div className="screen home">
      <AppHeader />
      <main className="home-main">
        <div className="segmented home-tabs" role="tablist" aria-label="Ride type">
          <button role="tab" aria-selected={!training} className={!training ? 'active' : ''} onClick={() => setMode('free')}>
            Free ride <small>Pick a route and go</small>
          </button>
          <button role="tab" aria-selected={training} className={training ? 'active' : ''} onClick={() => { setMode('training'); setPickingRoute(false) }}>
            Training <small>Structured intervals</small>
          </button>
        </div>
        {training && !pickingRoute ? (
          <>
            <section className="home-workouts">
              <div className="route-heading"><h1>Pick a training</h1></div>
              <div className="workout-grid">
                {WORKOUTS.map((w) => (
                  <WorkoutCard key={w.id} workout={w} selected={w.id === workout.id} onSelect={() => setWorkoutId(w.id)} />
                ))}
              </div>
            </section>
            <WorkoutPreview workout={workout} onNext={() => setPickingRoute(true)} />
          </>
        ) : (
          <>
          <section className="home-routes">
            <div className="route-heading">
              {training ? (
                <div>
                  <button className="ghost-button" onClick={() => setPickingRoute(false)}>← Change training</button>
                  <h1>Pick a route for {workout.name}</h1>
                </div>
              ) : (
                <h1>Pick a climb</h1>
              )}
              <button className="secondary-button" onClick={() => setCustomOpen(true)}>Load an OSM route…</button>
            </div>
            <div className="route-grid">
              {routes.map((r) => (
                <button
                  key={r.id}
                  className={`route-card ${r.id === selected.id ? 'selected' : ''}`}
                  aria-pressed={r.id === selected.id}
                  onClick={() => setSelectedId(r.id)}
                >
                  <ElevationProfile points={r.points} width={360} height={110} className="route-thumb" />
                  <div className="route-name">{r.name}</div>
                  <div className="route-sub">{r.subtitle}</div>
                  <div className="route-stats">
                    <span><b>{fmtDistance(r.distanceM, units).toFixed(1)}</b> {distanceUnit(units)}</span>
                    <span><b>{Math.round(fmtElevation(r.elevationGainM, units))}</b> {elevationUnit(units)} ↑</span>
                    <span><b>{((r.elevationGainM / r.distanceM) * 100).toFixed(1)}</b> % avg</span>
                  </div>
                </button>
              ))}
            </div>
            <p className="attribution">
              Road geometry © OpenStreetMap contributors (ODbL). Elevation: SRTM / EU-DEM terrain data. Preset routes work offline.
            </p>
          </section>
          <RoutePreview route={selected} workout={training ? workout : null} />
          </>
        )}
      </main>
      {customOpen && (
        <CustomRouteModal
          onClose={() => setCustomOpen(false)}
          onLoaded={(r) => {
            setCustom(r)
            setSelectedId(r.id)
            setCustomOpen(false)
          }}
        />
      )}
    </div>
  )
}

/** The selected route in detail, what the ride will use, and the Start button. */
function RoutePreview({ route, workout }: { route: RouteChoice; workout: Workout | null }) {
  const navigate = useNavigate()
  const settings = SettingsStore()
  const devices = DeviceStore((s) => s.devices)
  const [demo, setDemo] = useState<MockBehaviour>('scripted')
  const u = settings.units

  // With a training, estimate at its average target; otherwise at an endurance pace.
  const estimateW = workout ? watts(averageFraction(workout), settings.ftpW) : typicalPowerW(settings.riderMassKg)
  const etaS = useMemo(
    () => estimateRideTimeS(route.points, estimateW, physicsConfig(settings)),
    [route.points, estimateW, settings],
  )
  const maxGrade = useMemo(() => Math.max(...route.points.map((p) => p.gradientPercent)), [route.points])

  const powerSource = devices.trainer.status === 'connected' ? 'trainer' : devices.power.status === 'connected' ? 'power' : null
  const waitingFor = !powerSource && (['trainer', 'power'] as const).find((t) => devices[t].status === 'connecting' || devices[t].status === 'reconnecting')

  const start = async (asDemo: boolean) => {
    WorkoutStore.setState({ workout })
    if (asDemo) await setActiveSource(new MockSensorSource(demo, workout ? currentTargetW : undefined))
    RouteStore.getState().load(route.points, route.name)
    navigate('/ride')
  }

  return (
    <aside className="route-preview" aria-label="Selected route">
      <div className="preview-kicker">{workout ? `Training · ${workout.name}` : 'Selected climb'}</div>
      <h2>{route.name}</h2>
      <p className="muted">{route.subtitle}</p>
      <ElevationProfile points={route.points} width={360} height={130} className="preview-profile" />
      <dl className="preview-stats">
        <div><dt>Distance</dt><dd>{fmtDistance(route.distanceM, u).toFixed(1)} <small>{distanceUnit(u)}</small></dd></div>
        <div><dt>Climbing</dt><dd>{Math.round(fmtElevation(route.elevationGainM, u))} <small>{elevationUnit(u)}</small></dd></div>
        <div><dt>Avg / max</dt><dd>{((route.elevationGainM / route.distanceM) * 100).toFixed(1)} <small>/ {maxGrade.toFixed(0)} %</small></dd></div>
        <div><dt>Est. time</dt><dd>{fmtDuration(etaS)}</dd></div>
      </dl>
      <p className="preview-note">
        {workout
          ? `Estimated at ${estimateW} W, the training's average target at FTP ${settings.ftpW} W.`
          : `Estimated at ${estimateW} W (2.5 W/kg at ${settings.riderMassKg} kg).`}
      </p>
      {workout && <TrainingFit workout={workout} etaS={etaS} />}
      {workout && (
        <label className="erg-toggle">
          <input type="checkbox" checked={settings.ergMode} onChange={(e) => settings.update({ ergMode: e.target.checked })} />
          <span>
            <b>ERG mode</b>
            <small>The trainer holds each target power, whatever the gradient or your cadence. Off: you ride the road and hit the targets yourself. Sprints always ride the road. Toggle in the ride with E.</small>
          </span>
        </label>
      )}

      <div className="preview-devices">
        {powerSource ? (
          <>
            <ReadyRow ok label={DEVICE_LABEL[powerSource]} value={devices[powerSource].name ?? 'Connected'} />
            <ReadyRow ok={devices.heartrate.status === 'connected'} label="Heart rate" value={statusText(devices.heartrate.status, devices.heartrate.name)} optional />
          </>
        ) : waitingFor ? (
          <ReadyRow ok={false} label={DEVICE_LABEL[waitingFor]} value={`${statusText(devices[waitingFor].status, devices[waitingFor].name)} Pedal to wake it.`} />
        ) : (
          <p className="muted">No trainer connected. Connect one, or ride a demo with simulated power.</p>
        )}
      </div>

      {powerSource ? (
        <button className="primary-button big start-button" onClick={() => void start(false)}>Start ride</button>
      ) : (
        <>
          <div className="segmented" role="radiogroup" aria-label="Demo power">
            <button role="radio" aria-checked={demo === 'scripted'} className={demo === 'scripted' ? 'active' : ''} onClick={() => setDemo('scripted')}>
              {workout ? 'Follow the training' : 'Scripted intervals'}
            </button>
            <button role="radio" aria-checked={demo === 'interactive'} className={demo === 'interactive' ? 'active' : ''} onClick={() => setDemo('interactive')}>
              I set the power (↑ ↓)
            </button>
          </div>
          <div className="preview-actions">
            <button className="primary-button big start-button" onClick={() => void start(true)}>Start demo ride</button>
            <button className="secondary-button big" onClick={openDevices}>{waitingFor ? 'Devices' : 'Connect a trainer'}</button>
          </div>
        </>
      )}
    </aside>
  )
}

/** Whether the training fits on the route: the ride ends at the finish line. */
function TrainingFit({ workout, etaS }: { workout: Workout; etaS: number }) {
  const durationS = totalDurationS(workout)
  const short = etaS < durationS
  return (
    <div className={`training-fit ${short ? 'short' : ''}`}>
      <WorkoutChart workout={workout} width={340} height={44} />
      <p>
        {short
          ? `The route takes about ${fmtDuration(etaS)}, shorter than the ${fmtDuration(durationS)} training. The ride ends at the finish, so pick a longer route to complete it.`
          : `The ${fmtDuration(durationS)} training fits. After it, ride on freely to the finish.`}
      </p>
    </div>
  )
}

function WorkoutCard({ workout, selected, onSelect }: { workout: Workout; selected: boolean; onSelect: () => void }) {
  return (
    <button className={`route-card workout-card ${selected ? 'selected' : ''}`} aria-pressed={selected} onClick={onSelect}>
      <WorkoutChart workout={workout} width={360} height={70} className="workout-thumb" />
      <div className="route-name">{workout.name}</div>
      <div className="route-sub">{workout.summary}</div>
      <div className="workout-meta">
        <span className="workout-duration">{fmtDuration(totalDurationS(workout))}</span>
        {workout.focus.map((f) => <span key={f} className="focus-tag">{f}</span>)}
      </div>
    </button>
  )
}

/** The selected training in detail, with targets at the rider's FTP. */
function WorkoutPreview({ workout, onNext }: { workout: Workout; onNext: () => void }) {
  const ftpW = SettingsStore((s) => s.ftpW)
  const work = workout.steps.filter((s) => s.kind === 'work')
  const workS = work.reduce((t, s) => t + s.durationS, 0)
  const hardest = Math.max(...work.map((s) => s.from))
  return (
    <aside className="route-preview" aria-label="Selected training">
      <div className="preview-kicker">Training</div>
      <h2>{workout.name}</h2>
      <p className="muted">{workout.summary}</p>
      <WorkoutChart workout={workout} width={340} height={110} className="preview-profile" />
      <dl className="preview-stats">
        <div><dt>Duration</dt><dd>{fmtDuration(totalDurationS(workout))}</dd></div>
        <div><dt>Time in efforts</dt><dd>{fmtDuration(workS)}</dd></div>
        <div><dt>Effort target</dt><dd className={`zone-text z${powerZone(hardest)}`}>{watts(hardest, ftpW)} <small>W · {Math.round(hardest * 100)} %</small></dd></div>
        <div><dt>Average</dt><dd>{watts(averageFraction(workout), ftpW)} <small>W</small></dd></div>
      </dl>
      <p className="preview-note">
        Targets for an FTP of {ftpW} W. <Link to="/settings">Change FTP</Link>
      </p>
      <div className="workout-improves">
        <h3>What it improves</h3>
        <div className="workout-meta">{workout.focus.map((f) => <span key={f} className="focus-tag">{f}</span>)}</div>
        <p>{workout.improves}</p>
      </div>
      <button className="primary-button big start-button" onClick={onNext}>Choose a route →</button>
    </aside>
  )
}

function ReadyRow({ ok, label, value, optional }: { ok: boolean; label: string; value: string; optional?: boolean }) {
  return (
    <div className={`ready-row ${ok ? 'ok' : optional ? 'optional' : 'missing'}`}>
      <span className="dot" />
      <span className="ready-label">{label}</span>
      <span className="ready-value">{value}</span>
    </div>
  )
}

function CustomRouteModal({ onClose, onLoaded }: { onClose: () => void; onLoaded: (r: RouteChoice) => void }) {
  const [relationId, setRelationId] = useState('')
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'loading'; step: string } | { kind: 'error'; message: string }>({ kind: 'idle' })

  const load = async () => {
    const id = Number(relationId.trim())
    if (!Number.isInteger(id) || id <= 0) {
      setState({ kind: 'error', message: 'Enter a numeric OSM relation ID.' })
      return
    }
    try {
      setState({ kind: 'loading', step: 'Fetching road geometry from OpenStreetMap…' })
      const raw = await fetchRoute(relationQuery(id))
      if (raw.length < 2) throw new Error('The relation has fewer than two points')
      setState({ kind: 'loading', step: 'Looking up elevation…' })
      const withElevation = await fetchElevations(resampleWaypoints(raw, 10), (msg) => toast(msg, 'error'))
      const points = buildRoute(withElevation)
      const stats = routeStats(points)
      if (stats.distanceM < 200) throw new Error('That route is shorter than 200 m')
      onLoaded({ id: `osm-${id}`, name: `OSM relation ${id}`, subtitle: 'Loaded from OpenStreetMap', points, ...stats })
    } catch (e) {
      setState({ kind: 'error', message: (e as Error).message })
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Load a route from OpenStreetMap</h2>
        <p className="muted">
          Paste the ID of an OSM route relation (e.g. a cycling route: openstreetmap.org/relation/<b>ID</b>). Elevation is
          looked up live when possible; otherwise the route is interpolated or ridden flat.
        </p>
        <input
          className="text-input"
          placeholder="OSM relation ID"
          value={relationId}
          onChange={(e) => setRelationId(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void load()}
          autoFocus
        />
        {state.kind === 'loading' && <p className="muted">{state.step}</p>}
        {state.kind === 'error' && <p className="error-text">{state.message}</p>}
        <div className="modal-actions">
          <button className="ghost-button" onClick={onClose}>Cancel</button>
          <button className="primary-button" disabled={state.kind === 'loading'} onClick={() => void load()}>
            {state.kind === 'error' ? 'Retry' : 'Load route'}
          </button>
        </div>
      </div>
    </div>
  )
}
