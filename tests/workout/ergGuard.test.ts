import { describe, expect, it } from 'vitest'
import { ErgGuard } from '../../src/workout/ergGuard'

/** Runs `seconds` one-second updates with the same input; returns the last answer. */
const ride = (g: ErgGuard, seconds: number, power: number, cadence: number | null, targetW = 250) => {
  let released = false
  for (let i = 0; i < seconds; i++) released = g.update(1, { targetW, power, cadence })
  return released
}

describe('ErgGuard', () => {
  it('holds ERG while the rider spins', () => {
    const g = new ErgGuard()
    expect(ride(g, 60, 250, 85)).toBe(false)
  })

  it('releases after 2 s below 40 rpm, not on a single low reading', () => {
    const g = new ErgGuard()
    expect(ride(g, 1, 240, 35)).toBe(false)
    expect(ride(g, 1, 250, 80)).toBe(false) // the dip passed: the count starts again
    expect(ride(g, 1, 230, 30)).toBe(false)
    expect(ride(g, 1, 200, 25)).toBe(true)
  })

  it('releases when the rider stops pedalling', () => {
    const g = new ErgGuard()
    expect(ride(g, 2, 0, 0)).toBe(true)
  })

  it('takes over again after 3 s at 60 rpm or more', () => {
    const g = new ErgGuard()
    ride(g, 3, 0, 0)
    expect(ride(g, 2, 150, 70)).toBe(true)
    expect(ride(g, 1, 150, 50)).toBe(true) // still too slow: the count starts again
    expect(ride(g, 2, 150, 65)).toBe(true)
    expect(ride(g, 1, 150, 65)).toBe(false)
  })

  it('judges by power without a cadence reading', () => {
    const g = new ErgGuard()
    expect(ride(g, 5, 200, null)).toBe(false) // 80 % of the target: grinding, but not stalled
    expect(ride(g, 2, 60, null)).toBe(true) // under 30 %
    expect(ride(g, 3, 130, null)).toBe(false) // over 50 % again
  })

  it('reset forgets a release', () => {
    const g = new ErgGuard()
    ride(g, 2, 0, 0)
    g.reset()
    expect(g.released).toBe(false)
    expect(ride(g, 1, 250, 85)).toBe(false)
  })
})
