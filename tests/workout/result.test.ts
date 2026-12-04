import { describe, expect, it } from 'vitest'
import { effortCount, effortFit, trainingResult } from '../../src/workout/result'
import { WORKOUTS, totalDurationS, type Workout } from '../../src/workout/workouts'

const byId = (id: string) => WORKOUTS.find((w) => w.id === id)!
/** One sample per second, power from `at(t)`. */
const ride = (seconds: number, at: (t: number) => number, hr = 140) =>
  Array.from({ length: seconds }, (_, t) => ({ power: at(t), heartRate: hr }))

describe('trainingResult', () => {
  it('measures each interval of 2 × 20 against its target', () => {
    const w = byId('threshold-2x20') // 10 warm-up, 20 on, 5 off, 20 on, 5 cool-down
    const samples = ride(totalDurationS(w), (t) => (t >= 600 && t < 1800 ? 240 : t >= 2100 && t < 3300 ? 228 : 120))
    const r = trainingResult(w, samples, 250)
    expect(r).toMatchObject({ id: 'threshold-2x20', name: '2 × 20 min Threshold', ftpW: 250, completed: true })
    expect(r.efforts).toEqual([
      { label: 'Interval 1 of 2', durationS: 1200, targetW: 238, avgPower: 240, avgHeartRate: 140 },
      { label: 'Interval 2 of 2', durationS: 1200, targetW: 238, avgPower: 228, avgHeartRate: 140 },
    ])
    expect(r.efforts.map(effortFit)).toEqual(['ok', 'ok'])
  })

  it('groups over-unders into blocks with a time-weighted target', () => {
    const w = byId('over-under-3x9')
    const r = trainingResult(w, ride(totalDurationS(w), () => 200), 200)
    expect(r.efforts.map((e) => e.label)).toEqual(['Block 1 of 3', 'Block 2 of 3', 'Block 3 of 3'])
    expect(r.efforts[0].durationS).toBe(9 * 60)
    expect(r.efforts[0].targetW).toBe(Math.round(((6 * 0.95 + 3 * 1.08) / 9) * 200))
    expect(effortCount(w)).toBe(3)
  })

  it('counts 30/30 sets on their "on" seconds only', () => {
    const w = byId('vo2-30-30')
    const r = trainingResult(w, ride(totalDurationS(w), () => 150), 200)
    expect(r.efforts.map((e) => [e.label, e.durationS])).toEqual([['Set 1', 300], ['Set 2', 300]])
  })

  it('keeps what was ridden when the ride ends early', () => {
    const w = byId('threshold-2x20')
    const r = trainingResult(w, ride(600 + 300, () => 200, 0), 250) // 5 min into the first interval
    expect(r.completed).toBe(false)
    expect(r.efforts).toEqual([{ label: 'Interval 1 of 2', durationS: 300, targetW: 238, avgPower: 200, avgHeartRate: 0 }])
    expect(effortFit(r.efforts[0])).toBe('low')
  })

  it('has no efforts when the ride ended in the warm-up', () => {
    const w: Workout = byId('sprints-6x15')
    expect(trainingResult(w, ride(120, () => 100), 250).efforts).toEqual([])
  })
})
