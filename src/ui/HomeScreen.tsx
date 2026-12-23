import alpeStill from '../assets/checkpoints/alpe.jpg'
import flandersStill from '../assets/checkpoints/flanders.jpg'
import richmondStill from '../assets/checkpoints/richmond.jpg'
import stelvioStill from '../assets/checkpoints/stelvio.jpg'
import { routeEnvironment, routePreviews } from '../world/environment/Environment'
import { useEffect, useMemo, useRef, useState, type Ref } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { fetchElevations } from '../route/ElevationSource'
import { fetchRoute, relationQuery } from '../route/OSMFetcher'
import { parseGpx, type ParsedGpx } from '../route/GPXParser'
import { ImportedRoutes } from '../route/ImportedRoutes'
import { buildRoute, haversineM, resampleWaypoints, routeStats, type RoutePoint, type Waypoint } from '../route/RouteBuilder'
import { RouteStore, type SurfaceRun } from '../route/RouteStore'
import { estimateRideTimeS, typicalPowerW } from '../route/estimate'
import { planRide, type RideOuting, type RidePlan } from '../route/ridePlanner'
import { PRESETS } from '../route/presets'
import { HistoryStore } from '../ride/HistoryStore'
import { PacerStore, type Pacer } from '../ride/PacerStore'
import { clearRideSnapshot, loadRideSnapshot, restoreRide, type RideSnapshot } from '../ride/recovery'
import { summarize } from '../ride/summary'
import { ghostLapTimeS, sameRoute } from '../ride/ghost'
import { MAX_POWER_W, parseDuration } from '../ride/pacing'
import { usePacingPlan } from '../ride/usePacingPlan'
import type { PhysicsConfig } from '../physics/SpeedModel'
import { MAX_SIMULATION_S } from '../physics/RouteSimulation'
import { fetchWeather, type Weather } from '../weather/weather'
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
import PracticePicker from './PracticePicker'
import RidePlanner, { planDestination, SavedRouteMap, useRouteProgress, validPlannerInputs, type PlannerInputs, type SavedProgress } from './RidePlanner'
import { MIN_SECTION_M, validSection, type PracticeSection } from '../ride/sectionPractice'
import WorkoutChart from './WorkoutChart'
import { toast } from './toast'

const checkpointStill: Partial<Record<string, { src: string; caption: string }>> = {
  'alpe-dhuez': { src: alpeStill, caption: 'Alpe d’Huez · 7.0 km' },
  flanders: { src: flandersStill, caption: 'Flanders · 7.0 km' },
  'richmond-park': { src: richmondStill, caption: 'Richmond Park · 4.5 km' },
  stelvio: { src: stelvioStill, caption: 'Stelvio · 8.0 km' },
}
const durationOptions = [
  { label: 'All durations', min: 0, max: Infinity },
  { label: 'Under 30 min', min: 0, max: 30 },
  { label: '30–59 min', min: 30, max: 60 },
  { label: '60 min or more', min: 60, max: Infinity },
]

interface RouteChoice { id: string; name: string; subtitle: string; hairpins?: number; surfaces?: SurfaceRun[]; points: RoutePoint[]; distanceM: number; elevationGainM: number }

