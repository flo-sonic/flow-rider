import { describe, expect, it } from 'vitest'
import { DEFAULT_PHYSICS } from '../../src/physics/SpeedModel'
import { PRESETS } from '../../src/route/presets'
import { planRide } from '../../src/route/ridePlanner'

const alpe = PRESETS.find(({ id }) => id === 'alpe-dhuez')!

describe('time-based route planning', () => {
  it('chooses a numbered bend that fits a 45-minute slot with 5 minutes in reserve', () => {
    const plan = planRide(alpe.points, alpe.hairpins, 150, DEFAULT_PHYSICS, 40 * 60, 'bottom')
    expect(plan).toMatchObject({ startM: 0, bend: 14, powerW: 150 })
    expect(plan!.timeS / 60).toBeCloseTo(38.86, 2)
  })

  it('offers the full route if it fits, including when planning around the finish', () => {
    const plan = planRide(alpe.points, alpe.hairpins, 150, DEFAULT_PHYSICS, 120 * 60, 'finish')
    expect(plan).toMatchObject({ startM: 0, endM: alpe.distanceM })
  })

  it('plans a fresh start uphill close enough to the finish to fit the budget', () => {
    const plan = planRide(alpe.points, alpe.hairpins, 150, DEFAULT_PHYSICS, 40 * 60, 'finish')!
    expect(plan.startM).toBeGreaterThan(0)
    expect(plan.endM).toBe(alpe.distanceM)
    expect(plan.timeS).toBeGreaterThan(39 * 60)
    expect(plan.timeS).toBeLessThanOrEqual(40 * 60)
    const tooFar = planRide(alpe.points, alpe.hairpins, 150, DEFAULT_PHYSICS, 40 * 60, plan.startM - 20)
    expect(tooFar?.endM).not.toBe(alpe.distanceM)
  })

  it('retains the exact saved position and finds the finish for a very short last stretch', () => {
    const startM = alpe.distanceM - 38.3
    expect(planRide(alpe.points, alpe.hairpins, 150, DEFAULT_PHYSICS, 60, startM))
      .toMatchObject({ startM, endM: alpe.distanceM })
  })
})
