import { beforeEach, describe, expect, it } from 'vitest'
import { RideStore } from '../../src/ride/RideStore'

const TICK_S = 1 / 60
const ride = (power: number, seconds: number) => {
  for (let i = 0; i < Math.round(seconds / TICK_S); i++) {
    RideStore.getState().addSample({ dtS: TICK_S, power, speedMs: 8, cadence: 90, heartRate: 140, gradient: 0, distanceM: 0, elevationM: 0 })
  }
}

describe('1 s power', () => {
  beforeEach(() => RideStore.getState().reset())

  it('softens a short dip from a gear change', () => {
    ride(250, 5)
    ride(100, 0.25) // easing off for a shift
    const { power, power1s } = RideStore.getState()
    expect(power).toBe(100)
    expect(power1s).toBeGreaterThan(205)
  })

  it('catches up with a new effort within a second', () => {
    ride(200, 5)
    ride(400, 1)
    expect(RideStore.getState().power1s).toBeGreaterThan(390)
    expect(RideStore.getState().power3s).toBeLessThan(300)
  })
})
