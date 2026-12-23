import { createGradePID } from '../physics/PIDController'
import { bearingDeg, headwindMs, windGradePercent } from '../physics/wind'
import { stepSpeed } from '../physics/SpeedModel'
import { sampleRoute } from '../route/RouteBuilder'
import { RouteStore } from '../route/RouteStore'
import { DeviceStore, resolveReading } from '../sensors/DeviceStore'
import type { SensorSource } from '../sensors/SensorSource'
import { physicsConfig, SettingsStore } from '../settings/SettingsStore'
import { WeatherStore } from '../weather/WeatherStore'
import type { WorldScene } from '../world/WorldScene'
import { WorkoutStore, ergTargetW } from '../workout/WorkoutStore'
import { ErgGuard, type ErgGuardInput } from '../workout/ergGuard'
import { compactLapTrace, ghostLapTimeS, LapRecorder } from './ghost'
import { metricsBuffer } from './MetricsBuffer'
import { PacerStore, pacerDistanceAt } from './PacerStore'
import { RideStore } from './RideStore'
import { initialMotion, nextMotion, type Motion } from './autoPause'
import { crossingFraction } from './sectionPractice'
import { SegmentTimer } from './segmentTimer'
import { StandDetector } from './standDetector'

const TRAINER_COMMAND_INTERVAL_MS = 1000
const LOOK_AHEAD_S = 5
const MAX_TICK_MS = 250 // a backgrounded window must not teleport the rider
const FALLBACK_TICK_MS = 250 // rAF stops while the window is hidden; a timer keeps the ride going

export interface EngineDebug {
  targetGrade: number; commandedGrade: number; ergTargetW: number | null; speedMs: number; stale: boolean
  ergReleased: boolean // the stall guard let go of ERG: the rider stalled or stopped
  headwindMs: number // at rider height, along the road: > 0 headwind
}

/**
 * Main loop: requestAnimationFrame (~60 fps) for physics + world, 1 Hz for trainer grade
 * commands and the per-second metrics log. Chromium pauses rAF while the window is covered
 * or minimized, but the rider keeps pedalling, so a timer ticks the engine whenever no frame
 * has run for a while.
 */
export class RideEngine {
  readonly debug: EngineDebug = { targetGrade: 0, commandedGrade: 0, ergTargetW: null, speedMs: 0, stale: false, headwindMs: 0, ergReleased: false }
  private lastTickMs = 0
  private trainerCommandAccumMs = 0
  private sampleAccumMs = 0
  private raf = 0
  private fallback: ReturnType<typeof setInterval> | undefined
  private running = false
  private command: Promise<void> | null = null
  private commandGeneration = 0
  private sentTrainerCommand = false
  private paused = false // paused by the rider (as opposed to auto-paused)
  private motion: Motion = initialMotion()
  private pid = createGradePID()
  private stand = new StandDetector() // the avatar stands up when the rider does
  private ergGuard = new ErgGuard()
  private practiceStartS: number | null = null
  private laps: LapRecorder | null = null
  private raceLastLap = false

  constructor(
    private readonly world: WorldScene,
    private readonly source: SensorSource | null,
  ) {}

  /** Starts the loop. The clock and the recording start with the first pedal stroke. */
  start(): void {
    this.running = true
    this.motion = initialMotion()
    const { points, currentDistanceM, meta } = RouteStore.getState()
    const lapM = points.length ? points[points.length - 1].distanceFromStartM : 0
    // A lap trace needs a continuous ride from the start to the finish.
    this.practiceStartS = null
    if (meta.practice) metricsBuffer.practice = {
      section: meta.practice, routeId: meta.id, routeLengthM: lapM, timeS: null, entrySpeedMs: null,
    }
    this.laps = !meta.practice && currentDistanceM === 0 && lapM > 0 &&
      (!meta.outing || meta.outing.endM === lapM) ? new LapRecorder(lapM) : null
    this.raceLastLap = !!this.laps && !meta.outing && !PacerStore.getState().pacer && !WorkoutStore.getState().workout
    RideStore.getState().setStatus('waiting')
    const pacer = PacerStore.getState().pacer
    metricsBuffer.pacing = pacer?.kind === 'plan' ? { ...pacer.pacing } : null
    this.lastTickMs = 0
    this.raf = requestAnimationFrame(this.loop)
    this.fallback = setInterval(() => {
      const now = performance.now()
      if (now - this.lastTickMs >= FALLBACK_TICK_MS) this.tick(now)
    }, FALLBACK_TICK_MS)
  }

