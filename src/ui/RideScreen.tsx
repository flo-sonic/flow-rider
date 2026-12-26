import { useEffect, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { bridge } from '../bridge'
import { minimumRideDistance } from '../ride/history'
import { metricsBuffer } from '../ride/MetricsBuffer'
import { RadioStore, setRadioOn, startRaceRadio } from '../radio/RaceRadio'
import { RideEngine } from '../ride/RideEngine'
import { RideStore } from '../ride/RideStore'
import { RouteStore } from '../route/RouteStore'
import { practiceEntryM } from '../ride/sectionPractice'
import { SegmentTimer } from '../ride/segmentTimer'
import { DEVICE_LABEL } from './DeviceDrawer'
import { toast } from './toast'
import { DeviceStore, resolveReading, type DeviceType } from '../sensors/DeviceStore'
import { MockSensorSource } from '../sensors/MockSensorSource'
import { getActiveSource } from '../sensors/activeSource'
import { SettingsStore, fmtDuration } from '../settings/SettingsStore'
import { toggleField } from '../settings/hudFields'
import {
  INTENSITY_STEP, WorkoutStore, endRampTest, nudgeIntensity, resetTrainingSession, skipStep,
} from '../workout/WorkoutStore'
import type { Weather } from '../weather/weather'
import { WeatherStore } from '../weather/WeatherStore'
import { computeLighting } from '../world/lighting'
import { loadBuildings } from '../world/buildings'
import { loadSkyline } from '../world/skyline'
import { sunPosition } from '../world/sun'
import { type PrepareStep, WorldScene } from '../world/WorldScene'
import { PacerStore } from '../ride/PacerStore'
import { SNAPSHOT_INTERVAL_MS, saveRideSnapshot } from '../ride/recovery'
import { ScreenshotStore, nextAutoShotS } from '../ride/screenshots'
import ErrorBoundary from './ErrorBoundary'
import { hasLandscape, loadLandscape, type Landscape } from '../world/Landscape'
import HUD, { ElapsedTime, ElevationGain, RouteProgress } from './HUD'
import RouteMap from './RouteMap'

export default function RideScreen() {
  const hasRoute = RouteStore((s) => s.points.length > 1)
  const id = RouteStore(s => s.meta.id)
  const source = getActiveSource()
  if (!source) return <Navigate to="/" replace />
  if (!hasRoute) return <Navigate to="/route" replace />
  return hasLandscape(id) ? <MappedRide key={id} id={id} /> : <Ride />
}

function MappedRide({ id }: { id?: string }) {
  const [field, setField] = useState<Landscape | null>()
  // An imported route's landscape is made on its first ride, which takes a while.
  const [done, setDone] = useState(0.02)
  useEffect(() => {
    let alive = true
    void loadLandscape(id, RouteStore.getState().points, d => { if (alive) setDone(Math.max(0.02, d)) })
      .then(data => { if (alive) setField(data ?? null); else data?.disposeRelief() })
    return () => { alive = false }
  }, [id])
  return field === undefined ? <div className="ride-screen"><LoadingScreen step="landscape" done={done} /></div> : <Ride landscape={field ?? undefined} />
}

const LOADING_STEPS: Record<PrepareStep | 'landscape', string> = {
  landscape: 'Reading the landscape',
  mountains: 'Raising the far mountains',
  villages: 'Building the villages',
  terrain: 'Laying out the terrain',
  forest: 'Planting the forest',
  shaders: 'Preparing the view',
}
const LOADING_FADE_MS = 450

/** Covers the ride until its world is complete, so nothing appears after the ride has started. */
function LoadingScreen({ step, done, leaving = false }: { step: PrepareStep | 'landscape'; done: number; leaving?: boolean }) {
  const name = RouteStore((s) => s.name)
  const subtitle = RouteStore((s) => s.meta.subtitle)
  const percent = Math.round(done * 100)
  return (
    <div className={`loading-screen${leaving ? ' leaving' : ''}`} role="status" aria-live="polite" data-loading>
      <div className="loading-card">
        <span className="loading-kicker">Getting the road ready</span>
        <h1 className="loading-title">{name}</h1>
        {subtitle && <p className="loading-subtitle">{subtitle}</p>}
        <div className="loading-bar" role="progressbar" aria-label="Loading the ride" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <span style={{ width: `${percent}%` }} />
        </div>
        <p className="loading-step">{LOADING_STEPS[step]}…</p>
      </div>
    </div>
  )
}

function Ride({ landscape }: { landscape?: Landscape }) {
  const navigate = useNavigate()
  const location = useLocation()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const engineRef = useRef<RideEngine | null>(null)
  const worldRef = useRef<WorldScene | null>(null)
  const status = RideStore((s) => s.status)
  const [loading, setLoading] = useState<{ step: PrepareStep; done: number; leaving?: boolean } | null>({ step: 'mountains', done: 0 })
  const [debug, setDebug] = useState(false)
  const [confirmEnd, setConfirmEnd] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)
  const controlsVisible = useMouseActivity(3000)
  const isDemo = DeviceStore((s) => s.sourceMode) === 'mock'
  const minDistanceM = minimumRideDistance(RouteStore.getState().meta.outing)
  const shortRide = RideStore((s) => s.distanceM < minDistanceM)
  const workout = WorkoutStore((s) => s.workout)
  const training = workout !== null
  const intensity = WorkoutStore((s) => s.intensity)
  const ergMode = SettingsStore((s) => s.ergMode)
  const radioOn = RadioStore((s) => s.on)
  const finish = useFinishCard()
  const hideClock = SettingsStore((s) => s.hudHidden.includes('clock'))
  // Automatic screenshots wait while the end-ride prompt or the controls panel covers the ride.
  const covered = useRef(false)
  covered.current = confirmEnd || panelOpen

  // Engine starts on mount and stops on unmount.
  useEffect(() => {
    const src = getActiveSource()
    RideStore.getState().reset()
    metricsBuffer.clear()
    resetTrainingSession()
    const route = RouteStore.getState()
    const preview = route.meta.practice ? practiceEntryM(route.meta.practice)
      : route.meta.outing?.startM ?? (src instanceof MockSensorSource && !training ? location.state?.demoStartM : 0)
    route.load(route.points, route.name, route.meta, preview)
    const startM = RouteStore.getState().currentDistanceM
    SegmentTimer.getState().reset(startM)
    ScreenshotStore.getState().clear()
    const world = new WorldScene(canvasRef.current!)
    world.setRoute(route.points, { name: route.name, ...route.meta }, landscape, startM)
    let engine: RideEngine | undefined
    worldRef.current = world
    world.setGhost(PacerStore.getState().pacer !== null)
    let alive = true
    let stopRadio = () => {}
    let fade: ReturnType<typeof setTimeout> | undefined
    // The ride (and its clock) starts once the world around the start is complete.
    void world.prepare(startM, { skyline: loadSkyline(route.points, route.meta.id), buildings: loadBuildings(route.meta.id, route.points) },
      (step, done) => { if (alive) setLoading({ step, done }) },
    ).then(() => {
      if (!alive) return
      const activeEngine = new RideEngine(world, src)
      engine = activeEngine
      engineRef.current = activeEngine
      activeEngine.start()
      stopRadio = startRaceRadio(() => activeEngine.debug.speedMs)
      setLoading((l) => l && { ...l, done: 1, leaving: true })
      fade = setTimeout(() => setLoading(null), LOADING_FADE_MS)
    })
    const pacer = PacerStore.getState().pacer
    const stopLiveWorld = SettingsStore.getState().liveWorld
      ? startLiveWorld(world, route.points[0], pacer?.kind === 'plan' ? pacer.weather : undefined)
      : () => {}
    if (!SettingsStore.getState().liveWorld && pacer?.kind === 'plan') WeatherStore.getState().useSnapshot(pacer.weather)
    void bridge?.keepAwake(true)
    // A crash or a closed window mid-ride must not lose the ride: Home can recover it from this.
    const snapshots = setInterval(() => void saveRideSnapshot(), SNAPSHOT_INTERVAL_MS)
    const stopAutoShots = startAutoScreenshots(() => covered.current)
    return () => {
      stopAutoShots()
      clearInterval(snapshots)
      void bridge?.keepAwake(false)
      alive = false
      clearTimeout(fade)
      stopRadio()
      engine?.stop()
      stopLiveWorld()
      WeatherStore.getState().clear()
      world.dispose()
    }
  }, [])

  useEffect(() => {
    if (status !== 'finished') return
    const { meta, currentDistanceM } = RouteStore.getState()
    if (metricsBuffer.practice?.timeS != null || (meta.outing && currentDistanceM >= meta.outing.endM)) {
      navigate('/summary', { replace: true })
    }
  }, [status, navigate])

  const togglePause = () => {
    const engine = engineRef.current
    if (!engine) return
    if (engine.isPaused) engine.resume()
    else engine.pause()
  }
  const endRide = () => {
    engineRef.current?.end()
    RideStore.getState().setStatus('finished')
    navigate('/summary')
  }
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void document.documentElement.requestFullscreen()
  }
  const toggleErg = () => {
    if (WorkoutStore.getState().workout) SettingsStore.getState().update({ ergMode: !SettingsStore.getState().ergMode })
  }
  const toggleRadio = () => {
    const on = !RadioStore.getState().on
    setRadioOn(on)
    toast(on ? 'Race radio on' : 'Race radio muted for this ride')
  }
  // From the panel: close it first, so the screenshot shows the ride and not the controls.
  const screenshot = (fromPanel: boolean) => {
    if (fromPanel) setPanelOpen(false)
    setTimeout(() => void takeScreenshot(false).then((ok) => ok && toast('Screenshot taken')), fromPanel ? PANEL_CLOSE_MS : 0)
  }
  const toggleClock = () => SettingsStore.getState().update({ hudHidden: toggleField(SettingsStore.getState().hudHidden, 'clock') })
  // Ramp test: "next" ends the test (straight to the cool-down) instead of skipping one step.
  const nextStep = () => (WorkoutStore.getState().workout?.test ? endRampTest() : skipStep())
  // Keyboard handlers read the latest closures through a ref.
  const actions = useRef({ togglePause, endRide, toggleFullscreen, toggleErg, nextStep, toggleRadio, toggleClock, screenshot })
  actions.current = { togglePause, endRide, toggleFullscreen, toggleErg, nextStep, toggleRadio, toggleClock, screenshot }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return
      if (confirmEnd) {
        if (e.key === 'Enter') actions.current.endRide()
        else if (e.key === 'Escape') setConfirmEnd(false)
        return
      }
      if (e.code === 'Space') {
        e.preventDefault()
        actions.current.togglePause()
      } else if (e.key === 'Escape') {
        if (panelOpen) setPanelOpen(false)
        else setConfirmEnd(true)
      } else if (e.key === 'f' || e.key === 'F') {
        actions.current.toggleFullscreen()
      } else if (e.key === 'e' || e.key === 'E') {
        actions.current.toggleErg()
      } else if (e.key === 'd' || e.key === 'D') {
        setDebug((v) => !v)
      } else if (e.key === '+' || e.key === '=') {
        nudgeIntensity(INTENSITY_STEP)
      } else if (e.key === '-' || e.key === '_') {
        nudgeIntensity(-INTENSITY_STEP)
      } else if (e.key === 'n' || e.key === 'N') {
        actions.current.nextStep()
      } else if (e.key === 'r' || e.key === 'R') {
        actions.current.toggleRadio()
      } else if (e.key === 't' || e.key === 'T') {
        actions.current.toggleClock()
      } else if ((e.key === 's' || e.key === 'S') && bridge) {
        actions.current.screenshot(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirmEnd, panelOpen])

  const paused = status === 'paused'
  const showControls = controlsVisible || paused || status === 'waiting' || panelOpen

  return (
    <div className={`ride-screen ${showControls ? '' : 'hide-cursor'}`}>
      <canvas ref={canvasRef} className="world-canvas" />
      {loading && <LoadingScreen step={loading.step} done={loading.done} leaving={loading.leaving} />}
      <ErrorBoundary fallback={<div className="ride-warnings"><span className="ride-warning">The ride display hit an error. Your ride is still recording; end it with Esc.</span></div>}>
        {/* Banners and the finish card go below the training panel, not over it. */}
        <HUD
          controls={
            <button
              className={`ride-control ride-panel-toggle ${showControls ? 'visible' : ''}`}
              onClick={() => setPanelOpen((v) => !v)}
              aria-expanded={panelOpen}
              aria-controls="ride-panel"
            >
              Controls
            </button>
          }
        >
          {status === 'waiting' && !confirmEnd && (
            <div className="ride-banner">
              <strong>Start pedalling to begin</strong>
              <span>The clock starts with your first pedal stroke.</span>
            </div>
          )}
          {finish && !confirmEnd && <FinishCard {...finish} />}
          {status === 'autopaused' && !confirmEnd && !finish && (
            <div className="ride-banner">
              <strong>Auto-paused</strong>
              <span>Pedal to carry on.</span>
            </div>
          )}
        </HUD>
      </ErrorBoundary>
      <DeviceWarnings />
      <aside id="ride-panel" className={`ride-panel ${panelOpen ? 'open' : ''}`} aria-hidden={!panelOpen}>
        <div className="ride-panel-header">
          <span>Ride controls</span>
          <button className="ride-panel-close" onClick={() => setPanelOpen(false)} aria-label="Close controls">×</button>
        </div>
        <button className="ride-control" onClick={togglePause} disabled={status === 'waiting'}>
          {paused ? 'Resume' : 'Pause'} <kbd>Space</kbd>
        </button>
        <button className="ride-control" onClick={() => setConfirmEnd(true)}>End ride <kbd>Esc</kbd></button>
        {training && (
          <>
            <button className="ride-control" onClick={toggleErg} aria-pressed={ergMode}>ERG {ergMode ? 'on' : 'off'} <kbd>E</kbd></button>
            <span className="ride-control-group" role="group" aria-label="Training intensity">
              <button className="ride-control" onClick={() => nudgeIntensity(-INTENSITY_STEP)} aria-label="Easier by 5 %">− <kbd>-</kbd></button>
              <span className="ride-control-value">{Math.round(intensity * 100)} %</span>
              <button className="ride-control" onClick={() => nudgeIntensity(INTENSITY_STEP)} aria-label="Harder by 5 %">+ <kbd>+</kbd></button>
            </span>
            <button className="ride-control" onClick={nextStep}>{workout?.test ? 'End test' : 'Skip step'} <kbd>N</kbd></button>
          </>
        )}
        <button className="ride-control" onClick={toggleRadio} aria-pressed={radioOn}>Radio {radioOn ? 'on' : 'off'} <kbd>R</kbd></button>
        <button className="ride-control" onClick={toggleClock} aria-pressed={!hideClock}>Clock {hideClock ? 'off' : 'on'} <kbd>T</kbd></button>
        {bridge && <button className="ride-control" onClick={() => screenshot(true)}>Screenshot <kbd>S</kbd></button>}
        <button className="ride-control" onClick={toggleFullscreen}>Fullscreen <kbd>F</kbd></button>
      </aside>
      {debug && <DebugOverlay engine={engineRef} world={worldRef} />}
      {paused && !confirmEnd && (
        <div className="overlay-center">
          <div className="overlay-card pause-card">
            <RouteMap />
            <div className="pause-side">
              <h2>Paused</h2>
              <p>The clock is stopped.</p>
              <div className="pause-stats">
                <ElapsedTime />
                <RouteProgress />
                <ElevationGain />
              </div>
              <div className="modal-actions">
                <button className="ghost-button" onClick={() => setConfirmEnd(true)}>End ride</button>
                <button className="primary-button" onClick={togglePause}>Resume (Space)</button>
              </div>
            </div>
          </div>
        </div>
      )}
      {confirmEnd && (
        <div className="overlay-center">
          <div className="overlay-card">
            <h2>End ride?</h2>
            <p>{isDemo ? "Demo rides aren't saved to your history."
              : shortRide ? `Rides shorter than ${Math.ceil(minDistanceM)} m are test rides and aren't saved to your history.`
              : 'The ride is saved to your history. You can upload it to Strava next.'}</p>
            <div className="modal-actions">
              <button className="ghost-button" onClick={() => setConfirmEnd(false)}>Keep riding (Esc)</button>
              <button className="primary-button" onClick={endRide}>End ride (Enter)</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const PANEL_CLOSE_MS = 400 // the panel's fade-out (--duration-slow) plus a frame or two

/** Captures the window into the ride's screenshots; false if it failed or the desktop app isn't there. */
async function takeScreenshot(auto: boolean): Promise<boolean> {
  if (!bridge) return false
  const atS = RideStore.getState().elapsedS
  try {
    ScreenshotStore.getState().add(await bridge.captureScreen(), atS, auto)
    return true
  } catch (e) {
    console.warn('Screenshot failed', e)
    return false
  }
}

/**
 * Takes the automatic screenshots (see screenshots.ts) on moving time, only while riding (not
 * paused or auto-paused) and while nothing covers the ride; a covered one waits until it's clear.
 */
function startAutoScreenshots(covered: () => boolean): () => void {
  let taken = 0
  let busy = false
  return RideStore.subscribe((s) => {
    const due = nextAutoShotS(taken)
    if (busy || due === null || s.status !== 'riding' || s.elapsedS < due || covered()) return
    busy = true
    taken++
    void takeScreenshot(true).finally(() => { busy = false })
  })
}

const LIGHTING_UPDATE_MS = 30_000

/**
 * Sky and light follow the sun at the route's location right now, and the weather there
 * (fetched once per ride; until it arrives, or without a connection, the sky is clear).
 */
function startLiveWorld(world: WorldScene, at: { lat: number; lon: number }, snapshot?: Weather | null): () => void {
  const { practice, outing } = RouteStore.getState().meta
  if (practice || outing?.powerW !== undefined) snapshot = null
  if (snapshot === undefined) void WeatherStore.getState().load(at.lat, at.lon)
  else WeatherStore.getState().useSnapshot(snapshot)
  const apply = () => {
    const sun = sunPosition(new Date(), at.lat, at.lon)
    const { weather } = WeatherStore.getState()
    world.setLighting(computeLighting(sun.elevationDeg, sun.azimuthDeg, weather))
    world.setPrecipitation(weather?.precipitation ?? 'none', weather?.precipitationMmH ?? 0)
    world.setWind(weather)
  }
  apply()
  const unsubscribe = WeatherStore.subscribe((s, prev) => { if (s.weather !== prev.weather) apply() })
  const timer = setInterval(apply, LIGHTING_UPDATE_MS)
  return () => {
    clearInterval(timer)
    unsubscribe()
    WeatherStore.getState().clear()
  }
}

/** True while the mouse has moved in the last `idleMs`. */
function useMouseActivity(idleMs: number): boolean {
  const [active, setActive] = useState(true)
  useEffect(() => {
    let timer = setTimeout(() => setActive(false), idleMs)
    const onMove = () => {
      setActive(true)
      clearTimeout(timer)
      timer = setTimeout(() => setActive(false), idleMs)
    }
    window.addEventListener('mousemove', onMove)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('mousemove', onMove)
    }
  }, [idleMs])
  return active
}

const FINISH_CARD_MS = 12_000 // the card's fade-out in CSS ends with this

/** The latest crossing of the finish line while its card is up (which lap, and its time); null otherwise. */
function useFinishCard(): { lap: number; timeS: number } | null {
  const finishes = RideStore((s) => s.finishesS)
  const [gone, setGone] = useState(finishes) // the crossings whose card has come and gone
  useEffect(() => {
    if (finishes === gone) return
    const timer = setTimeout(() => setGone(finishes), FINISH_CARD_MS)
    return () => clearTimeout(timer)
  }, [finishes, gone])
  const n = finishes.length
  if (finishes === gone || !n) return null
  return { lap: n, timeS: finishes[n - 1] - (finishes[n - 2] ?? 0) }
}

/** Over the line: the route's name, the lap's time, and how to carry on or stop. */
function FinishCard({ lap, timeS }: { lap: number; timeS: number }) {
  const name = RouteStore((s) => s.name)
  return (
    <div className="finish-card" role="status">
      <span className="hud-label">{lap > 1 ? `${name} · Lap ${lap}` : name}</span>
      <strong>Finish!</strong>
      <span className="finish-time">{fmtDuration(timeS)}</span>
      <span className="finish-hint">Keep pedalling for another lap, or end the ride with Esc.</span>
    </div>
  )
}

/** A pill for every device that was connected when the ride started and isn't now. */
function DeviceWarnings() {
  const devices = DeviceStore((s) => s.devices)
  const powerMissing = RideStore((s) => s.powerMissing)
  const [atStart] = useState(() =>
    (Object.keys(DeviceStore.getState().devices) as DeviceType[]).filter((t) => DeviceStore.getState().devices[t].status === 'connected'),
  )
  const lost = atStart.filter((t) => devices[t].status !== 'connected')
  if (!lost.length && !powerMissing) return null
  return (
    <div className="ride-warnings" role="status">
      {powerMissing && <span className="ride-warning">Waiting for power data</span>}
      {lost.map((t) => (
        <span key={t} className="ride-warning">
          {DEVICE_LABEL[t]} {devices[t].status === 'disconnected' ? 'disconnected' : 'reconnecting…'}
        </span>
      ))}
    </div>
  )
}

function DebugOverlay({ engine, world }: { engine: React.RefObject<RideEngine | null>; world: React.RefObject<WorldScene | null> }) {
  const [, force] = useState(0)
  useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), 250)
    return () => clearInterval(id)
  }, [])
  const dev = DeviceStore.getState()
  const route = RouteStore.getState()
  const circuit = world.current?.circuitCounts
  const venue = world.current?.venueCounts
  const settChunks = world.current?.settChunks
  const vines = world.current?.vineCounts
  const dbg = engine.current?.debug
  const src = getActiveSource()
  const power = resolveReading('power')
  const cadence = resolveReading('cadence')
  const heartRate = resolveReading('heartRate')
  const rows: [string, string][] = [
    ['fps', (world.current?.fps ?? 0).toFixed(0)],
    ['source', `${dev.sourceMode}${src instanceof MockSensorSource ? ` (${src.behaviour})` : ''}`],
    ['power / cad / hr', `${power?.value ?? '—'} W / ${cadence?.value ?? '—'} rpm / ${heartRate?.value ?? '—'} bpm`],
    ['power data age', power ? `${((Date.now() - power.atMs) / 1000).toFixed(1)} s` : 'no signal'],
    ['speed', `${(dbg?.speedMs ?? 0).toFixed(2)} m/s`],
    ['route grade (current)', `${route.currentGradient().toFixed(2)} %`],
    ['look-ahead target', `${(dbg?.targetGrade ?? 0).toFixed(2)} %`],
    ['last commanded grade', `${(dbg?.commandedGrade ?? 0).toFixed(2)} %`],
    ['wind (along the road)', WeatherStore.getState().weather ? `${(dbg?.headwindMs ?? 0).toFixed(1)} m/s ${(dbg?.headwindMs ?? 0) >= 0 ? 'head' : 'tail'}` : 'off'],
    ['ERG target', dbg?.ergTargetW == null ? 'off (road gradient)' : `${dbg.ergTargetW} W${dbg.ergReleased ? ' (released: rider stalled)' : WorkoutStore.getState().ergActive ? '' : ' (not accepted)'}`],
    ['distance / index', `${route.currentDistanceM.toFixed(1)} m / ${route.currentIndex}`],
    ['samples logged', String(metricsBuffer.length)],
  ]
  if (venue) rows.push(['gates / turbines / tracks / finishes', `${venue.gates} / ${venue.turbines} / ${venue.tracks} / ${venue.finishes}`])
  if (settChunks !== undefined) rows.push(['regional paving chunks', String(settChunks)])
  if (vines) rows.push(['vine pieces / posts', `${vines.pieces} / ${vines.posts}`])
  if (circuit) rows.push(
    ['kerbs / fence panels / marshal posts', `${circuit.kerbs} / ${circuit.panels} / ${circuit.marshals}`],
    ['pits / stands', `${circuit.pit ?? 0} / ${circuit.stand ?? 0}`],
  )
  return (
    <div className="debug-overlay">
      {rows.map(([k, v]) => (
        <div key={k}><span>{k}</span><b>{v}</b></div>
      ))}
    </div>
  )
}
