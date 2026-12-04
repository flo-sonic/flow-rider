import { describe, expect, it } from 'vitest'
import { DEFAULT_PHYSICS, computeSpeed, stepSpeed } from '../../src/physics/SpeedModel'

const ride = (v0: number, P: number, grade: number, seconds: number, wind = 0, dt = 1 / 60) => {
  let v = v0
  for (let t = 0; t < seconds; t += dt) v = stepSpeed(v, P, grade, DEFAULT_PHYSICS, dt, wind)
  return v
}

describe('stepSpeed (momentum)', () => {
  it('keeps rolling after the rider stops pedalling on the flat', () => {
    const v0 = computeSpeed(200, 0, DEFAULT_PHYSICS) // ~34 km/h
    expect(ride(v0, 0, 0, 1)).toBeGreaterThan(v0 - 0.5)
    expect(ride(v0, 0, 0, 5)).toBeGreaterThan(6) // still > 20 km/h after 5 s
    expect(ride(v0, 0, 0, 300)).toBeLessThan(0.5) // but does come to a stop
  })

  it('converges to the steady-state speed at constant power', () => {
    for (const [P, g, w] of [[200, 0, 0], [200, 8, 0], [0, -8, 0], [250, 2, 4]]) {
      expect(ride(0, P, g, 600, w)).toBeCloseTo(computeSpeed(P, g, DEFAULT_PHYSICS, 0, w), 1)
    }
  })

  it('starts from a standstill without blowing up and never rolls backwards', () => {
    expect(ride(0, 300, 0, 1)).toBeGreaterThan(1)
    expect(ride(0, 300, 0, 1)).toBeLessThan(6)
    expect(ride(0, 0, 0, 10)).toBe(0)
    expect(ride(0, 0, 10, 10)).toBe(0)
    expect(ride(5, -500, 0, 0.1)).toBeLessThanOrEqual(5)
  })

  it('is independent of the frame rate', () => {
    expect(ride(9, 0, 0, 3, 0, 0.25)).toBeCloseTo(ride(9, 0, 0, 3, 0, 1 / 120), 2)
  })
})