export default function HomeScreen() {
  const incoming = useLocation().state?.section as { routeId: string; bounds: PracticeSection } | undefined
  const firstRunDone = SettingsStore((s) => s.firstRunDone)
  const units = SettingsStore((s) => s.units)
  const imported = ImportedRoutes((s) => s.routes)
  const routes = useMemo<RouteChoice[]>(() => [...PRESETS, ...imported], [imported])
  const progress = useRouteProgress(routes)
  const riderMassKg = SettingsStore((s) => s.riderMassKg)
  const bikeMassKg = SettingsStore((s) => s.bikeMassKg)
  const cdaPreset = SettingsStore((s) => s.cdaPreset)
  const [plannerOpen, setPlannerOpen] = useState(false)
  const [planner, setPlanner] = useState<PlannerInputs>(() => {
    const { ridePlanPowerW, ftpW } = SettingsStore.getState()
    return { minutes: '45', power: String(ridePlanPowerW ?? Math.max(1, Math.round(ftpW * 0.75))), reserve: 5, start: 'bottom' }
  })
  const [selectedId, setSelectedId] = useState(() => incoming?.routeId ?? RouteStore.getState().meta.id ?? PRESETS[0].id)
  // Which section's "Import a route…" opened the dialog; the imported route gets selected there.
  const [customFor, setCustomFor] = useState<'free' | 'training' | null>(null)
  // Training: pick a workout first, then a route. `?training=<id>` (e.g. from Settings) preselects one.
  const [params, setParams] = useSearchParams()
  const preselected = params.get('training')
  const showTraining = preselected !== null || params.get('mode') === 'training'
  const [workoutId, setWorkoutId] = useState(() => preselected ?? WorkoutStore.getState().workout?.id ?? WORKOUTS[0].id)
  const [trainingRouteId, setTrainingRouteId] = useState(selectedId)
  const [duration, setDuration] = useState(0)
  const [pickingRoute, setPickingRoute] = useState(false)
  const screen = useRef<HTMLDivElement>(null)
  const freePreview = useRef<HTMLElement>(null)

  // Back from a demo ride: listen to the real devices again (this also reconnects remembered ones).
  useEffect(() => {
    if (getActiveSource()?.mode !== 'ble') void setActiveSource(bleSource)
  }, [])
  useEffect(() => {
    if (preselected) {
      setWorkoutId(preselected)
      setDuration(0)
      setPickingRoute(false)
    }
  }, [preselected])
  useEffect(() => { screen.current?.scrollTo(0, 0) }, [showTraining, pickingRoute])

  useEffect(() => { if (incoming) setSelectedId(incoming.routeId) }, [incoming])

  const planning = plannerOpen && !showTraining
  const plans = useMemo(() => {
    if (!planning || !validPlannerInputs(planner)) return undefined
    const config = physicsConfig({ riderMassKg, bikeMassKg, cdaPreset })
    const budgetS = (Number(planner.minutes) - planner.reserve) * 60
    return new Map(routes.map((route) => {
      const start = planner.start === 'resume' ? progress.get(route.id)?.resumeM : planner.start
      return [route.id, start === undefined ? null : planRide(route.points, route.hairpins, Number(planner.power),
        config, budgetS, start, units === 'metric' ? 1000 : 1609.344)]
    }))
  }, [planning, planner, riderMassKg, bikeMassKg, cdaPreset, routes, progress, units])

  if (!firstRunDone) return <Navigate to="/welcome" replace />

  const requestedRoute = params.get('route')
  const selected = routes.find((r) => r.id === (requestedRoute ?? selectedId)) ?? routes[0]
  const selectRoute = (id: string) => {
    setSelectedId(id)
    if (requestedRoute) setParams({})
    if (window.matchMedia('(max-width: 760px)').matches) freePreview.current?.scrollIntoView({ block: 'start' })
  }
  const latestBookmark = routes.filter((route) => progress.get(route.id)?.resumeM !== undefined)
    .sort((a, b) => progress.get(b.id)!.updatedAt - progress.get(a.id)!.updatedAt)[0]
  const trainingRoute = routes.find((r) => r.id === trainingRouteId) ?? routes[0]
  const { min, max } = durationOptions[duration]
  const workouts = WORKOUTS.filter((w) => {
    const minutes = totalDurationS(w) / 60
    return w.test ? min < 30 && max >= 30 : minutes >= min && minutes < max
  })
  const workout = workouts.find((w) => w.id === workoutId) ?? workouts[0]

  return (
    <div className="screen home" ref={screen}>
      <AppHeader />
      <main className="home-main">
        {!bridge && <WebDemoNotice />}
        <RecoverRide />
        <nav className="home-modes segmented" aria-label="Ride mode">
          <Link to="/" className={showTraining ? '' : 'active'} aria-current={showTraining ? undefined : 'page'}>Free ride</Link>
          <Link to="/?mode=training" className={showTraining ? 'active' : ''} aria-current={showTraining ? 'page' : undefined}>Training</Link>
        </nav>
        {!showTraining ? <section className="home-section free-ride-section" aria-labelledby="free-ride-title">
          <div className="route-heading">
            <div>
              <h1 id="free-ride-title">Free ride</h1>
              <p className="muted">Pick a route and go.</p>
            </div>
            <button className="secondary-button" onClick={() => setCustomFor('free')}>Import a route…</button>
          </div>
          <div className="free-ride-tools">
            <RidePlanner open={plannerOpen} onOpen={setPlannerOpen} inputs={planner} onChange={setPlanner} hasBookmarks={!!latestBookmark} />
            {latestBookmark && latestBookmark.id !== selected.id && (
              <button className="secondary-button" onClick={() => selectRoute(latestBookmark.id)}>
                View saved position on {latestBookmark.name}
              </button>
            )}
          </div>
          <RoutePreview route={selected} workout={null} panelRef={freePreview} plan={plans?.get(selected.id)} progress={progress.get(selected.id)} />
          <div className="home-catalogue">
            <RouteGrid routes={routes} selectedId={selected.id} onSelect={selectRoute} units={units} plans={plans} />
            <p className="attribution">
              Road geometry © OpenStreetMap contributors (ODbL). Elevation: SRTM / EU-DEM terrain data. Preset routes work offline.
            </p>
          </div>
        </section> : <section className="home-section" aria-labelledby="training-title">
          {pickingRoute && workout ? (
            <>
              <div className="route-heading">
                <div>
                  <button className="ghost-button" onClick={() => setPickingRoute(false)}>← Change training</button>
                  <h1 id="training-title">Pick a route for {workout.name}</h1>
                </div>
                <button className="secondary-button" onClick={() => setCustomFor('training')}>Import a route…</button>
              </div>
              <RoutePreview route={trainingRoute} workout={workout} />
              <RouteGrid routes={routes} selectedId={trainingRoute.id} onSelect={setTrainingRouteId} units={units} />
            </>
          ) : (
            <>
              <div className="route-heading">
                <div>
                  <h1 id="training-title">Training</h1>
                  <label className="field home-duration">
                    <span>Workout duration</span>
                    <select className="text-input" value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
                      {durationOptions.map((option, i) => <option key={option.label} value={i}>{option.label}</option>)}
                    </select>
                  </label>
                </div>
              </div>
              {workout ? <WorkoutPreview workout={workout} onNext={() => setPickingRoute(true)} /> : <p>No workouts in this range.</p>}
              <div className="workout-grid">
                {workouts.map((w) => (
                  <WorkoutCard key={w.id} workout={w} selected={w.id === workout.id} onSelect={() => setWorkoutId(w.id)} />
                ))}
              </div>
            </>
          )}
        </section>}
      </main>
      {customFor && (
        <ImportRouteModal
          onClose={() => setCustomFor(null)}
          onLoaded={(r) => {
            if (customFor === 'training') setTrainingRouteId(r.id)
            else { setSelectedId(r.id); if (requestedRoute) setParams({}) }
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
      <strong>Browser demo.</strong> Pick a route and choose <em>Scripted intervals</em> or <em>I set the power</em> to ride with simulated power.
      Your settings stay in this browser. Strava upload and the race radio&rsquo;s voices are in the{' '}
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

function RouteGrid({ routes, selectedId, onSelect, units, plans }: {
  routes: RouteChoice[]; selectedId: string; onSelect: (id: string) => void; units: Settings['units']
  plans?: ReadonlyMap<string, RidePlan | null>
}) {
  return (
    <div className="route-grid">
      {routes.map((r) => {
        const plan = plans?.get(r.id)
        return (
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
            {plans && <span className="route-plan-label">{plan
              ? `${planDestination(plan, r.distanceM, units)} · ${Math.ceil(plan.timeS / 60)} min`
              : 'No plan for these settings'}</span>}
          </button>
        )
      })}
    </div>
  )
}

/** The selected route, ride settings, and ways to start. */
function RoutePreview({ route, workout, plan, progress, panelRef }: {
  route: RouteChoice; workout: Workout | null
  plan?: RidePlan | null
  progress?: SavedProgress
  panelRef?: Ref<HTMLElement>
}) {
  const request = useLocation().state?.section as { routeId: string; bounds: PracticeSection } | undefined
  const initialSection = request?.routeId === route.id && validSection(request.bounds, route.distanceM) ? request.bounds : undefined
  const navigate = useNavigate()
  const settings = SettingsStore()
  const devices = DeviceStore((s) => s.devices)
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

  // The general preview shows a calm estimate. A selected pace plan accounts for its weather.
  const estimateW = workout ? watts(averageFraction(workout), settings.ftpW) : typicalPowerW(settings.riderMassKg)
  const { riderMassKg, bikeMassKg, cdaPreset } = settings
  const config = useMemo(() => physicsConfig({ riderMassKg, bikeMassKg, cdaPreset }), [riderMassKg, bikeMassKg, cdaPreset])
  const etaS = useMemo(() => estimateRideTimeS(route.points, estimateW, config), [route.points, estimateW, config])
  const maxGrade = useMemo(() => route.points.reduce((max, point) => Math.max(max, point.gradientPercent), -Infinity), [route.points])
  const { pacer, picker, ready } = usePacePicker(route, etaS, workout === null, config)
  const [starting, setStarting] = useState(false)
  const startPending = useRef(false)

  const powerSource = devices.power.status === 'connected' ? 'power' : devices.trainer.status === 'connected' ? 'trainer' : null
  const waitingFor = !powerSource && (['trainer', 'power'] as const).find((t) => devices[t].status === 'connecting' || devices[t].status === 'reconnecting')
  const still = workout ? checkpointStill[route.id] : undefined

  const start = async (demo: MockBehaviour | null = null, demoStartM = 0, practice?: PracticeSection, outing?: RideOuting) => {
    if (startPending.current || (!demoStartM && !practice && !outing && !ready)) return
    startPending.current = true
    setStarting(true)
    try {
      if (demo) {
        const source = new MockSensorSource(demo, workout ? currentTargetW : undefined)
        if (outing?.powerW !== undefined) source.targetPower = outing.powerW
        await setActiveSource(source)
      }
      WorkoutStore.setState({ workout })
      PacerStore.setState({ pacer: demoStartM || practice || outing ? null : pacer })
      RouteStore.getState().load(route.points, route.name, { id: route.id, subtitle: route.subtitle, hairpins: route.hairpins, surfaces: route.surfaces, practice, outing })
      SegmentTimer.getState().setSegments(SegmentStore.getState().byRoute[route.id]?.segments ?? [])
      navigate('/ride', { state: { demoStartM } })
    } catch (e) {
      startPending.current = false
      setStarting(false)
      toast(`Could not start the ride: ${(e as Error).message}`, 'error')
    }
  }

  return (
    <aside ref={panelRef} className="route-preview" aria-label="Selected route">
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
      {plan && (
        <div className="planned-ride">
          <strong>{planDestination(plan, route.distanceM, u)} · about {Math.ceil(plan.timeS / 60)} min</strong>
          <span>{fmtDistance(plan.startM, u).toFixed(2)}–{fmtDistance(plan.endM, u).toFixed(2)} {distanceUnit(u)} · {plan.powerW} W · calm</span>
          <button className="primary-button" disabled={starting} onClick={() => void start(powerSource ? null : 'interactive', 0, undefined, plan)}>
            {powerSource ? 'Start planned ride' : 'Start planned demo'}
          </button>
        </div>
      )}
      {progress?.resumeM !== undefined && (
        <button className="secondary-button" disabled={starting} onClick={() => void start(powerSource ? null : 'interactive', 0, undefined,
          { startM: progress.resumeM!, endM: route.distanceM })}>
          {powerSource ? 'Continue from' : 'Demo from'} {fmtDistance(progress.resumeM, u).toFixed(2)} {distanceUnit(u)}
        </button>
      )}
      {powerSource && (
        <button className="primary-button big start-button" disabled={!ready || starting} onClick={() => void start()}>
          {progress?.resumeM !== undefined ? 'Start from the beginning' : 'Start ride'}
        </button>
      )}
      {still && (
        <figure className="route-checkpoint-still">
          <img src={still.src} alt="" width={360} height={120} />
          <figcaption>{still.caption}</figcaption>
        </figure>
      )}
      <ElevationProfile points={route.points} segments={plan ? [plan] : segments}
        markerM={plan?.endM ?? progress?.resumeM} width={360} height={130} className="preview-profile" />
      {progress && <>
        <p className="preview-note">
          Covered {fmtDistance(progress.coveredM, u).toFixed(2)} of {fmtDistance(route.distanceM, u).toFixed(2)} {distanceUnit(u)} in {progress.outings} {progress.outings === 1 ? 'ride' : 'rides'}.
        </p>
        <details className="saved-route-map">
          <summary>Show road covered</summary>
          <SavedRouteMap points={route.points} name={route.name} hairpins={route.hairpins} progress={progress} units={u} />
        </details>
      </>}
      <dl className="preview-stats">
        <div><dt>Distance</dt><dd>{fmtDistance(route.distanceM, u).toFixed(1)} <small>{distanceUnit(u)}</small></dd></div>
        <div><dt>Climbing</dt><dd>{Math.round(fmtElevation(route.elevationGainM, u))} <small>{elevationUnit(u)}</small></dd></div>
        <div><dt>Avg / max</dt><dd>{((route.elevationGainM / route.distanceM) * 100).toFixed(1)} <small>/ {maxGrade.toFixed(0)} %</small></dd></div>
        <div><dt>Est. time · calm</dt><dd>{Number.isFinite(etaS) ? fmtDuration(etaS) : '—'}</dd></div>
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

      {!workout && route.distanceM >= MIN_SECTION_M && (
        <PracticePicker key={`${route.id}:${u}:${initialSection?.startM}:${initialSection?.endM}`} lengthM={route.distanceM} initial={initialSection}
          disabled={starting} asDemo={!powerSource} onStart={(section) => void start(powerSource ? null : 'scripted', 0, section)} />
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
          <p className="muted">No trainer or power meter connected. Demo rides use simulated power.</p>
        )}
      </div>

      {!powerSource && (
        <div className="preview-actions">
          <button className="secondary-button big" disabled={!ready || starting} onClick={() => void start('scripted')}>
            {workout ? 'Follow the training' : 'Scripted intervals'}
          </button>
          <button className="secondary-button big" disabled={!ready || starting} onClick={() => void start('interactive')}>
            I set the power (↑ ↓)
          </button>
          {!workout && routeEnvironment(route.id)?.enabled && routePreviews(route.id).map(preview => (
            <button key={preview.m} className="secondary-button big" disabled={starting} onClick={() => void start('scripted', route.id === 'stelvio' && preview.m === 8100 ? 8000 : preview.m)}>
              {route.id === 'stelvio' && preview.m === 8100 ? 'Preview forest from km 8.0' : `Preview ${preview.label.toLowerCase()} · km ${(preview.m / 1000).toFixed(2)}`}
            </button>
          ))}
          <button className="secondary-button big" onClick={openDevices}>{waitingFor ? 'Devices' : 'Connect a trainer'}</button>
        </div>
      )}
    </aside>
  )
}

type PaceMode = 'none' | 'ghost' | 'friends' | 'plan'

/**
 * Free rides: race a ghost of a past ride on this route or of a friend's fastest lap, or follow a
 * pacing plan for a target time. Returns the chosen pace partner (null for none) and the controls to pick it.
 */
function usePacePicker(route: RouteChoice, etaS: number, enabled: boolean, config: PhysicsConfig): {
  pacer: Pacer | null; picker: JSX.Element | null; ready: boolean
} {
  const settings = SettingsStore()
  const rides = HistoryStore((s) => s.rides)
  const [mode, setMode] = useState<PaceMode>('ghost')
  const [ghostId, setGhostId] = useState<string | null>(null)
  const [targetText, setTargetText] = useState('')
  const [acceptedEstimate, setAcceptedEstimate] = useState<ReturnType<typeof usePacingPlan>['plan']>(null)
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

  const defaultTarget = Number.isFinite(etaS) ? fmtDuration(Math.max(60, Math.round(etaS / 60) * 60)) : ''
  const targetS = parseDuration(targetText || defaultTarget)
  const at = route.points[0]
  const planning = enabled && mode === 'plan'
  const weatherKey = planning && settings.liveWorld ? `${at.lat},${at.lon}` : null
  const [forecast, setForecast] = useState<{ key: string; weather: Weather | null; capturedAt: number } | null>(null)
  useEffect(() => {
    if (weatherKey === null) return
    const controller = new AbortController()
    void fetchWeather(at.lat, at.lon, controller.signal).then(
      (weather) => { if (!controller.signal.aborted) setForecast({ key: weatherKey, weather, capturedAt: Date.now() }) },
      () => { if (!controller.signal.aborted) setForecast({ key: weatherKey, weather: null, capturedAt: Date.now() }) },
    )
    return () => controller.abort()
  }, [weatherKey, at.lat, at.lon])
  const weatherReady = weatherKey === null || forecast?.key === weatherKey
  const weather = weatherKey !== null && forecast?.key === weatherKey && !forecast.weather?.windUnavailable ? forecast.weather : null
  const capW = Math.min(MAX_POWER_W, Math.max(typicalPowerW(settings.riderMassKg), Math.floor(Math.max(300, settings.ftpW * 1.4) / 5) * 5))
  const valid = targetS !== null && targetS <= MAX_SIMULATION_S
  const request = useMemo(() => planning && weatherReady && valid ? {
    targetS, points: route.points, config, wind: weather, capW,
  } : null, [planning, targetS, route.points, config, weatherReady, weather, valid, capW])
  const { plan, calculating } = usePacingPlan(request)

  if (!enabled) return { pacer: null, picker: null, ready: true }

  const date = (unixS: number) => new Date(unixS * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
  const ghostLabel = (g: (typeof ghosts)[number]) =>
    `${date(g.ride.startedAt)} · ${g.lapS !== null
      ? fmtDuration(g.lapS)
      : `${fmtDistance(g.ride.summary.distanceM, u).toFixed(1)} ${distanceUnit(u)} in ${fmtDuration(g.ride.summary.movingTimeS)}`}${g.ride.training ? ` · ${g.ride.training.name}` : ''}`

  let pacer: Pacer | null = null
  if (mode === 'ghost' && ghost) pacer = { kind: 'ghost', label: date(ghost.ride.startedAt), trace: ghost.ride.ghost! }
  if (mode === 'friends') pacer = friends.pacer
  if (planning && plan && (plan.feasible || acceptedEstimate === plan)) pacer = {
    kind: 'plan', plan, points: route.points, weather, config,
    pacing: {
      version: 1, mode: 'time',
      targetS: plan.targetS, expectedS: plan.totalS, averageW: plan.averageW, capW, config,
      conditions: weather ? 'snapshot' : weatherKey ? 'unavailable' : 'calm',
      wind: weather ? { windSpeedMs: weather.windSpeedMs, windFromDeg: weather.windFromDeg } : null,
      capturedAt: weather ? forecast?.capturedAt : undefined,
    },
  }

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
      {planning && (
        <>
          <label className="pace-target">
            <span>One lap in</span>
            <input className="text-input" value={targetText} placeholder={defaultTarget} onChange={(e) => setTargetText(e.target.value)}
              aria-label="Target time (minutes, m:ss or h:mm:ss)" />
          </label>
          {!valid ? (
            <p className="error-text">Enter a target time up to 24 hours.</p>
          ) : !weatherReady || calculating ? (
            <p className="preview-note" role="status">{weatherReady ? 'Calculating pace…' : 'Checking wind for this route…'}</p>
          ) : !plan ? (
            <p className="error-text">No finish time within 24 hours. Choose a shorter route.</p>
          ) : (
            <>
              <p className="preview-note">
                Estimated finish <b>{fmtDuration(Math.round(plan.totalS))}</b> at <b>{plan.averageW} W</b> average
                {' '}({Math.round((plan.averageW / settings.ftpW) * 100)} % of FTP).
                {' '}{weather ? 'Uses current wind, fixed for this ride.' : weatherKey ? 'Wind unavailable. This ride uses calm conditions.' : 'Uses calm conditions.'}
              </p>
              {!plan.feasible && acceptedEstimate !== plan && (
                <button className="secondary-button" onClick={() => setAcceptedEstimate(plan)}>Use the estimated finish</button>
              )}
              {!plan.feasible && <p className="muted">That target time is outside the achievable range for this plan.</p>}
            </>
          )}
        </>
      )}
    </div>
  )
  return { pacer, picker, ready: !planning || pacer !== null }
}

/** How the training fits on the route: past the top, the route starts again at the bottom. */
function TrainingFit({ workout, etaS }: { workout: Workout; etaS: number }) {
  const durationS = totalDurationS(workout)
  return (
    <div className="training-fit">
      <WorkoutChart workout={workout} width={340} height={44} />
      <p>
        {!Number.isFinite(etaS)
          ? 'No finish time estimate at the training’s average power.'
          : etaS < durationS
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
      <button className="primary-button big start-button" onClick={onNext}>Choose a route →</button>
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
  const units = SettingsStore((s) => s.units)
  const [relationId, setRelationId] = useState('')
  const [state, setState] = useState<
    | { kind: 'idle' }
    | { kind: 'loading'; step: string }
    | { kind: 'choose'; fileName: string; gpx: ParsedGpx }
    | { kind: 'error'; message: string }
  >({ kind: 'idle' })
  const fileRef = useRef<HTMLInputElement>(null)
  const closed = useRef(false)
  const close = () => {
    closed.current = true
    onClose()
  }

  /** Even 10 m spacing, elevation from the source or looked up, then saved with the other imported routes. */
  const finish = async (raw: Waypoint[], id: string, name: string, subtitle: string) => {
    if (closed.current) return
    const spaced = resampleWaypoints(raw, 10)
    if (spaced.length < 2 || routeStats(buildRoute(spaced)).distanceM < 200) throw new Error('That route is shorter than 200 m')
    setState({ kind: 'loading', step: spaced.some((w) => w.elevationM === undefined) ? 'Looking up elevation…' : 'Saving the route…' })
    const waypoints = await fetchElevations(spaced, (msg) => { if (!closed.current) toast(msg, 'error') })
    if (closed.current) return
    const { route, persisted } = ImportedRoutes.getState().add({ id, name, subtitle, waypoints })
    if (!persisted) toast("The route couldn't be saved on this computer; it's available until you close Switchback.", 'error')
    onLoaded(route)
  }

  const importSection = async (fileName: string, gpx: ParsedGpx, index: number) => {
    const { name, waypoints } = gpx.sections[index]
    const section = gpx.sections.length > 1 ? ` · Section ${index + 1}` : ''
    const title = (name ?? gpx.name ?? fileName.replace(/\.gpx$/i, '')) + section
    const suffix = section ? `-section-${index + 1}` : ''
    try {
      await finish(waypoints, `gpx-${fileName}-${waypoints.length}${suffix}`, title, `Imported from ${fileName}`)
    } catch (e) {
      if (!closed.current) setState({ kind: 'error', message: (e as Error).message })
    }
  }

  const loadGpx = async (file: File) => {
    try {
      setState({ kind: 'loading', step: `Reading ${file.name}…` })
      const gpx = parseGpx(await file.text())
      if (closed.current) return
      if (gpx.sections.length === 1) await importSection(file.name, gpx, 0)
      else setState({ kind: 'choose', fileName: file.name, gpx })
    } catch (e) {
      if (!closed.current) setState({ kind: 'error', message: (e as Error).message })
    }
  }

  const loadOsm = async () => {
    if (state.kind === 'loading') return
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
      if (!closed.current) setState({ kind: 'error', message: (e as Error).message })
    }
  }

  const busy = state.kind === 'loading'
  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="import-route-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="import-route-title">Import a route</h2>
        <div className="import-option">
          <h3>GPX file</h3>
          <p className="muted">
            A route or recorded ride from Strava, Komoot, Garmin Connect, RideWithGPS and others. Elevation comes from the
            file; if it has none, it is looked up online.
          </p>
          <input ref={fileRef} type="file" accept=".gpx,application/gpx+xml" hidden
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void loadGpx(f) }} />
          <button className="primary-button" disabled={busy} onClick={() => fileRef.current?.click()}>Choose a GPX file…</button>
          {state.kind === 'choose' && (
            <div className="gpx-sections">
              <p>This file contains {state.gpx.sections.length} separate sections. Choose one to import.</p>
              {state.gpx.sections.map(({ name, waypoints }, index) => {
                const distanceM = waypoints.reduce((sum, point, i) => sum + (i ? haversineM(waypoints[i - 1], point) : 0), 0)
                return (
                  <button className="secondary-button" key={index} disabled={distanceM < 200}
                    onClick={() => void importSection(state.fileName, state.gpx, index)}>
                    Section {index + 1}{name ? ` · ${name}` : ''} · {fmtDistance(distanceM, units).toFixed(2)} {distanceUnit(units)}
                    {distanceM < 200 ? ' · too short' : ''}
                  </button>
                )
              })}
            </div>
          )}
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
          <button className="ghost-button" onClick={close}>Cancel</button>
        </div>
      </div>
    </div>
  )
}
