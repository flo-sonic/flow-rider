import { beforeEach, describe, expect, it } from 'vitest'
import { metricsBuffer, type RideSample } from '../../src/ride/MetricsBuffer'
import { currentSnapshot, parseSnapshot, restoreRide } from '../../src/ride/recovery'
import { RouteStore } from '../../src/route/RouteStore'
import { DeviceStore } from '../../src/sensors/DeviceStore'
import { WorkoutStore } from '../../src/workout/WorkoutStore'
import { WORKOUTS } from '../../src/workout/workouts'

const samples = (n: number, stepM = 8): RideSample[] =>
  Array.from({ length: n }, (_, i) => ({
    timestampS: 1000 + i, power: 200, speedKmh: 30, cadence: 90, heartRate: 0,
    distanceM: i * stepM, elevationM: i * 0.5, gradient: 5, lat: 45, lon: 6,
  }))

const points = [
  { distanceFromStartM: 0, elevationM: 700, gradientPercent: 8, lat: 45, lon: 6, x: 0, z: 0 },
  { distanceFromStartM: 1000, elevationM: 780, gradientPercent: 8, lat: 45.01, lon: 6, x: 0, z: 1000 },
]

function rideInProgress(n: number) {
  DeviceStore.getState().setSourceMode('ble')
  RouteStore.getState().load(points, 'Test climb', { id: 'test' })
  WorkoutStore.setState({ workout: WORKOUTS[0], adjustments: [{ atS: 30, intensity: 0.95 }] })
  metricsBuffer.clear()
  for (const s of samples(n)) metricsBuffer.push(s)
}

describe('ride recovery snapshot', () => {
  beforeEach(() => rideInProgress(60))

  it('round-trips the ride, its route and its training through JSON', () => {
    const snap = currentSnapshot(5000)!
    const back = parseSnapshot(JSON.stringify(snap))!
    expect(back).toEqual(snap)
    expect(back).toMatchObject({ routeName: 'Test climb', savedAtMs: 5000, workout: { id: WORKOUTS[0].id } })
    expect(back.samples).toHaveLength(60)
  })

  it('restores a timed full lap independently of the trailing ride samples', () => {
    metricsBuffer.bestLap = { routeLengthM: 1000, stepS: 4.9, distanceM: Array.from({ length: 22 }, (_, i) => 1000 * i / 21) }
    const snap = parseSnapshot(JSON.stringify(currentSnapshot()))!
    metricsBuffer.clear()
    restoreRide(snap)
    expect(metricsBuffer.bestLap).toEqual(snap.bestLap)
    expect(metricsBuffer.bestLap?.distanceM.at(-1)).toBe(1000)
  })

  it('takes no snapshot of a demo ride or before the first recorded second', () => {
    DeviceStore.getState().setSourceMode('mock')
    expect(currentSnapshot()).toBeNull()
    DeviceStore.getState().setSourceMode('ble')
    metricsBuffer.clear()
    expect(currentSnapshot()).toBeNull()
  })

  it('offers nothing for a cleared, damaged or test-ride-length snapshot', () => {
    const good = JSON.stringify(currentSnapshot())
    expect(parseSnapshot('')).toBeNull()
    expect(parseSnapshot(null)).toBeNull()
    expect(parseSnapshot(good.slice(0, good.length / 2))).toBeNull() // half-written file
    expect(parseSnapshot(JSON.stringify({ ...currentSnapshot(), v: 2 }))).toBeNull()
    expect(parseSnapshot(JSON.stringify({ ...currentSnapshot(), samples: [{ timestampS: 'x' }] }))).toBeNull()
    expect(parseSnapshot(JSON.stringify({ ...currentSnapshot(), samples: samples(10, 1) }))).toBeNull() // 9 m: a test ride
  })

  it('restores the ride as the one that just ended', () => {
    const snap = parseSnapshot(JSON.stringify(currentSnapshot()))!
    RouteStore.getState().load([], '')
    WorkoutStore.setState({ workout: null, adjustments: [] })
    metricsBuffer.clear()
    restoreRide(snap)
    expect(RouteStore.getState()).toMatchObject({ name: 'Test climb', meta: { id: 'test' }, points })
    expect(WorkoutStore.getState()).toMatchObject({ workout: { id: WORKOUTS[0].id }, adjustments: [{ atS: 30, intensity: 0.95 }] })
    expect(metricsBuffer.samples).toEqual(samples(60))
  })
})