  stop(): void {
    if (!this.running) return
    this.running = false
    this.releaseTrainer()
    cancelAnimationFrame(this.raf)
    clearInterval(this.fallback)
    this.raf = 0
    if (this.raceLastLap) PacerStore.setState({ pacer: null }) // the lap ghost belongs to this ride only
  }

  end(): void {
    this.stop()
    const route = RouteStore.getState()
    const last = metricsBuffer.samples.at(-1)
    // Keep the exact free-ride endpoint even if End was pressed between samples.
    if (!route.meta.practice && !WorkoutStore.getState().workout && last && route.totalDistanceM > last.distanceM) {
      const here = sampleRoute(route.points, route.currentDistanceM)
      Object.assign(last, { distanceM: route.totalDistanceM, elevationM: here.elevationM, lat: here.lat, lon: here.lon })
    }
  }

  pause(): void {
    this.paused = true
    this.releaseTrainer()
    RideStore.getState().setStatus('paused')
  }

  resume(): void {
    this.paused = false
    RideStore.getState().setStatus(this.motion.state)
  }

  get isPaused(): boolean {
    return this.paused
  }

  private loop = (nowMs: number) => {
    this.raf = requestAnimationFrame(this.loop)
    this.tick(nowMs)
  }

  /**
   * Training in ERG mode: the trainer holds the step's target power. Otherwise (free ride,
   * ERG off, sprints, or a trainer without ERG) it simulates the road's gradient. When the
   * rider stalls or stops in ERG, the stall guard rides a flat road until they spin again.
   * A failed write is logged and the ride carries on.
   */
  private commandTrainer(grade: number, rider: Omit<ErgGuardInput, 'targetW'>): void {
    const source = this.source
    if (!source || this.command || (source.mode === 'ble' && !DeviceStore.getState().trainerConnected)) return
    const generation = this.commandGeneration
    const current = () => generation === this.commandGeneration
    this.sentTrainerCommand = true
    const ergW = ergTargetW()
    this.debug.ergTargetW = ergW
    if (ergW === null) this.ergGuard.reset()
    const released = ergW !== null && this.ergGuard.update(TRAINER_COMMAND_INTERVAL_MS / 1000, { ...rider, targetW: ergW })
    this.debug.ergReleased = released
    if (WorkoutStore.getState().ergReleased !== released) WorkoutStore.setState({ ergReleased: released })
    const sendGrade = () => source.setGrade(released ? 0 : grade, current)
    const done = ergW === null || released
      ? sendGrade().then(() => false)
      : source.setTargetPower(ergW, current).then(async (ok) => {
          if (!ok && current()) await sendGrade()
          return ok
        })
    const command = done.then(
      (erg) => {
        if (!current()) return
        if (WorkoutStore.getState().ergActive !== erg) WorkoutStore.setState({ ergActive: erg })
        this.setControl(erg ? 'erg' : released ? 'flat' : 'road')
      },
      (e) => {
        if (!current()) return
        WorkoutStore.setState({ ergActive: false })
        if (RideStore.getState().trainerControl !== 'unavailable') console.warn('Trainer command failed:', e)
        this.setControl('unavailable')
      },
    ).finally(() => { if (this.command === command) this.command = null })
    this.command = command
  }

  private setControl(trainerControl: ReturnType<typeof RideStore.getState>['trainerControl']) {
    if (RideStore.getState().trainerControl !== trainerControl) RideStore.setState({ trainerControl })
  }

  private releaseTrainer(): void {
    this.commandGeneration++
    WorkoutStore.setState({ ergActive: false })
    const source = this.source
    if (!source || !this.sentTrainerCommand) return
    this.sentTrainerCommand = false
    const generation = this.commandGeneration
    const release = Promise.resolve(this.command).then(async () => {
      if (source.mode === 'ble' && !DeviceStore.getState().trainerConnected) return
      await source.setGrade(0)
      if (generation === this.commandGeneration) this.setControl('flat')
    }).catch((e) => {
      if (generation === this.commandGeneration) this.setControl('unavailable')
      console.warn('Could not release trainer resistance:', e)
    }).finally(() => { if (this.command === release) this.command = null })
    this.command = release
  }

