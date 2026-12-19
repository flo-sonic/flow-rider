import { describe, expect, it } from 'vitest'
import { DEFAULT_PHYSICS, stepSpeed } from '../../src/physics/SpeedModel'
import { bearingDeg, headwindMs } from '../../src/physics/wind'
import { estimateRideTimeS } from '../../src/route/estimate'
import { PRESETS } from '../../src/route/presets'
import { buildGhostTrace, ghostDistanceAt, ghostLapTimeS, ghostTimeAt, isGhostTrace, sameRoute } from '../../src/ride/ghost'
import { toRecord, parseRides } from '../../src/ride/history'
import type { RideSample } from '../../src/ride/MetricsBuffer'
import { buildPacingPlan, buildPowerPlan, parseDuration, planDistanceAt, planPowerAt, planTimeAt } from '../../src/ride/pacing'
import { buildRoute, type Waypoint } from '../../src/route/RouteBuilder'

/** Straight north, 10 m spacing, elevation from a function of distance. */
const route = (n: number, elevation: (m: number) => number) =>
  buildRoute(Array.from({ length: n }, (_, i): Waypoint => ({ lat: 45 + (i * 10) / 111_195, lon: 6, elevationM: elevation(i * 10) })))

const samples = (n: number, speedMs: number): RideSample[] =>
  Array.from({ length: n }, (_, i) => ({
    timestampS: 1000 + i, power: 200, speedKmh: speedMs * 3.6, cadence: 90, heartRate: 0,
    distanceM: (i + 1) * speedMs, elevationM: 0, gradient: 0, lat: 0, lon: 0,
  }))

// Replay with the rider’s speed step on a finer clock than the solver.
function replay(points: ReturnType<typeof route>, watts: number[], wind: number, direction: number): number {
  const dt = 0.05
  const headwinds = points.map((_, i) => headwindMs(wind, direction, bearingDeg(points, i)))
  const finish = points.at(-1)!.distanceFromStartM
  let i = 0
  let speed = 0
  let distance = 0
  for (let t = 0; t < 24 * 3600; t += dt) {
    speed = stepSpeed(speed, watts[i], points[i].gradientPercent, DEFAULT_PHYSICS, dt, headwinds[i])
    const next = distance + speed * dt
    if (next >= finish) return t + (finish - distance) / speed
    distance = next
    while (distance >= points[i + 1].distanceFromStartM) i++
  }
  return Infinity
}

describe('ghost trace', () => {
  const trace = buildGhostTrace(samples(100, 8), 500)!

  it('records distance every 5 s of moving time', () => {
    expect(trace.stepS).toBe(5)
    expect(trace.distanceM.slice(0, 3)).toEqual([0, 40, 80])
    expect(trace.distanceM).toHaveLength(21)
  })

  it('replays position and time, interpolating between entries', () => {
    expect(ghostDistanceAt(trace, 12.5)).toBeCloseTo(100)
    expect(ghostTimeAt(trace, 100)).toBeCloseTo(12.5)
    expect(ghostLapTimeS(trace)).toBeCloseTo(62.5)
    expect(ghostDistanceAt(trace, 100)).toBe(800) // the last entry exactly
    expect(ghostDistanceAt(trace, 101)).toBeNull() // its ride is over
    expect(ghostTimeAt(trace, 801)).toBeNull() // it never got that far
  })

  it('keeps the finish in a recovered trace even when the last 5-second step is incomplete', () => {
    const trace = buildGhostTrace(samples(102, 10), 1020)!
    expect(trace.distanceM.at(-1)).toBe(1020)
    expect(ghostLapTimeS(trace)).toBeCloseTo(102, 9)
  })

  it('belongs to the same route within 1 % of its length', () => {
    expect(sameRoute(trace, 503)).toBe(true)
    expect(sameRoute(trace, 520)).toBe(false)
  })

  it('needs at least one step of riding', () => {
    expect(buildGhostTrace(samples(3, 8), 500)).toBeNull()
  })

  it('is kept with the ride in the history, and a malformed one is dropped on load', () => {
    const r = toRecord(samples(100, 8), 'Test climb', undefined, undefined, trace)!
    expect(isGhostTrace(r.ghost)).toBe(true)
    const [loaded] = parseRides([r])
    expect(loaded.ghost).toEqual(trace)
    const [bad] = parseRides([{ ...r, ghost: { routeLengthM: 500, stepS: 5, distanceM: ['x'] } }])
    expect(bad).not.toHaveProperty('ghost')
  })
})

