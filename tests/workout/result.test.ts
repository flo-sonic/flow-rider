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

  it('scores a ramped effort against its target at each second, not its start', () => {
    const w = byId('vo2-hard-starts') // 30 s at 135 %, then 4.5 min easing from 108 % to 98 %
    const r = trainingResult(w, ride(totalDurationS(w), () => 200), 200)
    expect(r.efforts.map((e) => e.label)).toEqual(['Effort 1 of 4', 'Effort 2 of 4', 'Effort 3 of 4', 'Effort 4 of 4'])
    // 30 s at 270 W, then a ramp averaging ~103 % (206 W): ~212 W. Reading only the ramp's start (216 W) gave 221.
    expect(r.efforts[0].durationS).toBe(300)
    expect(r.efforts[0].targetW).toBe(212)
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

  it('follows skipped steps and intensity changes', () => {
    const w = byId('threshold-2x20') // 10 warm-up, 20 on, 5 off, 20 on, 5 cool-down
    // Skip the warm-up after 60 s; from 300 s on, ride at 90 %.
    const adjustments = [{ atS: 60, skipS: 540 }, { atS: 300, intensity: 0.9 }]
    const r = trainingResult(w, ride(1200, () => 220), 250, adjustments)
    // Interval 1 runs from moving second 60 to 1260: 240 s at 238 W, then 900 s at 214 W.
    expect(r.efforts).toEqual([
      { label: 'Interval 1 of 2', durationS: 1140, targetW: Math.round((240 * 238 + 900 * 214) / 1140), avgPower: 220, avgHeartRate: 140 },
    ])
    expect(r.completed).toBe(false)
    expect(trainingResult(w, ride(totalDurationS(w) - 540, () => 220), 250, [{ atS: 0, skipS: 540 }]).completed).toBe(true)
  })
})
