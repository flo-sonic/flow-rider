import { describe, expect, it } from 'vitest'
import { CLIMB_THRESHOLD_M, climbedAt } from '../../src/route/climbing'
import { buildRoute, routeStats, type Waypoint } from '../../src/route/RouteBuilder'

describe('climbing', () => {
  it('ignores height noise on a flat road', () => {
    const wobble = Array.from({ length: 500 }, (_, i) => 500 + Math.sin(i) * 0.8 + (i % 7) * 0.2)
    expect(climbedAt(wobble).at(-1)).toBe(0)
  })

  it('counts a rise once it passes the threshold, from the low point', () => {
    expect(climbedAt([100, 99, 101, 103]).at(-1)).toBe(4) // 99 -> 103
    expect(climbedAt([100, 100 + CLIMB_THRESHOLD_M - 0.5, 100]).at(-1)).toBe(0)
  })

  it('counts every metre of a real climb as it happens', () => {
    expect(climbedAt([0, 2, 4, 5, 6, 7])).toEqual([0, 0, 4, 5, 6, 7])
  })

  it('needs a real dip before a new climb counts', () => {
    // up 10, down 3 (not a descent), up 3 again: only the new height above 10 counts
    expect(climbedAt([0, 10, 7, 12]).at(-1)).toBe(12)
    // up 10, down 6, up 6: two climbs
    expect(climbedAt([0, 10, 4, 10]).at(-1)).toBe(16)
  })

  it('gives a noisy recorded flat route next to no climbing', () => {
    // ~5 km due north, 10 m spacing, heights wobbling ±1 m around 500 m
    const wp: Waypoint[] = Array.from({ length: 500 }, (_, i) => ({
      lat: 45 + i * 9e-5, lon: 6, elevationM: 500 + Math.sin(i * 1.7) + Math.cos(i * 0.9) * 0.5,
    }))
    expect(routeStats(buildRoute(wp)).elevationGainM).toBe(0)
  })
})
