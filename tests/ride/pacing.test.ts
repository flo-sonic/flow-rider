import { describe, expect, it } from 'vitest'
import { DEFAULT_PHYSICS, computeSpeed } from '../../src/physics/SpeedModel'
import { buildGhostTrace, ghostDistanceAt, ghostLapTimeS, ghostTimeAt, isGhostTrace, sameRoute } from '../../src/ride/ghost'
import { toRecord, parseRides } from '../../src/ride/history'
import type { RideSample } from '../../src/ride/MetricsBuffer'
import { buildPacingPlan, parseDuration, planDistanceAt, planPowerAt, planTimeAt } from '../../src/ride/pacing'
import { buildRoute, type Waypoint } from '../../src/route/RouteBuilder'

/** Straight north, 10 m spacing, elevation from a function of distance. */
const route = (n: number, elevation: (m: number) => number) =>
  buildRoute(Array.from({ length: n }, (_, i): Waypoint => ({ lat: 45 + (i * 10) / 111_195, lon: 6, elevationM: elevation(i * 10) })))

const samples = (n: number, speedMs: number): RideSample[] =>
  Array.from({ length: n }, (_, i) => ({
    timestampS: 1000 + i, power: 200, speedKmh: speedMs * 3.6, cadence: 90, heartRate: 0,
    distanceM: (i + 1) * speedMs, elevationM: 0, gradient: 0, lat: 0, lon: 0,
  }))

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

  it('arrives on the target time when the plan is ridden with the ride\'s speed model', () => {
    const plan = buildPacingPlan(points, 600, DEFAULT_PHYSICS)!
    expect(plan.feasible).toBe(true)
    let t = 0
    let v = 0
    for (let i = 0; i < points.length - 1; i++) {
      v = computeSpeed(plan.powerW[i], points[i].gradientPercent, DEFAULT_PHYSICS, v)
      t += (points[i + 1].distanceFromStartM - points[i].distanceFromStartM) / v
    }
    expect(t).toBeCloseTo(600, 0)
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
