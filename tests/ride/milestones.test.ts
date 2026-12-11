import { describe, expect, it } from 'vitest'
import { nextMilestone, routeMilestones } from '../../src/ride/milestones'
import { PRESETS } from '../../src/route/presets'
import { buildRoute, type Waypoint } from '../../src/route/RouteBuilder'
import { findHairpins } from '../../src/world/roadside'

const preset = (id: string) => PRESETS.find((p) => p.id === id)!
const milestonesOf = (id: string) => {
  const p = preset(id)
  return routeMilestones(p.points, p.name, { subtitle: p.subtitle, hairpins: p.hairpins })
}

/** A straight road north from (45, 6), flat or climbing at `grade` %. */
function straight(lengthM: number, grade = 0) {
  const pts: Waypoint[] = []
  for (let m = 0; m <= lengthM; m += 50) pts.push({ lat: 45 + m / 111_195, lon: 6, elevationM: 100 + (m * grade) / 100 })
  return buildRoute(pts)
}

describe('route milestones', () => {
  it("Alpe d'Huez: the 21 hairpins counting down, and the summit at the end", () => {
    const ms = milestonesOf('alpe-dhuez')
    const hairpins = ms.filter((m) => m.kind === 'hairpin')
    expect(hairpins.map((m) => m.title)).toEqual(Array.from({ length: 21 }, (_, i) => `Hairpin ${21 - i}`))
    expect(hairpins[0].detail).toBe('20 more after it')
    expect(hairpins[20].detail).toBe('The last hairpin')
    expect(ms[ms.length - 1]).toMatchObject({ kind: 'summit', title: 'The summit' })
    expect(ms[ms.length - 1].detail).toMatch(/^Alpe d'Huez · 1\d{3} m$/)
  })

  it('hairpins sit where the hairpin signs are', () => {
    const p = preset('stelvio')
    const signs = findHairpins(p.points, p.hairpins).filter((h) => h.number > 0)
    const ms = milestonesOf('stelvio').filter((m) => m.kind === 'hairpin')
    expect(ms.map((m) => m.distanceM)).toEqual(signs.map((h) => h.distanceM))
  })

  it('every preset has a goal at least every 1.1 km, in order', () => {
    for (const p of PRESETS) {
      const ms = milestonesOf(p.id)
      let prev = 0
      for (const m of ms) {
        expect(m.distanceM, `${p.id}: ${m.title}`).toBeGreaterThanOrEqual(prev)
        expect(m.distanceM - prev, `${p.id}: before ${m.title}`).toBeLessThanOrEqual(1100)
        prev = m.distanceM
      }
    }
  })

  it('a climb: kilometre posts with the distance to the summit and the next km gradient', () => {
    const ms = routeMilestones(straight(5000, 8), 'Test climb')
    expect(ms.filter((m) => m.kind === 'km').map((m) => m.title)).toEqual(['Summit 4.0 km', 'Summit 3.0 km', 'Summit 2.0 km', 'Summit 1.0 km'])
    expect(ms[0].detail).toBe('Then 8.0 % for a km')
    expect(ms[ms.length - 1].kind).toBe('summit')
    expect(ms[ms.length - 1].distanceM).toBeCloseTo(5000, 0)
  })

  it('a flat road: kilometre posts and the town at the end, from the subtitle', () => {
    const ms = routeMilestones(straight(3000), 'Dyke', { subtitle: 'Burgh → Vrouwenpolder over the barrier (N57)' })
    expect(ms.map((m) => m.title)).toEqual(['Km 1', 'Km 2', 'Vrouwenpolder'])
    expect(ms[2]).toMatchObject({ kind: 'end', detail: 'The end of the route' })
    expect(ms[2].distanceM).toBeCloseTo(3000, 0)
  })

  it('several climbs are numbered; a loop ends with the end of the lap', () => {
    const ms = milestonesOf('flanders')
    expect(ms.filter((m) => m.kind === 'climb-top').map((m) => m.title)).toEqual(['Top of climb 1 of 3', 'Top of climb 2 of 3', 'Top of climb 3 of 3'])
    expect(milestonesOf('richmond-park').at(-1)!.title).toBe('End of the lap')
  })

  it('no kilometre post right next to another milestone', () => {
    for (const p of PRESETS) {
      const ms = milestonesOf(p.id)
      for (const km of ms.filter((m) => m.kind === 'km')) {
        expect(ms.some((m) => m !== km && m.kind !== 'km' && Math.abs(m.distanceM - km.distanceM) < 100), `${p.id} ${km.title}`).toBe(false)
      }
    }
  })
})

describe('next milestone', () => {
  const ms = routeMilestones(straight(3000), 'Flat')

  it('the first one past the rider, and how far it is', () => {
    expect(nextMilestone(ms, 0, 3000)).toMatchObject({ milestone: { title: 'Km 1' }, toGoM: 1000 })
    expect(nextMilestone(ms, 1000, 3000)).toMatchObject({ milestone: { title: 'Km 2' }, toGoM: 1000 })
    const end = nextMilestone(ms, 2400, 3000)!
    expect(end.milestone.kind).toBe('end')
    expect(end.toGoM).toBeCloseTo(600, 0)
  })

  it('past the last one, the first of the next lap', () => {
    const climb = routeMilestones(straight(5000, 8), 'Test climb').filter((m) => m.kind !== 'summit')
    expect(nextMilestone(climb, 4500, 5000)).toMatchObject({ milestone: { title: 'Summit 4.0 km' }, toGoM: 1500 })
    expect(nextMilestone([], 0, 1000)).toBeNull()
  })
})
