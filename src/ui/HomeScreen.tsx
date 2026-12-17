import { routeEnvironment, routePreviews } from '../world/environment/Environment'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { fetchElevations } from '../route/ElevationSource'
import { fetchRoute, relationQuery } from '../route/OSMFetcher'
import { parseGpx } from '../route/GPXParser'
import { ImportedRoutes } from '../route/ImportedRoutes'
import { buildRoute, resampleWaypoints, routeStats, type RoutePoint, type Waypoint } from '../route/RouteBuilder'
import { RouteStore, type SurfaceRun } from '../route/RouteStore'
import { estimateRideTimeS, typicalPowerW } from '../route/estimate'
import { PRESETS } from '../route/presets'
import { HistoryStore } from '../ride/HistoryStore'
import { PacerStore, type Pacer } from '../ride/PacerStore'
import { clearRideSnapshot, loadRideSnapshot, restoreRide, type RideSnapshot } from '../ride/recovery'
import { summarize } from '../ride/summary'
import { ghostLapTimeS, sameRoute } from '../ride/ghost'
import { buildPacingPlan, parseDuration, roundTargetW } from '../ride/pacing'
import { SegmentTimer } from '../ride/segmentTimer'
import { SegmentStore } from '../strava/SegmentStore'
import { DeviceStore } from '../sensors/DeviceStore'
import { MockSensorSource, type MockBehaviour } from '../sensors/MockSensorSource'
import { getActiveSource, setActiveSource } from '../sensors/activeSource'
import { bleSource } from '../sensors/bleSource'
import {
  SettingsStore, type Settings, distanceUnit, elevationUnit, fmtDistance, fmtDuration, fmtElevation, physicsConfig,
} from '../settings/SettingsStore'
import { MAX_INTENSITY, MIN_INTENSITY, WorkoutStore, currentTargetW } from '../workout/WorkoutStore'
import { WORKOUTS, averageFraction, powerZone, totalDurationS, watts, type Workout } from '../workout/workouts'
import { bridge } from '../bridge'
import AppHeader from './AppHeader'
import { DEVICE_LABEL, openDevices, statusText } from './DeviceDrawer'
import ElevationProfile from './ElevationProfile'
import { useFriendsLeaderboard } from './FriendsLeaderboard'
import RouteSegments from './RouteSegments'
import WeeklyGoalCard from './WeeklyGoal'
import WorkoutChart from './WorkoutChart'
import { toast } from './toast'

interface RouteChoice { id: string; name: string; subtitle: string; hairpins?: number; surfaces?: SurfaceRun[]; points: RoutePoint[]; distanceM: number; elevationGainM: number }

