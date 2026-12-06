import { describe, expect, it } from 'vitest'
import { DURATION_S, FINISH_HOLD_S, FPS, flyoverTimeline } from '../../src/flyover/timeline'
import type { RideSample } from '../../src/ride/MetricsBuffer'

function ride(seconds: number, speedMs = 5): RideSample[] {
  return Array.from({ length: seconds }, (_, i) => ({
    timestampS: 1_700_000_000 + i, power: i % 2 ? 300 : 100, speedKmh: speedMs * 3.6, cadence: 90,
    heartRate: 140, distanceM: i * speedMs, elevationM: i, gradient: 4, lat: 45, lon: 6,
  }))
}

describe('flyoverTimeline', () => {
  it('is exactly 30 s of frames, the ride over the first 26 s, then a hold at the finish', () => {
    const samples = ride(3600)
    const frames = flyoverTimeline(samples, 100_000)
    expect(frames).toHaveLength(DURATION_S * FPS)
    const riding = (DURATION_S - FINISH_HOLD_S) * FPS
    expect(frames[0].rideS).toBe(0)
    expect(frames[riding - 1].rideS).toBe(3599)
    expect(frames[riding - 1].distanceM).toBeCloseTo(samples[3599].distanceM)
    expect(frames[riding - 1].finish).toBe(0)
    expect(frames.at(-1)!.rideS).toBe(3599)
    expect(frames.at(-1)!.finish).toBe(1)
  })

  it('moves at a steady rate of ride time, interpolating between samples', () => {
    const frames = flyoverTimeline(ride(60), 100_000)
    expect(frames[1].rideS).toBeGreaterThan(0)
    expect(frames[1].rideS).toBeLessThan(1) // a short ride: several frames per sample
    expect(frames[1].distanceM).toBeCloseTo(frames[1].rideS * 5)
    for (let i = 1; i < frames.length; i++) expect(frames[i].rideS).toBeGreaterThanOrEqual(frames[i - 1].rideS)
  })

  it('averages power over the ride time a frame stands for', () => {
    const frames = flyoverTimeline(ride(3600), 100_000)
    // 1 h in 26 s: each frame stands for about 4.6 s of alternating 100 / 300 W.
    for (const f of frames.slice(1, 50)) {
      expect(f.power).toBeGreaterThanOrEqual(150)
      expect(f.power).toBeLessThanOrEqual(250)
    }
  })

  it('places the rider within the lap, staying at the top at the end of a lap', () => {
    const samples = ride(201) // 0..1000 m
    const frames = flyoverTimeline(samples, 400)
    const mid = frames.find((f) => f.distanceM > 500)!
    expect(mid.routeM).toBeCloseTo(mid.distanceM - 400)
    expect(frames.at(-1)!.distanceM).toBeCloseTo(1000)
    expect(frames.at(-1)!.routeM).toBeCloseTo(200)
    expect(flyoverTimeline(ride(81), 400).at(-1)!.routeM).toBe(400) // 400 m ridden: at the top, not back at 0
  })

  it('copes with a one-sample ride', () => {
    const frames = flyoverTimeline(ride(1), 1000)
    expect(frames).toHaveLength(DURATION_S * FPS)
    expect(frames.every((f) => f.rideS === 0 && f.distanceM === 0)).toBe(true)
  })
})
