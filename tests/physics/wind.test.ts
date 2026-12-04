import { describe, expect, it } from 'vitest'
import { DEFAULT_PHYSICS, computeSpeed } from '../../src/physics/SpeedModel'
import { RIDER_HEIGHT_WIND_FACTOR, bearingDeg, headwindMs, windGradePercent } from '../../src/physics/wind'
import { buildRoute } from '../../src/route/RouteBuilder'

/** Bisection on P = v (m g (sin + Crr cos) + 0.5 rho CdA (v + w)|v + w|), independent of the model. */
function referenceSpeed(P: number, grade: number, w: number, m = 83, CdA = 0.32, Crr = 0.004) {
  const th = Math.atan(grade / 100)
  const power = (v: number) => v * (m * 9.81 * (Math.sin(th) + Crr * Math.cos(th)) + 0.5 * 1.225 * CdA * (v + w) * Math.abs(v + w))
  let lo = Math.max(0, -w) // past the point where the air stops pushing, power rises with speed
  let hi = 25
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2
    if (power(mid) < P) lo = mid
    else hi = mid
  }
  return lo
}

describe('speed in wind', () => {
  it('matches the reference for head- and tailwinds on flats and climbs', () => {
    for (const [P, g, w] of [[200, 0, 3], [200, 0, -3], [250, 6, 4], [150, 3, -5], [300, 0, 8]]) {
      expect(computeSpeed(P, g, DEFAULT_PHYSICS, 0, w)).toBeCloseTo(referenceSpeed(P, g, w), 3)
    }
  })

  it('a headwind slows you, a tailwind speeds you up, no wind is the usual model', () => {
    const calm = computeSpeed(200, 0, DEFAULT_PHYSICS)
    expect(computeSpeed(200, 0, DEFAULT_PHYSICS, 0, 4)).toBeLessThan(calm)
    expect(computeSpeed(200, 0, DEFAULT_PHYSICS, 0, -4)).toBeGreaterThan(calm)
    expect(computeSpeed(200, 0, DEFAULT_PHYSICS, 0, 0)).toBe(calm)
  })

  it('a strong tailwind carries a coasting rider along on the flat', () => {
    const v = computeSpeed(0, 0, DEFAULT_PHYSICS, 0, -6)
    expect(v).toBeGreaterThan(0)
    expect(v).toBeLessThan(6) // never faster than the wind itself without pedalling
  })

  it('stays within the speed limit', () => {
    expect(computeSpeed(2000, -20, DEFAULT_PHYSICS, 0, -10)).toBeLessThanOrEqual(25)
  })
})

describe('wind along the road', () => {
  it('bearing of a route segment, clockwise from north', () => {
    const north = buildRoute([{ lat: 45, lon: 6 }, { lat: 45.01, lon: 6 }])
    const east = buildRoute([{ lat: 45, lon: 6 }, { lat: 45, lon: 6.01 }])
    expect(bearingDeg(north, 0)).toBeCloseTo(0, 1)
    expect(bearingDeg(east, 0)).toBeCloseTo(90, 1)
  })

  it('wind from ahead is a headwind, from behind a tailwind, from the side nothing', () => {
    expect(headwindMs(10, 0, 0)).toBeCloseTo(10 * RIDER_HEIGHT_WIND_FACTOR)
    expect(headwindMs(10, 180, 0)).toBeCloseTo(-10 * RIDER_HEIGHT_WIND_FACTOR)
    expect(headwindMs(10, 90, 0)).toBeCloseTo(0)
  })

  it('the trainer feels a headwind as extra gradient and a tailwind as less', () => {
    expect(windGradePercent(10, 0, DEFAULT_PHYSICS)).toBe(0)
    // 5 m/s headwind at 10 m/s: 0.5·1.225·0.32·(225 − 100) = 24.5 N = 3 % of 83 kg · g
    expect(windGradePercent(10, 5, DEFAULT_PHYSICS)).toBeCloseTo(3.0, 1)
    expect(windGradePercent(10, -5, DEFAULT_PHYSICS)).toBeLessThan(0)
  })
})