describe('pacing plan', () => {
  // 1 km flat, 1 km at 8 %, 1 km flat.
  const points = route(301, (m) => (m < 1000 ? 0 : m < 2000 ? (m - 1000) * 0.08 : 80))

  it('uses the displayed power to arrive at the target, including momentum and wind', () => {
    const wind = { windSpeedMs: 6, windFromDeg: 0 }
    const plan = buildPacingPlan(points, 600, DEFAULT_PHYSICS, wind)!
    expect(plan.feasible).toBe(true)
    expect(plan.powerW.every((w) => w % 5 === 0)).toBe(true)
    expect(Math.abs(plan.totalS - 600)).toBeLessThan(3)
    expect(replay(points, plan.powerW, wind.windSpeedMs, wind.windFromDeg)).toBeCloseTo(plan.totalS, 0)
  })

  it('replays all ten presets in calm and four wind directions within the time tolerance', () => {
    for (const { id, points } of PRESETS) {
      const target = 60 * Math.round(estimateRideTimeS(points, 190, DEFAULT_PHYSICS) / 60)
      for (const [speed, direction] of [[0, 0], [6, 0], [6, 90], [6, 180], [6, 270]]) {
        const plan = buildPacingPlan(points, target, DEFAULT_PHYSICS, { windSpeedMs: speed, windFromDeg: direction })!
        const actual = replay(points, plan.powerW, speed, direction)
        expect(Math.abs(actual - target), `${id}, wind ${speed} m/s from ${direction}°`).toBeLessThan(Math.max(10, target * 0.005))
        expect(Math.abs(actual - plan.totalS), id).toBeLessThan(2)
      }
    }
  }, 45_000)

  it('keeps the same power budget in wind and caps every displayed target', () => {
    const cap = 175
    const calm = buildPowerPlan(points, 170, DEFAULT_PHYSICS, null, cap)!
    const wind = { windSpeedMs: 6, windFromDeg: 0 }
    const windy = buildPowerPlan(points, 170, DEFAULT_PHYSICS, wind, cap)!
    expect(windy.powerW).toEqual(calm.powerW)
    expect(Math.max(...windy.powerW)).toBe(cap)
    expect(windy.totalS).toBeGreaterThan(calm.totalS)
    expect(replay(points, windy.powerW, wind.windSpeedMs, wind.windFromDeg)).toBeCloseTo(windy.totalS, 0)
    const capped = buildPacingPlan(points, 60, DEFAULT_PHYSICS, wind, cap)!
    expect(capped.feasible).toBe(false)
    expect(Math.max(...capped.powerW)).toBe(cap)
  })

  it('shares the same split trajectory for power, time and the pace partner', () => {
    const config = { ...DEFAULT_PHYSICS, riderMassKg: 105, CdA: 0.4 }
    const plan = buildPowerPlan(points, 180, config, { windSpeedMs: 5, windFromDeg: 0 }, 250)!
    for (const distance of [150, 1000, 1700, 2000, 2700]) {
      const t = planTimeAt(plan, points, distance)
      expect(planDistanceAt(plan, points, t)).toBeCloseTo(distance, 5)
    }
  })

  it('pushes on the climb and eases on the flats', () => {
    const plan = buildPacingPlan(points, 600, DEFAULT_PHYSICS)!
    const flat = planPowerAt(plan, points, 300)
    const climb = planPowerAt(plan, points, 1500)
    expect(climb).toBeGreaterThan(flat * 1.15)
    expect(climb).toBeLessThanOrEqual(Math.round((plan.baseW * 1.2) / 5) * 5 + 5)
  })

  it('a faster target needs more power', () => {
    expect(buildPacingPlan(points, 500, DEFAULT_PHYSICS)!.averageW).toBeGreaterThan(buildPacingPlan(points, 700, DEFAULT_PHYSICS)!.averageW)
  })

  it('says so when the target is out of reach', () => {
    expect(buildPacingPlan(points, 60, DEFAULT_PHYSICS)!.feasible).toBe(false)
  })

  it('maps time and distance both ways, repeating each lap', () => {
    const plan = buildPacingPlan(points, 600, DEFAULT_PHYSICS)!
    const lapS = plan.timeS[plan.timeS.length - 1]
    expect(planTimeAt(plan, points, 3000)).toBeCloseTo(lapS)
    expect(planTimeAt(plan, points, 4500)).toBeCloseTo(lapS + planTimeAt(plan, points, 1500))
    expect(planDistanceAt(plan, points, planTimeAt(plan, points, 1234))).toBeCloseTo(1234, 1)
    expect(planDistanceAt(plan, points, lapS + 10)).toBeCloseTo(3000 + planDistanceAt(plan, points, 10), 1)
  })
})

describe('target time input', () => {
  it('reads minutes, m:ss and h:mm:ss', () => {
    expect(parseDuration('42')).toBe(2520)
    expect(parseDuration(' 42:30 ')).toBe(2550)
    expect(parseDuration('1:05:00')).toBe(3900)
  })

  it('rejects anything else', () => {
    for (const t of ['', 'abc', '42:75', '0', '1:2:3:4', '-5']) expect(parseDuration(t)).toBeNull()
  })
})
