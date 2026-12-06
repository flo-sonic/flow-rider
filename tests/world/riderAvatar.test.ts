import { describe, expect, it } from 'vitest'
import { RiderAvatar } from '../../src/world/RiderAvatar'

/** Crank turns after `seconds` of frames at `fps`, pedalling at `rpm`. */
function turns(rpm: number, fps: number, seconds: number): number {
  const rider = new RiderAvatar()
  const crank = (rider as unknown as { crank: { rotation: { x: number } } }).crank
  for (let i = 0; i < fps * seconds; i++) rider.update(1 / fps, 8, rpm)
  return crank.rotation.x / (2 * Math.PI)
}

describe('rider avatar pedalling', () => {
  it.each([[60, 90], [30, 90], [8, 90], [4, 60], [60, 120]])('turns the cranks at the ridden cadence (%i fps, %i rpm)', (fps, rpm) => {
    expect(turns(rpm, fps, 10)).toBeCloseTo((rpm / 60) * 10, 6)
  })

  it('stops the cranks without cadence', () => {
    expect(turns(0, 60, 5)).toBe(0)
  })
})
