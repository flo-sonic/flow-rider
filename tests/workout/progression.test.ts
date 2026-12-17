import { describe, expect, it } from 'vitest'
import { POWER_CURVE_DURATIONS } from '../../src/ride/summary'
import { ftpSuggestion, nextTime } from '../../src/workout/progression'
import type { EffortResult, TrainingResult } from '../../src/workout/result'
import { WORKOUTS } from '../../src/workout/workouts'

const curve = (best20W: number | null) => ({ powerCurve: POWER_CURVE_DURATIONS.map((d) => ({ durationS: d, watts: d === 1200 ? best20W : 400 })) })

describe('ftpSuggestion', () => {
  it('suggests 95 % of the best 20 minutes when that beats the FTP', () => {
    expect(ftpSuggestion(curve(290), 250)).toEqual({ best20W: 290, ftpW: 276 })
  })

  it('never lowers the FTP, and ignores a gain under 3 W', () => {
    expect(ftpSuggestion(curve(200), 250)).toBeNull()
    expect(ftpSuggestion(curve(265), 250)).toBeNull() // 252 W
    expect(ftpSuggestion(curve(266), 250)).toEqual({ best20W: 266, ftpW: 253 })
  })

  it('needs 20 minutes of riding', () => {
    expect(ftpSuggestion(curve(null), 250)).toBeNull()
  })
})

const threshold = WORKOUTS.find((w) => w.id === 'threshold-2x20')!
const sprints = WORKOUTS.find((w) => w.id === 'sprints-6x15')!
const effort = (label: string, avgPower: number, targetW = 200): EffortResult => ({ label, durationS: 1200, targetW, avgPower, avgHeartRate: 0 })
const result = (efforts: EffortResult[], completed = true): TrainingResult => ({ id: 'x', name: 'x', ftpW: 210, completed, efforts })

describe('nextTime', () => {
  it('suggests harder when every effort was held without ERG', () => {
    const n = nextTime(result([effort('Interval 1 of 2', 204), effort('Interval 2 of 2', 199)]), threshold, 1, false)!
    expect(n.suggest).toBe('harder')
    expect(n).toMatchObject({ held: 2, counted: 2, options: { easier: 0.95, same: 1, harder: 1.05 } })
  })

  it("stays the same in ERG, where the trainer held the targets", () => {
    expect(nextTime(result([effort('Interval 1 of 2', 200), effort('Interval 2 of 2', 200)]), threshold, 1, true)!.suggest).toBe('same')
  })

  it('stays the same when the training ended early or one effort fell short', () => {
    expect(nextTime(result([effort('Interval 1 of 2', 200)], false), threshold, 1, false)!.suggest).toBe('same')
    expect(nextTime(result([effort('Interval 1 of 2', 200), effort('Interval 2 of 2', 180)]), threshold, 1, false)!.suggest).toBe('same')
  })

  it('suggests easier when most efforts fell short, ERG or not', () => {
    const n = nextTime(result([effort('Interval 1 of 2', 185), effort('Interval 2 of 2', 170)]), threshold, 1.05, true)!
    expect(n.suggest).toBe('easier')
    expect(n.options.easier).toBe(1)
  })

  it('leaves all-out sprints out: their targets are not real', () => {
    const r = result([...[1, 2, 3, 4, 5, 6].map((i) => effort(`Sprint ${i} of 6`, 700, 420))])
    expect(nextTime(r, sprints, 1, false)).toBeNull()
  })

  it('keeps the options within 50–150 %', () => {
    const n = nextTime(result([effort('Interval 1 of 2', 200)]), threshold, 1.5, false)!
    expect(n.options.harder).toBe(1.5)
  })
})