  private tick(nowMs: number): void {
    if (this.lastTickMs === 0) this.lastTickMs = nowMs // first tick: dt = 0
    const dtMs = Math.max(0, Math.min(MAX_TICK_MS, nowMs - this.lastTickMs)) // timer and rAF clocks can interleave
    this.lastTickMs = nowMs
    let dtS = dtMs / 1000
    const route = RouteStore.getState()

    if (this.paused) {
      this.stand.reset()
      this.world.tick(dtMs, { distanceM: route.currentDistanceM, speedMs: 0, cadence: 0, ghostDistanceM: this.ghostRouteM() })
      return
    }

    const dev = DeviceStore.getState()
    const now = Date.now()
    const powerReading = resolveReading('power', now, dev)
    const cadenceReading = resolveReading('cadence', now, dev)
    const stale = dev.sourceMode === 'ble' && powerReading === undefined
    const power = powerReading?.value ?? 0
    const cadence = cadenceReading?.value ?? 0
    const heartRate = resolveReading('heartRate', now, dev)?.value ?? 0
    const powerSource = powerReading?.source ?? null
    const ride = RideStore.getState()
    if (ride.powerMissing !== stale || ride.powerSource !== powerSource) RideStore.setState({ powerMissing: stale, powerSource })
    if (!dev.trainerConnected && dev.sourceMode === 'ble') this.setControl('idle')
    const gradient = route.currentGradient()

    // Live weather: the wind along the road (a crosswind adds nothing).
    const pacer = PacerStore.getState().pacer
    const weather = pacer?.kind === 'plan' ? pacer.weather : WeatherStore.getState().weather
    const config = pacer?.kind === 'plan' ? pacer.config : physicsConfig()
    const headwind = weather ? headwindMs(weather.windSpeedMs, weather.windFromDeg, bearingDeg(route.points, route.currentIndex)) : 0
    this.debug.headwindMs = headwind

    // Momentum: when the rider stops pedalling the bike rolls on and slows down gradually.
    let speedMs = stepSpeed(this.debug.speedMs, power, gradient, config, dtS, headwind)
    const motion = nextMotion(this.motion, { power, cadence, speedMs, dtMs })
    if (motion.state !== this.motion.state) RideStore.getState().setStatus(motion.state)
    this.motion = motion
    if (motion.state !== 'riding') speedMs = 0

    // Trainer commands also run while waiting / auto-paused: the first pedal stroke should
    // already meet the road's resistance.
    this.trainerCommandAccumMs += dtMs
    if (this.trainerCommandAccumMs >= TRAINER_COMMAND_INTERVAL_MS) {
      this.trainerCommandAccumMs = 0
      // The wind's drag is sent as extra (or less) gradient, so it is felt in the legs.
      const road = RouteStore.getState().lookAheadGradient(LOOK_AHEAD_S, speedMs)
      const target = Math.max(-30, Math.min(30, road + windGradePercent(speedMs, headwind, config)))
      const cmd = this.pid.update(target, this.debug.commandedGrade, 1.0)
      this.debug.targetGrade = target
      this.debug.commandedGrade = cmd
      this.commandTrainer(cmd, { power, cadence: stale ? null : cadenceReading?.value ?? null })
    }

    const standing = this.stand.update(dtS, power, cadence)
    if (motion.state !== 'riding') {
      // Nothing is recorded until the rider is moving again.
      Object.assign(this.debug, { speedMs, stale })
      this.world.tick(dtMs, { distanceM: route.currentDistanceM, speedMs: 0, cadence, ghostDistanceM: this.ghostRouteM() })
      return
    }

    // Bounded rides end on the line. An ordinary ride wraps and keeps going.
    const practice = metricsBuffer.practice
    const nextM = route.currentDistanceM + speedMs * dtS
    const stopM = practice?.section.endM ?? route.meta.outing?.endM
    const endFraction = stopM === undefined ? null : crossingFraction(route.currentDistanceM, nextM, stopM)
    if (practice && this.practiceStartS === null) {
      const entry = crossingFraction(route.currentDistanceM, nextM, practice.section.startM)
      if (entry !== null) {
        this.practiceStartS = RideStore.getState().elapsedS + dtS * entry
        RideStore.setState({ practiceStartS: this.practiceStartS })
        practice.entrySpeedMs = this.debug.speedMs + (speedMs - this.debug.speedMs) * entry
      }
    }
    if (endFraction !== null) dtS *= endFraction
    route.advance(endFraction !== null && stopM !== undefined ? stopM - route.currentDistanceM : speedMs * dtS)
    const { currentDistanceM: routeM, totalDistanceM: distanceM, lap } = RouteStore.getState()
    const pos = sampleRoute(route.points, routeM)
    RideStore.getState().addSample({ dtS, power, speedMs, cadence, heartRate, gradient, distanceM, elevationM: pos.elevationM })
    if (lap > route.lap) {
      // Over the finish line: it was crossed routeM ago, during this tick.
      const ride = RideStore.getState()
      ride.crossFinish(Math.max(ride.finishesS[ride.finishesS.length - 1] ?? 0, ride.elapsedS - routeM / speedMs))
      if (metricsBuffer.pacing && metricsBuffer.pacing.actualS === undefined) metricsBuffer.pacing.actualS = RideStore.getState().finishesS[0]
      this.world.celebrateFinish()
    }
    SegmentTimer.getState().update(routeM, RideStore.getState().elapsedS, route.points[route.points.length - 1].distanceFromStartM)
    Object.assign(this.debug, { speedMs, stale })
    const boundedLap = !!route.meta.outing && endFraction !== null && this.laps !== null
    const lastLap = this.laps?.update(RideStore.getState().elapsedS, boundedLap ? 1 : lap, boundedLap ? 0 : routeM)
    if (lastLap) {
      const best = metricsBuffer.bestLap
      if (!best || ghostLapTimeS(lastLap.trace)! < ghostLapTimeS(best)!) {
        metricsBuffer.bestLap = compactLapTrace(lastLap.trace)
      }
      if (this.raceLastLap) {
        const { lap: n, ...ghost } = lastLap
        PacerStore.setState({ pacer: { kind: 'ghost', label: `Lap ${n}`, ...ghost } })
        this.world.setGhost(true)
      }
    }

    this.sampleAccumMs += dtS * 1000
    if (this.sampleAccumMs >= 1000 || endFraction !== null) {
      this.sampleAccumMs %= 1000
      const sample = {
        timestampS: Math.floor(Date.now() / 1000),
        power, ...(dev.sourceMode === 'mock' ? { simulated: true as const } : {}), ...(stale ? { powerMissing: true as const } : {}), speedKmh: speedMs * 3.6, cadence, heartRate, distanceM,
        elevationM: pos.elevationM, gradient, lat: pos.lat, lon: pos.lon,
      }
      const last = metricsBuffer.samples.at(-1)
      if (endFraction !== null && last?.timestampS === sample.timestampS) metricsBuffer.samples[metricsBuffer.length - 1] = sample
      else metricsBuffer.push(sample)
    }

    if (endFraction !== null) {
      if (practice && this.practiceStartS !== null) practice.timeS = RideStore.getState().elapsedS - this.practiceStartS
      RideStore.getState().setStatus('finished')
      this.stop()
    }

    const effort = power / Math.max(1, SettingsStore.getState().ftpW)
    this.world.tick(dtMs, { distanceM: routeM, speedMs, cadence, ghostDistanceM: this.ghostRouteM(), standing, effort })
  }

  /** The pace partner's position on the route (within its lap), or null without one. */
  private ghostRouteM(): number | null {
    const pacer = PacerStore.getState().pacer
    if (!pacer) return null
    const total = pacerDistanceAt(pacer, RideStore.getState().elapsedS)
    const points = RouteStore.getState().points
    const lap = points.length ? points[points.length - 1].distanceFromStartM : 0
    return total === null || lap <= 0 ? null : total % lap
  }
}
