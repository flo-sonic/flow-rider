import { describe, expect, it } from 'vitest'
import type { RideRecord } from '../../src/ride/history'
import { formState, loadSeries, rideFtpW, trainingStress } from '../../src/ride/load'
import type { RideSummary } from '../../src/ride/summary'

const DAY_MS = 86_400_000
// Noon, so a ride never falls on the other side of a local midnight.
const NOW = new Date(2026, 11, 17, 12).getTime()

const ride = (daysAgo: number, movingTimeS: number, normalizedPower: number, extra: Partial<RideRecord> = {}): RideRecord => ({
  id: String(daysAgo),
  startedAt: Math.floor(new Date(2026, 11, 17 - daysAgo, 9).getTime() / 1000),
  routeName: 'Test',
  summary: { movingTimeS, normalizedPower } as RideSummary,
  ...extra,
})

describe('trainingStress', () => {
  it('scores an hour at FTP as 100 TSS at IF 1', () => {
    expect(trainingStress({ movingTimeS: 3600, normalizedPower: 250 }, 250)).toEqual({ tss: 100, intensityFactor: 1 })
  })

  it('scales with time and with the square of intensity', () => {
    expect(trainingStress({ movingTimeS: 7200, normalizedPower: 175 }, 250)).toEqual({ tss: 98, intensityFactor: 0.7 })
  })

  it('is null without power or FTP', () => {
    expect(trainingStress({ movingTimeS: 3600, normalizedPower: 0 }, 250)).toBeNull()
    expect(trainingStress({ movingTimeS: 3600, normalizedPower: 200 }, 0)).toBeNull()
  })
})

describe('rideFtpW', () => {
  it("prefers the ride's own FTP, then its training's, then the fallback", () => {
    expect(rideFtpW(ride(0, 1, 1, { ftpW: 260 }), 200)).toBe(260)
    expect(rideFtpW(ride(0, 1, 1, { training: { id: 'x', name: 'x', ftpW: 240, completed: true, efforts: [] } }), 200)).toBe(240)
    expect(rideFtpW(ride(0, 1, 1), 200)).toBe(200)
  })
})

describe('loadSeries', () => {
  it('has one day per day up to today, empty without rides', () => {
    const days = loadSeries([], 250, NOW, 84)
    expect(days).toHaveLength(84)
    expect(days.at(-1)!.startS * 1000).toBe(new Date(2026, 11, 17).getTime())
    expect(days.every((d) => d.fitness === 0 && d.fatigue === 0 && d.tss === 0)).toBe(true)
  })

  it('sums the rides of a day and builds fitness slower than fatigue', () => {
    const days = loadSeries([ride(1, 3600, 250), ride(1, 1800, 250)], 250, NOW, 10)
    const yesterday = days.at(-2)!
    expect(yesterday.tss).toBe(150)
    expect(yesterday.fatigue).toBeCloseTo(150 * (1 - Math.exp(-1 / 7)), 6)
    expect(yesterday.fitness).toBeCloseTo(150 * (1 - Math.exp(-1 / 42)), 6)
    expect(yesterday.form).toBe(0) // going into the ride
    expect(days.at(-1)!.form).toBeCloseTo(yesterday.fitness - yesterday.fatigue, 6) // today: tired from yesterday
    expect(days.at(-1)!.form).toBeLessThan(0)
  })

  it('counts rides from before the window into the averages', () => {
    const early = loadSeries([ride(60, 3600, 250)], 250, NOW, 7)
    expect(early).toHaveLength(7)
    expect(early[0].fitness).toBeGreaterThan(0)
    expect(early[0].tss).toBe(0)
  })

  it('approaches the daily load when riding every day', () => {
    const rides = Array.from({ length: 200 }, (_, i) => ride(i, 3600, 250))
    const today = loadSeries(rides, 250, NOW, 1)[0]
    expect(today.fitness).toBeCloseTo(100 * (1 - Math.exp(-200 / 42)), 6) // ≈ 99: fitness takes months to build
    expect(today.fatigue).toBeCloseTo(100, 3)
  })

  it('handles a daylight-saving change (a 23 h day) without skipping or repeating a day', () => {
    const days = loadSeries([], 250, new Date(2026, 3, 1, 12).getTime(), 40) // spans late March
    const starts = days.map((d) => new Date(d.startS * 1000))
    expect(new Set(starts.map((d) => d.toDateString())).size).toBe(40)
    expect(starts.every((d) => d.getHours() === 0)).toBe(true)
    expect(days[1].startS - days[0].startS).toBeGreaterThan(0.9 * DAY_MS / 1000)
  })
})

describe('formState', () => {
  it('bands form into plain words', () => {
    expect(formState(10)).toBe('fresh')
    expect(formState(0)).toBe('balanced')
    expect(formState(-20)).toBe('building')
    expect(formState(-40)).toBe('overreaching')
  })
})