export default function HomeScreen() {
  const firstRunDone = SettingsStore((s) => s.firstRunDone)
  const units = SettingsStore((s) => s.units)
  const imported = ImportedRoutes((s) => s.routes)
  const [selectedId, setSelectedId] = useState(() => PRESETS.find((p) => p.name === RouteStore.getState().name)?.id ?? PRESETS[0].id)
  // Which section's "Import a route…" opened the dialog; the imported route gets selected there.
  const [customFor, setCustomFor] = useState<'free' | 'training' | null>(null)
  // Training: pick a workout first, then a route. `?training=<id>` (e.g. from Settings) preselects one.
  const [params] = useSearchParams()
  const [workoutId, setWorkoutId] = useState(() => params.get('training') ?? WorkoutStore.getState().workout?.id ?? WORKOUTS[0].id)
  const trainingRef = useRef<HTMLElement>(null)
  const [trainingRouteId, setTrainingRouteId] = useState(selectedId)
  const [pickingRoute, setPickingRoute] = useState(false)

  // Back from a demo ride: listen to the real devices again (this also reconnects remembered ones).
  useEffect(() => {
    if (getActiveSource()?.mode !== 'ble') void setActiveSource(bleSource)
    if (params.get('training')) trainingRef.current?.scrollIntoView({ block: 'start' })
  }, [])

  if (!firstRunDone) return <Navigate to="/welcome" replace />

  const routes: RouteChoice[] = [...PRESETS, ...imported]
  const selected = routes.find((r) => r.id === selectedId) ?? routes[0]
  const trainingRoute = routes.find((r) => r.id === trainingRouteId) ?? routes[0]
  const workout = WORKOUTS.find((w) => w.id === workoutId) ?? WORKOUTS[0]

  return (
    <div className="screen home">
      <AppHeader />
      <main className="home-main">
        {!bridge && <WebDemoNotice />}
        <RecoverRide />
        <WeeklyGoalCard />
        <section className="home-section" aria-labelledby="free-ride-title">
          <div className="route-heading">
            <div>
              <h1 id="free-ride-title">Free ride</h1>
              <p className="muted">Pick a route and go.</p>
            </div>
            <button className="secondary-button" onClick={() => setCustomFor('free')}>Import a route…</button>
          </div>
          <div>
            <RouteGrid routes={routes} selectedId={selected.id} onSelect={setSelectedId} units={units} />
            <p className="attribution">
              Road geometry © OpenStreetMap contributors (ODbL). Elevation: SRTM / EU-DEM terrain data. Preset routes work offline.
            </p>
          </div>
          <RoutePreview route={selected} workout={null} />
        </section>

        <section className="home-section" aria-labelledby="training-title" ref={trainingRef}>
          {pickingRoute ? (
            <>
              <div className="route-heading">
                <div>
                  <button className="ghost-button" onClick={() => setPickingRoute(false)}>← Change training</button>
                  <h1 id="training-title">Pick a route for {workout.name}</h1>
                </div>
                <button className="secondary-button" onClick={() => setCustomFor('training')}>Import a route…</button>
              </div>
              <RouteGrid routes={routes} selectedId={trainingRoute.id} onSelect={setTrainingRouteId} units={units} />
              <RoutePreview route={trainingRoute} workout={workout} />
            </>
          ) : (
            <>
              <div className="route-heading">
                <div>
                  <h1 id="training-title">Training</h1>
                  <p className="muted">Structured intervals. Pick a training, then a route.</p>
                </div>
              </div>
              <div className="workout-grid">
                {WORKOUTS.map((w) => (
                  <WorkoutCard key={w.id} workout={w} selected={w.id === workout.id} onSelect={() => setWorkoutId(w.id)} />
                ))}
              </div>
              <WorkoutPreview workout={workout} onNext={() => setPickingRoute(true)} />
            </>
          )}
        </section>
      </main>
      {customFor && (
        <ImportRouteModal
          onClose={() => setCustomFor(null)}
          onLoaded={(r) => {
            if (customFor === 'training') setTrainingRouteId(r.id)
            else setSelectedId(r.id)
            setCustomFor(null)
          }}
        />
      )}
    </div>
  )
}

/** The browser build (the web demo): what it is, and what only the Mac app does. */
function WebDemoNotice() {
  return (
    <p className="notice web-demo-notice">
      <strong>Browser demo.</strong> No trainer needed: pick a route and press <em>Start demo ride</em> (or try a training).
      Your settings stay in this browser. Strava upload, saved files and the race radio&rsquo;s voices are in the{' '}
      <a href="https://github.com/flo-sonic/flow-rider" target="_blank" rel="noreferrer">macOS app</a>.
    </p>
  )
}

/** An unfinished ride from a crash or a closed window: finish it (summary + history) or let it go. */
function RecoverRide() {
  const navigate = useNavigate()
  const units = SettingsStore((s) => s.units)
  const [snap, setSnap] = useState<RideSnapshot | null>(null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  useEffect(() => {
    void loadRideSnapshot().then(setSnap)
  }, [])
  if (!snap) return null
  const s = summarize(snap.samples)
  const when = new Date(snap.samples[0].timestampS * 1000).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })
  const recover = () => {
    restoreRide(snap)
    navigate('/summary') // saves it to the history, then clears the snapshot
  }
  const discard = () => {
    if (!confirmDiscard) return setConfirmDiscard(true)
    void clearRideSnapshot()
    setSnap(null)
  }
  return (
    <section className="summary-card recover-ride" aria-live="polite">
      <div>
        <h3>Unfinished ride</h3>
        <p className="muted">
          {snap.workout ? `${snap.workout.name} on ${snap.routeName}` : snap.routeName} · {when} · {fmtDuration(s.movingTimeS)} ·{' '}
          {fmtDistance(s.distanceM, units).toFixed(1)} {distanceUnit(units)}. Switchback closed before the ride ended.
        </p>
      </div>
      <div className="summary-card-actions">
        <button className="ghost-button" onClick={discard}>{confirmDiscard ? 'Discard for good' : 'Discard'}</button>
        <button className="primary-button" onClick={recover}>Recover ride</button>
      </div>
    </section>
  )
}

