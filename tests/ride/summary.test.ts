import { describe, expect, it } from 'vitest'
import { caloriesFromWork, normalizedPower, powerCurve, summarize } from '../../src/ride/summary'
import type { RideSample } from '../../src/ride/MetricsBuffer'

describe('ride summary', () => {
  it('normalized power equals average power for a steady ride', () => {
    expect(normalizedPower(Array(600).fill(200))).toBe(200)
  })

  it('normalized power exceeds average power for intervals', () => {
    const intervals = Array.from({ length: 1200 }, (_, i) => (Math.floor(i / 60) % 2 ? 100 : 300))
    expect(normalizedPower(intervals)).toBeGreaterThan(200)
  })

  it('power curve finds the best window and skips durations longer than the ride', () => {
    const power = [100, 100, 400, 500, 100, 100]
    const curve = powerCurve(power, [1, 2, 10])
    expect(curve).toEqual([
      { durationS: 1, watts: 500 },
      { durationS: 2, watts: 450 },
      { durationS: 10, watts: null },
    ])
  })

  it('summarises totals, excluding zero HR and coasting cadence', () => {
    const samples: RideSample[] = [0, 1, 2, 3].map((i) => ({
      timestampS: 1000 + i, power: 200, speedKmh: 30, cadence: i === 3 ? 0 : 90, heartRate: i === 0 ? 0 : 140,
      distanceM: i * 8, elevationM: 100 + (i === 2 ? -1 : i), gradient: 1, lat: 0, lon: 0,
    }))
    const s = summarize(samples)
    expect(s.movingTimeS).toBe(4)
    expect(s.avgHeartRate).toBe(140)
    expect(s.avgCadence).toBe(90)
    expect(s.distanceM).toBe(24)
    expect(s.elevationGainM).toBe(4) // +1 (under the climbing threshold), -2, +4 from the low point
  })

  it('estimates calories from the work done (about 1 kcal per kJ)', () => {
    expect(caloriesFromWork(1_000_000)).toBe(996) // 1000 kJ at 24 % efficiency
    const samples: RideSample[] = Array.from({ length: 3600 }, (_, i) => ({
      timestampS: i, power: 200, speedKmh: 30, cadence: 90, heartRate: 0,
      distanceM: i * 8, elevationM: 0, gradient: 0, lat: 0, lon: 0,
    }))
    expect(summarize(samples).calories).toBe(caloriesFromWork(720_000)) // 200 W for an hour = 720 kJ
  })
})
