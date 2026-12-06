import { describe, expect, it } from 'vitest'
import { buildRoute } from '../../src/route/RouteBuilder'
import { edgeScale, slotCentres, slotsNear } from '../../src/world/slotWindow'

// A hairpin: 1 km north, turn, 1 km back south 60 m to the east (1° lat ≈ 111 km).
const route = buildRoute([
  { lat: 45, lon: 6 },
  { lat: 45 + 1000 / 111_195, lon: 6 },
  { lat: 45 + 1000 / 111_195, lon: 6 + 60 / 78_630 },
  { lat: 45, lon: 6 + 60 / 78_630 },
])

describe('slot window', () => {
  it('includes the road above a hairpin that is far ahead on the route but close by', () => {
    const centres = slotCentres(route, 10)
    // At the start: the return leg (route distance ~1060-2060 m) passes 60 m away.
    const near = slotsNear(centres, centres[0], centres[1], 200)
    const far = near.filter((n) => n.slot * 10 > 1500)
    expect(far.length).toBeGreaterThan(10)
    expect(near[0].dist).toBeLessThanOrEqual(near[near.length - 1].dist) // nearest first
    expect(near.every((n) => n.dist <= 200)).toBe(true)
  })

  it('grows objects in at the edge of the window', () => {
    expect(edgeScale(500, 500, 100)).toBe(0)
    expect(edgeScale(450, 500, 100)).toBeCloseTo(0.5)
    expect(edgeScale(400, 500, 100)).toBe(1)
    expect(edgeScale(10, 500, 100)).toBe(1)
  })
})
