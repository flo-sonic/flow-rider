import { describe, expect, it } from 'vitest'
import { findClimbs } from '../../src/radio/climbs'
import { climbAt, route } from './helpers'

describe('findClimbs', () => {
  it('finds a single climb with its length and grade', () => {
    const [c, ...rest] = findClimbs(route(20_000, climbAt(8000, 7200, 7)))
    expect(rest).toHaveLength(0)
    expect(c.startM).toBeGreaterThanOrEqual(7900)
    expect(c.startM).toBeLessThanOrEqual(8100)
    expect(c.lengthM).toBeGreaterThan(7000)
    expect(c.lengthM).toBeLessThan(7400)
    expect(c.avgGrade).toBeCloseTo(7, 0)
  })

  it('ignores rollers and false flats', () => {
    expect(findClimbs(route(20_000, (d) => 100 + 8 * Math.sin(d / 300)))).toHaveLength(0) // 16 m rollers
    expect(findClimbs(route(20_000, (d) => 100 + d * 0.015))).toHaveLength(0) // 1.5 % drag
  })

  it('keeps a climb together over a short dip, and splits two separate climbs', () => {
    const dip = (d: number) => climbAt(2000, 3000, 6)(d) - (d > 3400 && d < 3600 ? 6 : 0)
    expect(findClimbs(route(10_000, dip))).toHaveLength(1)
    const two = (d: number) => climbAt(2000, 1500, 6)(d) - climbAt(4000, 1500, 6)(d) + climbAt(7000, 1500, 6)(d) + 100
    expect(findClimbs(route(12_000, two))).toHaveLength(2)
  })

  it('reports the steepest part', () => {
    const elev = (d: number) => climbAt(1000, 3000, 5)(d) + Math.min(Math.max(d - 3500, 0), 500) * 0.06
    const [c] = findClimbs(route(6000, elev))
    expect(c.maxGrade).toBeGreaterThan(10)
    expect(c.maxGradeAtM).toBeGreaterThan(3200)
  })
})
