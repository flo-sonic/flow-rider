import { describe, expect, it } from 'vitest'
import { effortCount } from '../../src/workout/result'
import { WORKOUTS, averageFraction, positionAt, powerZone, rampTestFtp, totalDurationS } from '../../src/workout/workouts'

const byId = (id: string) => WORKOUTS.find((w) => w.id === id)!

describe('workouts', () => {
  it('ships twenty-four trainings and a ramp test, each warm-up → efforts → cool-down', () => {
    expect(WORKOUTS).toHaveLength(25)
    expect(new Set(WORKOUTS.map((w) => w.id)).size).toBe(25)
    for (const w of WORKOUTS) {
      expect(w.steps[0].kind).toBe('warmup')
      expect(w.steps.at(-1)!.kind).toBe('cooldown')
      expect(w.steps.some((s) => s.kind === 'work')).toBe(true)
      expect(w.focus.length).toBeGreaterThan(0)
      expect(w.improves.length).toBeGreaterThan(40)
      // Never two recoveries in a row: no rest after the last effort.
      w.steps.forEach((s, i) => { if (s.kind === 'rest') expect(w.steps[i + 1].kind).toBe('work') })
    }
  })

  it('builds 2 × 20 as 10 min warm-up, 20 on, 5 off, 20 on, 5 min cool-down', () => {
    const w = byId('threshold-2x20')
    expect(w.steps.map((s) => [s.kind, s.durationS / 60])).toEqual([
      ['warmup', 10], ['work', 20], ['rest', 5], ['work', 20], ['cooldown', 5],
    ])
    expect(totalDurationS(w)).toBe(60 * 60)
  })

  it('has 20 bursts of 15 s in the micro-burst training', () => {
    const work = byId('micro-20x15').steps.filter((s) => s.kind === 'work')
    expect(work).toHaveLength(20)
    expect(work.every((s) => s.durationS === 15)).toBe(true)
  })

  it('builds 30/15s as 3 sets of 13 with 15 s floats and 3 min between sets', () => {
    const steps = byId('vo2-30-15').steps
    const work = steps.filter((s) => s.kind === 'work')
    expect(work).toHaveLength(39)
    expect(work.every((s) => s.durationS === 30)).toBe(true)
    expect(steps.filter((s) => s.label === 'Float').every((s) => s.durationS === 15)).toBe(true)
    expect(steps.filter((s) => s.label === 'Between sets').map((s) => s.durationS)).toEqual([180, 180])
  })

  it('builds 40/20s as 3 sets of 10', () => {
    const work = byId('vo2-40-20').steps.filter((s) => s.kind === 'work')
    expect(work).toHaveLength(30)
    expect(work.every((s) => s.durationS === 40)).toBe(true)
  })

  it('keeps the endurance ride in zone 2 and the recovery spin in zone 1', () => {
    const zones = (id: string) => byId(id).steps.flatMap((s) => [powerZone(s.from), powerZone(s.to)])
    expect(byId('endurance-65').steps.filter((s) => s.kind === 'work').map((s) => powerZone(s.from))).toEqual([2])
    expect(Math.max(...zones('recovery-30'))).toBe(1)
  })

  it('builds Seiler intervals as 4 × 8 min with 2 min between', () => {
    const steps = byId('vo2-4x8').steps
    expect(steps.filter((s) => s.kind === 'work').map((s) => s.durationS / 60)).toEqual([8, 8, 8, 8])
    expect(steps.filter((s) => s.kind === 'rest').map((s) => s.durationS / 60)).toEqual([2, 2, 2])
  })

  it('climbs the pyramid 1-2-3-4-3-2-1 min, the short efforts hardest', () => {
    const w = byId('vo2-pyramid')
    const work = w.steps.filter((s) => s.kind === 'work')
    expect(work.map((s) => s.durationS / 60)).toEqual([1, 2, 3, 4, 3, 2, 1])
    expect(work.map((s) => s.from)).toEqual([1.2, 1.15, 1.1, 1.05, 1.1, 1.15, 1.2])
    expect(effortCount(w)).toBe(7)
  })

  it('opens each hard start with 30 s, then eases down through the effort', () => {
    const w = byId('vo2-hard-starts')
    const [start, hold] = w.steps.filter((s) => s.kind === 'work')
    expect([start.durationS, start.from]).toEqual([30, 1.35])
    expect([hold.durationS, hold.from, hold.to]).toEqual([270, 1.08, 0.98])
    expect(effortCount(w)).toBe(4)
  })

  it('fits the express sessions and openers in about half an hour, the long blocks in two hours', () => {
    for (const id of ['sweetspot-express', 'vo2-express', 'openers']) expect(totalDurationS(byId(id))).toBeLessThanOrEqual(30 * 60)
    expect(totalDurationS(byId('endurance-blocks-2h'))).toBe(121 * 60)
    expect(byId('endurance-blocks-2h').steps.filter((s) => s.kind === 'work').every((s) => powerZone(s.from) === 2)).toBe(true)
  })

  it('finds the step, countdown and ramped target at a moment in the ride', () => {
    const w = byId('threshold-2x20')
    const mid = positionAt(w, 5 * 60)! // halfway through the 50 % → 75 % warm-up
    expect(mid.step.kind).toBe('warmup')
    expect(mid.target).toBeCloseTo(0.625)
    expect(mid.remainingS).toBe(5 * 60)

    const first = positionAt(w, 10 * 60)!
    expect(first.step.label).toBe('Interval 1 of 2')
    expect(first.target).toBe(0.95)
    expect(first.next?.label).toBe('Recovery')

    expect(positionAt(w, 60 * 60)).toBeNull() // over
  })

  it('averages the targets over time', () => {
    const w = byId('tempo-2x30')
    const expected = (10 * 0.625 + 60 * 0.82 + 5 * 0.55 + 5 * 0.525) / 80
    expect(averageFraction(w)).toBeCloseTo(expected)
  })

  it('maps % FTP to Coggan zones', () => {
    expect([0.5, 0.6, 0.85, 0.95, 1.12, 1.4, 2].map(powerZone)).toEqual([1, 2, 3, 4, 5, 6, 7])
  })

  it('ramps the test by 6 % of FTP every minute after a 5-minute warm-up', () => {
    const w = byId('ramp-test')
    expect(w.test).toBe('ramp')
    const ramp = w.steps.filter((s) => s.kind === 'work')
    expect(ramp.every((s) => s.durationS === 60 && s.from === s.to)).toBe(true)
    expect(ramp[0].from).toBeCloseTo(0.6)
    expect(ramp[1].from - ramp[0].from).toBeCloseTo(0.06)
    expect(positionAt(w, 5 * 60)!.step.label).toBe('Ramp · step 1')
  })

  it('takes 75 % of the best minute as the ramp-test FTP', () => {
    // 2 min easy, then a minute at 300 W, then a fading 30 s
    const power = [...Array(120).fill(100), ...Array(60).fill(300), ...Array(30).fill(150)]
    expect(rampTestFtp(power)).toEqual({ bestMinuteW: 300, ftpW: 225 })
    expect(rampTestFtp(Array(59).fill(300))).toBeNull()
  })
})