function RouteGrid({ routes, selectedId, onSelect, units }: {
  routes: RouteChoice[]; selectedId: string; onSelect: (id: string) => void; units: Settings['units']
}) {
  return (
    <div className="route-grid">
      {routes.map((r) => (
        <button
          key={r.id}
          className={`route-card ${r.id === selectedId ? 'selected' : ''}`}
          aria-pressed={r.id === selectedId}
          onClick={() => onSelect(r.id)}
        >
          <ElevationProfile points={r.points} width={360} height={110} className="route-thumb" stretch />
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
  )
}

/** The selected route in detail, what the ride will use, and the Start button. */
function RoutePreview({ route, workout }: { route: RouteChoice; workout: Workout | null }) {
  const navigate = useNavigate()
  const settings = SettingsStore()
  const devices = DeviceStore((s) => s.devices)
  const [demo, setDemo] = useState<MockBehaviour>('scripted')
  const imported = ImportedRoutes((s) => s.routes.some((r) => r.id === route.id))
  // The name being typed while renaming an imported route; null when not renaming.
  const [draftName, setDraftName] = useState<string | null>(null)
  const cancelRename = useRef(false)
  useEffect(() => setDraftName(null), [route.id])
  const segments = SegmentStore((s) => s.byRoute[route.id]?.segments)
  const u = settings.units

  useEffect(() => {
    void SegmentStore.getState().loadCached(route.id, route.points)
  }, [route.id, route.points])

  // With a training, estimate at its average target; otherwise at an endurance pace.
  const estimateW = workout ? watts(averageFraction(workout), settings.ftpW) : typicalPowerW(settings.riderMassKg)
  const etaS = useMemo(
    () => estimateRideTimeS(route.points, estimateW, physicsConfig(settings)),
    [route.points, estimateW, settings],
  )
  const maxGrade = useMemo(() => Math.max(...route.points.map((p) => p.gradientPercent)), [route.points])
  const { pacer, picker } = usePacePicker(route, etaS, workout === null)

  const powerSource = devices.trainer.status === 'connected' ? 'trainer' : devices.power.status === 'connected' ? 'power' : null
  const waitingFor = !powerSource && (['trainer', 'power'] as const).find((t) => devices[t].status === 'connecting' || devices[t].status === 'reconnecting')

  const start = async (asDemo: boolean, demoStartM = 0) => {
    WorkoutStore.setState({ workout })
    PacerStore.setState({ pacer: demoStartM ? null : pacer })
    if (asDemo) await setActiveSource(new MockSensorSource(demo, workout ? currentTargetW : undefined))
    RouteStore.getState().load(route.points, route.name, { id: route.id, subtitle: route.subtitle, hairpins: route.hairpins, surfaces: route.surfaces })
    SegmentTimer.getState().setSegments(SegmentStore.getState().byRoute[route.id]?.segments ?? [])
    navigate('/ride', { state: { demoStartM } })
  }

  return (
    <aside className="route-preview" aria-label="Selected route">
      <div className="preview-kicker">{workout ? `Training · ${workout.name}` : 'Selected route'}</div>
      {draftName === null ? (
        <h2>{route.name}</h2>
      ) : (
        <input
          className="text-input route-name-input"
          aria-label="Route name"
          autoFocus
          value={draftName}
          onChange={(e) => setDraftName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') { cancelRename.current = true; e.currentTarget.blur() }
          }}
          onBlur={() => {
            if (!cancelRename.current) ImportedRoutes.getState().rename(route.id, draftName)
            cancelRename.current = false
            setDraftName(null)
          }}
        />
      )}
      <p className="muted">
        {route.subtitle}
        {imported && <button className="link-button" onClick={() => setDraftName(route.name)}>Rename</button>}
        {imported && <button className="link-button" onClick={() => ImportedRoutes.getState().remove(route.id)}>Remove route</button>}
      </p>
      <ElevationProfile points={route.points} segments={segments} width={360} height={130} className="preview-profile" />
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
      {picker}
      <RouteSegments routeId={route.id} points={route.points} />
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
            {(routeEnvironment(route.id)?.preview || imported) && (
              <label className="erg-toggle">
                <input type="checkbox" checked={!settings.legacyWorlds.includes(route.id)} onChange={e => settings.update({ legacyWorlds: e.target.checked ? settings.legacyWorlds.filter(id => id !== route.id) : [...settings.legacyWorlds, route.id] })} />
                <span>Enhanced scenery (preview)</span>
              </label>
            )}
            {!workout && routeEnvironment(route.id)?.enabled && routePreviews(route.id).map(preview => (
              <button key={preview.m} className="secondary-button big" onClick={() => void start(true, route.id === 'stelvio' && preview.m === 8100 ? 8000 : preview.m)}>
                {route.id === 'stelvio' && preview.m === 8100 ? 'Preview forest from km 8.0' : `Preview ${preview.label.toLowerCase()} · km ${(preview.m / 1000).toFixed(2)}`}
              </button>
            ))}
            <button className="secondary-button big" onClick={openDevices}>{waitingFor ? 'Devices' : 'Connect a trainer'}</button>
          </div>
        </>
      )}
    </aside>
  )
}

