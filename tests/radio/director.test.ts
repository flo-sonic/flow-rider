import { describe, expect, it } from 'vitest'
import { findClimbs } from '../../src/radio/climbs'
import { Director, duration, km, windAt, type DirectorInput, type RadioLine } from '../../src/radio/director'
import { climbAt, route } from './helpers'

/** Rides the route at `speedMs`, calling the director every second; returns what it said and where. */
function ride(over: Partial<DirectorInput> & { points: DirectorInput['points'] }, opts: { speedMs?: number; seconds?: number; fromM?: number; each?: (t: number, input: DirectorInput) => void } = {}) {
  const { speedMs = 10, seconds = 1200, fromM = 0 } = opts
  const lapLengthM = over.points[over.points.length - 1].distanceFromStartM
  const director = new Director(() => 0)
  const said: { atS: number; atM: number; line: RadioLine }[] = []
  for (let t = 0; t < seconds; t++) {
    const total = fromM + t * speedMs
    const input: DirectorInput = {
      nowS: t, routeM: total % lapLengthM, lap: Math.floor(total / lapLengthM), lapLengthM,
      climbs: findClimbs(over.points), wind: null, gapS: null, pacerKind: null, powerW: 200, targetW: null, units: 'metric',
      ...over,
    }
    opts.each?.(t, input)
    const line = director.update(input)
    if (line) said.push({ atS: t, atM: input.routeM, line })
  }
  return said
}

describe('Director', () => {
  it('builds up to a climb: 5 k out, 1 k out, at the foot, 500 m from the top', () => {
    const points = route(30_000, climbAt(12_000, 7200, 7))
    const said = ride({ points }, { seconds: 2000 })
    const climb = said.filter((s) => s.line.key.startsWith('climb'))
    expect(climb.map((s) => s.line.key.split(':')[3])).toEqual(['far', 'near', 'foot', 'top'])
    expect(climb[0].line.text).toMatch(/5 k to the foot of the climb.*7\.2 k at 7 percent/)
    expect(climb[0].atM).toBeGreaterThanOrEqual(7000)
    expect(climb[3].atM).toBeGreaterThanOrEqual(12_000 + 7200 - 500)
  })

  it('calls the last kilometre, the sprint and the line once per lap', () => {
    const points = route(5000, () => 100)
    const said = ride({ points }, { seconds: 1010 }) // two laps, just over the line
    const finals = said.filter((s) => s.line.key.startsWith('finish')).map((s) => s.line.key)
    expect(finals).toEqual(['finish:0:1k', 'finish:0:sprint', 'finish:0:line', 'finish:1:1k', 'finish:1:sprint', 'finish:1:line'])
    expect(said.find((s) => s.line.key === 'finish:0:line')!.atM).toBeLessThan(300)
    expect(said.find((s) => s.line.key === 'finish:0:1k')!.line.urgency).toBe('urgent')
  })

  it('warns of a crosswind after a turn, with the side it comes from', () => {
    // North for 5 km, then east. Wind from the south: tailwind now, from the right after the turn.
    const points = route(12_000, () => 100, (d) => (d < 5000 ? 0 : 90))
    const said = ride({ points, wind: { speedMs: 8, fromDeg: 180 } }, { seconds: 600 })
    const wind = said.find((s) => s.line.key.startsWith('wind'))!
    expect(wind.line.text).toMatch(/from the right/)
    expect(wind.atM).toBeGreaterThan(2000)
    expect(wind.atM).toBeLessThan(5000)
    expect(ride({ points, wind: { speedMs: 2, fromDeg: 180 } }, { seconds: 600 }).some((s) => s.line.key.startsWith('wind'))).toBe(false)
  })

  it('classifies wind relative to the road', () => {
    const north = route(2000, () => 100)
    expect(windAt(north, 0, 2000, { fromDeg: 0 })).toBe('head')
    expect(windAt(north, 0, 2000, { fromDeg: 180 })).toBe('tail')
    expect(windAt(north, 0, 2000, { fromDeg: 90 })).toBe('cross-right')
    expect(windAt(north, 0, 2000, { fromDeg: 270 })).toBe('cross-left')
  })

  it('gives the gap to the pace partner every few minutes, and when it changes a lot', () => {
    const points = route(100_000, () => 100)
    let gap = -45
    const said = ride({ points, pacerKind: 'ghost' }, { seconds: 600, each: (t, i) => { gap = t < 100 ? -45 : -20; i.gapS = gap } })
    const gaps = said.filter((s) => s.line.key.startsWith('gap'))
    expect(gaps[0].line.text).toMatch(/45 seconds/)
    expect(gaps[1].atS).toBeLessThan(gaps[0].atS + 180) // the 25 s swing is news
    expect(gaps[1].line.text).toMatch(/20 seconds.*coming down|20 seconds to the break.*closing/)
  })

  it('coaches power against a target it can\'t hold for the rider', () => {
    const points = route(100_000, () => 100)
    const over = ride({ points, powerW: 340, targetW: 280 }, { seconds: 200 }).filter((s) => s.line.key.startsWith('power'))
    expect(over[0].line.text).toMatch(/Hold 280.*red/)
    const under = ride({ points, powerW: 200, targetW: 280 }, { seconds: 200 }).filter((s) => s.line.key.startsWith('power'))
    expect(under[0].line.text).toMatch(/you're at 200.*280/)
    expect(ride({ points, powerW: 285, targetW: 280 }, { seconds: 200 }).some((s) => s.line.key.startsWith('power'))).toBe(false)
  })

  it('reminds the rider to eat, but not on a climb', () => {
    const flat = route(100_000, () => 100)
    const fuel = ride({ points: flat }, { seconds: 1300, speedMs: 8 }).filter((s) => s.line.key.startsWith('fuel'))
    expect(fuel[0].atS).toBe(1200)
    // On a climb from 9 to 15 km at the 20-minute mark (9.6 km at 8 m/s): waits for the top.
    const hilly = route(100_000, climbAt(9000, 6000, 5))
    const late = ride({ points: hilly }, { seconds: 2200, speedMs: 8 }).find((s) => s.line.key.startsWith('fuel'))!
    expect(late.atM).toBeGreaterThanOrEqual(15_000)
  }, 15_000) // ~1.5 s alone (two long simulated rides); past the 5 s default when every core is busy

  it('keeps quiet between lines unless it matters', () => {
    const points = route(30_000, climbAt(12_000, 7200, 7))
    const said = ride({ points, wind: { speedMs: 8, fromDeg: 90 }, gapS: -40, pacerKind: 'ghost' }, { seconds: 2500 })
    for (let i = 1; i < said.length; i++) {
      if (said[i].line.priority < 80) expect(said[i].atS - said[i - 1].atS).toBeGreaterThanOrEqual(15)
    }
  })
})

describe('spoken numbers', () => {
  it('says distances and gaps the way a director would', () => {
    expect(km(5000, 'metric')).toBe('5 k')
    expect(km(7240, 'metric', 1)).toBe('7.2 k')
    expect(km(800, 'metric')).toBe('800 metres')
    expect(km(4828, 'imperial')).toBe('3 miles')
    expect(km(800, 'imperial')).toBe('half a mile')
    expect(duration(43)).toBe('45 seconds')
    expect(duration(80)).toBe('a minute 20')
    expect(duration(121)).toBe('2 minutes')
  })
})
