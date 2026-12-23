import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RideEngine } from '../../src/ride/RideEngine'
import { RideStore } from '../../src/ride/RideStore'
import { metricsBuffer } from '../../src/ride/MetricsBuffer'
import { ghostLapTimeS } from '../../src/ride/ghost'
import { PacerStore } from '../../src/ride/PacerStore'
import { buildRoute } from '../../src/route/RouteBuilder'
import { RouteStore } from '../../src/route/RouteStore'
import { PRESETS } from '../../src/route/presets'
import type { SensorSource } from '../../src/sensors/SensorSource'
import { DeviceStore } from '../../src/sensors/DeviceStore'
import type { WorldScene } from '../../src/world/WorldScene'

const world = { tick() {}, celebrateFinish() {}, setGhost() {} } as unknown as WorldScene

describe('RideEngine sensor and finish recording', () => {
  let engine: RideEngine
  let frame: FrameRequestCallback
  let clockMs: number

  beforeEach(() => {
    vi.useFakeTimers({ now: 1000 })
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frame = cb; return 1 })
    vi.stubGlobal('cancelAnimationFrame', () => {})
    clockMs = 1
    RideStore.getState().reset()
    metricsBuffer.clear()
    DeviceStore.getState().setSourceMode('ble')
    PacerStore.setState({ pacer: null })
    RouteStore.getState().load(buildRoute([{ lat: 45, lon: 6 }, { lat: 45.00185, lon: 6 }]), 'Test loop')
    engine = new RideEngine(world, null)
    engine.start()
  })

  afterEach(() => {
    engine.stop()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  function step(power?: number) {
    if (power !== undefined) DeviceStore.getState().setReading({ power }, 'power')
    DeviceStore.getState().setReading({ heartRate: 142 }, 'heartrate')
    vi.setSystemTime(1000 + clockMs)
    frame(clockMs)
    clockMs += 50
  }

  it('logs a dropout, then resumes with fresh power while heart rate stays live', () => {
    step(240)
    while (clockMs < 12000) step()
    expect(metricsBuffer.samples.at(-1)).toMatchObject({ power: 0, powerMissing: true, heartRate: 142 })
    expect(RideStore.getState().powerMissing).toBe(true)
    while (clockMs < 13200) step(200)
    expect(metricsBuffer.samples.at(-1)).toMatchObject({ power: 200, heartRate: 142 })
    expect(metricsBuffer.samples.at(-1)).not.toHaveProperty('powerMissing')
  })

  it('lets one trainer command finish before flattening and never replays the skipped grades', async () => {
    engine.stop()
    DeviceStore.getState().setDevice('trainer', 'connected')
    let acknowledge!: () => void
    const setGrade = vi.fn<(grade: number) => Promise<void>>()
      .mockImplementationOnce(() => new Promise<void>((resolve) => { acknowledge = resolve }))
      .mockResolvedValue(undefined)
    engine = new RideEngine(world, { mode: 'ble', setGrade } as unknown as SensorSource)
    engine.start()
    while (clockMs < 3500) step(200)
    expect(setGrade).toHaveBeenCalledTimes(1)
    engine.pause()
    acknowledge()
    await vi.advanceTimersByTimeAsync(0)
    expect(setGrade).toHaveBeenCalledTimes(2)
    expect(setGrade).toHaveBeenLastCalledWith(0)
    expect(RideStore.getState().trainerControl).toBe('flat')
  })

  it('celebrates once at the first Roubaix pass and once after another full lap', () => {
    engine.stop()
    const route = PRESETS.find(r => r.id === 'paris-roubaix')!
    const start = 15280
    RouteStore.getState().load(route.points, route.name, { id: route.id, surfaces: route.surfaces }, start)
    const celebrate = vi.spyOn(world, 'celebrateFinish')
    try {
      engine.start()
      for (const lap of [1, 2]) {
        while (RouteStore.getState().lap < lap && clockMs < 3600000) step(280)
        const { totalDistanceM, currentDistanceM } = RouteStore.getState()
        expect(totalDistanceM - currentDistanceM).toBeCloseTo(lap * route.distanceM - start, 5)
        expect(currentDistanceM).toBeLessThan(2)
        expect(RideStore.getState().finishesS).toHaveLength(lap)
        expect(celebrate).toHaveBeenCalledTimes(lap)
      }
    } finally { celebrate.mockRestore() }
  }, 30000)

  it('saves the faster second lap immediately at the line with an existing pacer', () => {
    const pacer = { kind: 'ghost' as const, label: 'Previous ride', trace: { routeLengthM: 205, stepS: 5, distanceM: [0, 20] } }
    // Restart with a pace partner already selected.
    engine.stop()
    PacerStore.setState({ pacer })
    engine.start()
    while (RouteStore.getState().lap < 1 && clockMs < 120000) step(130)
    const [first] = RideStore.getState().finishesS
    expect(ghostLapTimeS(metricsBuffer.bestLap!)).toBeCloseTo(first, 7)
    while (RouteStore.getState().lap < 2 && clockMs < 240000) step(280)
    const [, second] = RideStore.getState().finishesS
    expect(ghostLapTimeS(metricsBuffer.bestLap!)).toBeCloseTo(second - first, 7)
    expect(second - first).toBeLessThan(first)
    expect(PacerStore.getState().pacer).toBe(pacer)
  })
  it('times and clamps a section ending at the route finish without creating a full-lap ghost', () => {
    engine.stop()
    const { points } = RouteStore.getState()
    const finish = points.at(-1)!.distanceFromStartM
    RouteStore.getState().load(points, 'Practice', { practice: { startM: 50, endM: finish } })
    engine.start()
    while (RideStore.getState().status !== 'finished' && clockMs < 120000) step(200)
    expect(RideStore.getState().status).toBe('finished')
    expect(RouteStore.getState()).toMatchObject({ currentDistanceM: finish, lap: 0 })
    expect(metricsBuffer.practice?.timeS).toBeGreaterThan(0)
    expect(metricsBuffer.practice?.timeS).toBeLessThan(RideStore.getState().elapsedS)
    expect(metricsBuffer.practice?.entrySpeedMs).toBeGreaterThan(0)
    expect(metricsBuffer.samples.at(-1)?.distanceM).toBeCloseTo(finish, 8)
    expect(metricsBuffer.bestLap).toBeNull()
  })

  it('starts a new activity at the bookmark and records only the final stretch', () => {
    engine.stop()
    const { points } = RouteStore.getState()
    const endM = points.at(-1)!.distanceFromStartM
    const startM = endM - 40
    RouteStore.getState().load(points, 'Continued road', { outing: { startM, endM } })
    engine.start()
    expect(RouteStore.getState()).toMatchObject({ currentDistanceM: startM, totalDistanceM: 0 })
    while (RideStore.getState().status !== 'finished' && clockMs < 120000) step(200)
    expect(RideStore.getState().status).toBe('finished')
    expect(RouteStore.getState()).toMatchObject({ currentDistanceM: endM, lap: 0, totalDistanceM: 40 })
    expect(metricsBuffer.samples.at(-1)?.distanceM).toBe(40)
    expect(metricsBuffer.bestLap).toBeNull()
    expect(metricsBuffer.practice).toBeNull()
  })

  it('keeps an exact lap trace when a time-based plan covers the whole road', () => {
    engine.stop()
    const { points } = RouteStore.getState()
    const endM = points.at(-1)!.distanceFromStartM
    RouteStore.getState().load(points, 'Planned full route', { outing: { startM: 0, endM, powerW: 200 } })
    engine.start()
    while (RideStore.getState().status !== 'finished' && clockMs < 120000) step(200)
    expect(RideStore.getState().status).toBe('finished')
    expect(ghostLapTimeS(metricsBuffer.bestLap!)).toBeCloseTo(RideStore.getState().elapsedS, 7)
  })

})