type PaceMode = 'none' | 'ghost' | 'friends' | 'plan'

/**
 * Free rides: race a ghost of a past ride on this route or of a friend's fastest lap, or follow a
 * pacing plan for a target time. Returns the chosen pace partner (null for none) and the controls to pick it.
 */
function usePacePicker(route: RouteChoice, etaS: number, enabled: boolean): { pacer: Pacer | null; picker: JSX.Element | null } {
  const settings = SettingsStore()
  const rides = HistoryStore((s) => s.rides)
  const [mode, setMode] = useState<PaceMode>('ghost')
  const [ghostId, setGhostId] = useState<string | null>(null)
  const [targetText, setTargetText] = useState('')
  const u = settings.units

  useEffect(() => {
    HistoryStore.getState().load().catch(() => {}) // without a history there are just no ghosts
  }, [])
  useEffect(() => {
    setGhostId(null)
    setTargetText('')
  }, [route.id])

  // Past rides on this route, fastest lap first; rides that never finished a lap after those.
  const ghosts = useMemo(() => rides
    .filter((r) => r.ghost && r.routeName === route.name && sameRoute(r.ghost, route.distanceM))
    .map((r) => ({ ride: r, lapS: ghostLapTimeS(r.ghost!) }))
    .sort((a, b) => (a.lapS ?? Infinity) - (b.lapS ?? Infinity) || b.ride.startedAt - a.ride.startedAt), [rides, route])
  const ghost = ghosts.find((g) => g.ride.id === ghostId) ?? ghosts[0]
  const myBest = ghosts[0]?.lapS != null ? ghosts[0].ride : null
  const friends = useFriendsLeaderboard(route, myBest, enabled && mode === 'friends')

  const defaultTarget = fmtDuration(Math.round(etaS / 60) * 60)
  const targetS = parseDuration(targetText || defaultTarget)
  const plan = useMemo(
    () => (mode === 'plan' && targetS ? buildPacingPlan(route.points, targetS, physicsConfig(settings)) : null),
    [mode, targetS, route.points, settings],
  )

  if (!enabled) return { pacer: null, picker: null }

  const date = (unixS: number) => new Date(unixS * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
  const ghostLabel = (g: (typeof ghosts)[number]) =>
    `${date(g.ride.startedAt)} · ${g.lapS !== null
      ? fmtDuration(g.lapS)
      : `${fmtDistance(g.ride.summary.distanceM, u).toFixed(1)} ${distanceUnit(u)} in ${fmtDuration(g.ride.summary.movingTimeS)}`}${g.ride.training ? ` · ${g.ride.training.name}` : ''}`

  let pacer: Pacer | null = null
  if (mode === 'ghost' && ghost) pacer = { kind: 'ghost', label: date(ghost.ride.startedAt), trace: ghost.ride.ghost! }
  if (mode === 'friends') pacer = friends.pacer
  if (mode === 'plan' && plan?.feasible) pacer = { kind: 'plan', plan, points: route.points }

  const powers = plan ? plan.powerW : []
  const picker = (
    <div className="pace-picker">
      <div className="preview-kicker">Pace partner</div>
      <div className="segmented" role="radiogroup" aria-label="Pace partner">
        {([['none', 'None'], ['ghost', 'Past ride'], ['friends', 'Friends'], ['plan', 'Target time']] as const).map(([m, label]) => (
          <button key={m} role="radio" aria-checked={mode === m} className={mode === m ? 'active' : ''} onClick={() => setMode(m)}>{label}</button>
        ))}
      </div>
      {mode === 'ghost' && (ghosts.length ? (
        <>
          <select className="text-input" value={ghost.ride.id} onChange={(e) => setGhostId(e.target.value)} aria-label="Ride to race">
            {ghosts.map((g) => <option key={g.ride.id} value={g.ride.id}>{ghostLabel(g)}</option>)}
          </select>
          <p className="preview-note">A see-through rider replays that ride, second by second of moving time. The HUD shows how far ahead or behind you are.</p>
        </>
      ) : (
        <p className="preview-note">No ghosts yet. Finish a ride on {route.name} and it appears here to race.</p>
      ))}
      {mode === 'friends' && friends.element}
      {mode === 'plan' && (
        <>
          <label className="pace-target">
            <span>One lap in</span>
            <input className="text-input" value={targetText} placeholder={defaultTarget} onChange={(e) => setTargetText(e.target.value)}
              aria-label="Target time (minutes, m:ss or h:mm:ss)" />
          </label>
          {!targetS ? (
            <p className="error-text">Enter a time like 42, 42:30 or 1:05:00.</p>
          ) : plan && !plan.feasible ? (
            <p className="error-text">Faster than anyone can ride it. Try a longer time.</p>
          ) : plan && (
            <p className="preview-note">
              Average <b>{plan.averageW} W</b> ({Math.round((plan.averageW / settings.ftpW) * 100)} % of FTP), from {roundTargetW(Math.min(...powers))} W
              where the road eases to {roundTargetW(Math.max(...powers))} W on the steepest ramps. The HUD shows the power to ride at each point and how far
              ahead of or behind the plan you are.
            </p>
          )}
        </>
      )}
    </div>
  )
  return { pacer, picker }
}

/** How the training fits on the route: past the top, the route starts again at the bottom. */
function TrainingFit({ workout, etaS }: { workout: Workout; etaS: number }) {
  const durationS = totalDurationS(workout)
  return (
    <div className="training-fit">
      <WorkoutChart workout={workout} width={340} height={44} />
      <p>
        {etaS < durationS
          ? `The route takes about ${fmtDuration(etaS)}, shorter than the ${fmtDuration(durationS)} training. At the top you start again at the bottom until the training is done.`
          : `The ${fmtDuration(durationS)} training fits in one climb. After it, ride on freely.`}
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
  // The intensity chosen after the last one (the summary's "Next time"); the ride starts there.
  const saved = SettingsStore((s) => s.trainingIntensity?.[workout.id])
  const start = !workout.test && typeof saved === 'number' && saved >= MIN_INTENSITY && saved <= MAX_INTENSITY ? saved : 1
  const resetStart = () => {
    const all = { ...SettingsStore.getState().trainingIntensity }
    delete all[workout.id]
    SettingsStore.getState().update({ trainingIntensity: all })
  }
  const work = workout.steps.filter((s) => s.kind === 'work')
  const workS = work.reduce((t, s) => t + s.durationS, 0)
  const hardest = Math.max(...work.map((s) => Math.max(s.from, s.to)))
  return (
    <aside className="route-preview" aria-label="Selected training">
      <div className="preview-kicker">Training</div>
      <h2>{workout.name}</h2>
      <p className="muted">{workout.summary}</p>
      <WorkoutChart workout={workout} width={340} height={110} className="preview-profile" />
      {workout.test ? (
        <dl className="preview-stats">
          <div><dt>Warm-up</dt><dd>{fmtDuration(workout.steps[0].durationS)}</dd></div>
          <div><dt>Ramp</dt><dd>+{watts(work[1].from - work[0].from, ftpW)} <small>W / min</small></dd></div>
          <div><dt>Starts at</dt><dd>{watts(work[0].from, ftpW)} <small>W</small></dd></div>
          <div><dt>Typical length</dt><dd>20–30 <small>min</small></dd></div>
        </dl>
      ) : (
        <dl className="preview-stats">
          <div><dt>Duration</dt><dd>{fmtDuration(totalDurationS(workout))}</dd></div>
          <div><dt>Time in efforts</dt><dd>{fmtDuration(workS)}</dd></div>
          <div><dt>Effort target</dt><dd className={`zone-text z${powerZone(hardest)}`}>{watts(hardest * start, ftpW)} <small>W · {Math.round(hardest * start * 100)} %</small></dd></div>
          <div><dt>Average</dt><dd>{watts(averageFraction(workout) * start, ftpW)} <small>W</small></dd></div>
        </dl>
      )}
      <p className="preview-note">
        {workout.test
          ? `Steps are based on your current FTP of ${ftpW} W; the result replaces it if you choose.`
          : <>Targets for an FTP of {ftpW} W. <Link to="/settings">Change FTP</Link></>}
      </p>
      {start !== 1 && (
        <p className="preview-note">
          Starts at {Math.round(start * 100)} % of the plan, as you chose after the last one.
          <button className="link-button" onClick={resetStart}>Back to 100 %</button>
        </p>
      )}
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

/** Brings in a route from a GPX file or an OpenStreetMap relation; imported routes are kept. */
function ImportRouteModal({ onClose, onLoaded }: { onClose: () => void; onLoaded: (r: RouteChoice) => void }) {
  const [relationId, setRelationId] = useState('')
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'loading'; step: string } | { kind: 'error'; message: string }>({ kind: 'idle' })
  const fileRef = useRef<HTMLInputElement>(null)

  /** Even 10 m spacing, elevation from the source or looked up, then saved with the other imported routes. */
  const finish = async (raw: Waypoint[], id: string, name: string, subtitle: string) => {
    const spaced = resampleWaypoints(raw, 10)
    if (spaced.some((w) => w.elevationM === undefined)) setState({ kind: 'loading', step: 'Looking up elevation…' })
    const waypoints = await fetchElevations(spaced, (msg) => toast(msg, 'error'))
    if (routeStats(buildRoute(waypoints)).distanceM < 200) throw new Error('That route is shorter than 200 m')
    const { route, persisted } = ImportedRoutes.getState().add({ id, name, subtitle, waypoints })
    if (!persisted) toast("The route couldn't be saved on this computer; it's available until you close Switchback.", 'error')
    onLoaded(route)
  }

  const loadGpx = async (file: File) => {
    try {
      setState({ kind: 'loading', step: `Reading ${file.name}…` })
      const { name, waypoints } = parseGpx(await file.text())
      const title = name ?? file.name.replace(/\.gpx$/i, '')
      await finish(waypoints, `gpx-${file.name}-${waypoints.length}`, title, `Imported from ${file.name}`)
    } catch (e) {
      setState({ kind: 'error', message: (e as Error).message })
    }
  }

  const loadOsm = async () => {
    const id = Number(relationId.trim())
    if (!Number.isInteger(id) || id <= 0) {
      setState({ kind: 'error', message: 'Enter a numeric OSM relation ID.' })
      return
    }
    try {
      setState({ kind: 'loading', step: 'Fetching road geometry from OpenStreetMap…' })
      const raw = await fetchRoute(relationQuery(id))
      if (raw.length < 2) throw new Error('The relation has fewer than two points')
      await finish(raw, `osm-${id}`, `OSM relation ${id}`, 'Loaded from OpenStreetMap')
    } catch (e) {
      setState({ kind: 'error', message: (e as Error).message })
    }
  }

  const busy = state.kind === 'loading'
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Import a route</h2>
        <div className="import-option">
          <h3>GPX file</h3>
          <p className="muted">
            A route or recorded ride from Strava, Komoot, Garmin Connect, RideWithGPS and others. Elevation comes from the
            file; if it has none, it is looked up online.
          </p>
          <input ref={fileRef} type="file" accept=".gpx,application/gpx+xml" hidden
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void loadGpx(f) }} />
          <button className="primary-button" disabled={busy} onClick={() => fileRef.current?.click()}>Choose a GPX file…</button>
        </div>
        <div className="import-option">
          <h3>OpenStreetMap route relation</h3>
          <p className="muted">
            The ID from openstreetmap.org/relation/<b>ID</b>, e.g. a signposted cycling route. Elevation is looked up online
            when possible; otherwise the route is interpolated or ridden flat.
          </p>
          <div className="import-row">
            <input
              className="text-input"
              placeholder="OSM relation ID"
              value={relationId}
              onChange={(e) => setRelationId(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void loadOsm()}
            />
            <button className="secondary-button" disabled={busy} onClick={() => void loadOsm()}>Load</button>
          </div>
        </div>
        {state.kind === 'loading' && <p className="muted">{state.step}</p>}
        {state.kind === 'error' && <p className="error-text">{state.message}</p>}
        <div className="modal-actions">
          <button className="ghost-button" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  )
}
