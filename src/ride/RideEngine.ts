import { createGradePID } from '../physics/PIDController'
import { computeSpeed } from '../physics/SpeedModel'
import { sampleRoute } from '../route/RouteBuilder'
import { RouteStore } from '../route/RouteStore'
import { DeviceStore } from '../sensors/DeviceStore'
import type { SensorSource } from '../sensors/SensorSource'
import { physicsConfig } from '../settings/SettingsStore'
import type { WorldScene } from '../world/WorldScene'
import { metricsBuffer } from './MetricsBuffer'
import { RideStore } from './RideStore'

const TRAINER_COMMAND_INTERVAL_MS = 1000
const LOOK_AHEAD_S = 5
const STALE_DATA_MS = 5000 // BLE: hold the last reading this long, then zero
const MAX_TICK_MS = 250 // a backgrounded window must not teleport the rider
const FALLBACK_TICK_MS = 250 // rAF stops while the window is hidden; a timer keeps the ride going

export interface EngineDebug { targetGrade: number; commandedGrade: number; speedMs: number; stale: boolean }

/**
 * Main loop: requestAnimationFrame (~60 fps) for physics + world, 1 Hz for trainer grade
 * commands and the per-second metrics log. Chromium pauses rAF while the window is covered
 * or minimized, but the rider keeps pedalling, so a timer ticks the engine whenever no frame
 * has run for a while.
 */
export class RideEngine {
  readonly debug: EngineDebug = { targetGrade: 0, commandedGrade: 0, speedMs: 0, stale: false }
  private lastTickMs = 0
  private trainerCommandAccumMs = 0
  private sampleAccumMs = 0
  private raf = 0
  private fallback: ReturnType<typeof setInterval> | undefined
  private paused = false
  private pid = createGradePID()

  constructor(
    private readonly world: WorldScene,
    private readonly source: SensorSource | null,
    private readonly onFinish: () => void,
  ) {}

  start(): void {
    RideStore.getState().setStatus('riding')
    this.lastTickMs = 0
    this.raf = requestAnimationFrame(this.loop)
    this.fallback = setInterval(() => {
      const now = performance.now()
      if (now - this.lastTickMs >= FALLBACK_TICK_MS) this.tick(now)
    }, FALLBACK_TICK_MS)
  }

  stop(): void {
    cancelAnimationFrame(this.raf)
    clearInterval(this.fallback)
    this.raf = 0
  }

  pause(): void {
    this.paused = true
    RideStore.getState().setStatus('paused')
  }

  resume(): void {
    this.paused = false
    RideStore.getState().setStatus('riding')
  }

  get isPaused(): boolean {
    return this.paused
  }

  private loop = (nowMs: number) => {
    this.raf = requestAnimationFrame(this.loop)
    this.tick(nowMs)
  }

  private tick(nowMs: number): void {
    if (this.lastTickMs === 0) this.lastTickMs = nowMs // first tick: dt = 0
    const dtMs = Math.max(0, Math.min(MAX_TICK_MS, nowMs - this.lastTickMs)) // timer and rAF clocks can interleave
    this.lastTickMs = nowMs
    const dtS = dtMs / 1000
    const route = RouteStore.getState()

    if (this.paused) {
      this.world.tick(dtMs, { distanceM: route.currentDistanceM, speedMs: 0, cadence: 0 })
      return
    }

    const dev = DeviceStore.getState()
    const stale = dev.sourceMode === 'ble' && Date.now() - dev.lastDataAtMs > STALE_DATA_MS
    const power = stale ? 0 : dev.power
    const cadence = stale ? 0 : dev.cadence
    const heartRate = stale ? 0 : dev.heartRate
    const gradient = route.currentGradient()

    const speedMs = computeSpeed(power, gradient, physicsConfig(), this.debug.speedMs)
    route.advance(speedMs * dtS)
    const distanceM = RouteStore.getState().currentDistanceM
    const pos = sampleRoute(route.points, distanceM)

    RideStore.getState().addSample({ dtS, power, speedMs, cadence, heartRate, gradient, distanceM, elevationM: pos.elevationM })
    Object.assign(this.debug, { speedMs, stale })

    this.sampleAccumMs += dtMs
    if (this.sampleAccumMs >= 1000) {
      this.sampleAccumMs -= 1000
      metricsBuffer.push({
        timestampS: Math.floor(Date.now() / 1000),
        power, speedKmh: speedMs * 3.6, cadence, heartRate, distanceM,
        elevationM: pos.elevationM, gradient, lat: pos.lat, lon: pos.lon,
      })
    }

    this.trainerCommandAccumMs += dtMs
    if (this.trainerCommandAccumMs >= TRAINER_COMMAND_INTERVAL_MS) {
      this.trainerCommandAccumMs = 0
      const target = RouteStore.getState().lookAheadGradient(LOOK_AHEAD_S, speedMs)
      const cmd = this.pid.update(target, this.debug.commandedGrade, 1.0)
      this.debug.targetGrade = target
      this.debug.commandedGrade = cmd
      // No-op in demo mode. A failed write is logged and the ride carries on.
      this.source?.setGrade(cmd).catch((e) => console.warn('Trainer grade write failed:', e))
    }

    this.world.tick(dtMs, { distanceM, speedMs, cadence })

    if (RouteStore.getState().finished) {
      this.stop()
      RideStore.getState().setStatus('finished')
      this.onFinish()
    }
  }
}
