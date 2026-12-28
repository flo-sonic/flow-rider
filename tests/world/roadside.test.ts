import { describe, expect, it } from 'vitest'
import { PRESETS } from '../../src/route/presets'
import { buildRoute, type Waypoint } from '../../src/route/RouteBuilder'
import { findBarriers, findHairpins, placePaint, placeSigns, signLanguage } from '../../src/world/roadside'

const preset = (id: string) => PRESETS.find((p) => p.id === id)!
const flat = () => 0

/** A zig-zag climb: straight legs north and south joined by tight 180° turns. */
function zigzag(legs: number, climbPerPoint = 0.8, legM = 300): ReturnType<typeof buildRoute> {
  const pts: Waypoint[] = []
  const toLat = (m: number) => 45 + m / 111_195
  const toLon = (m: number) => 6 + m / (111_195 * Math.cos((45 * Math.PI) / 180))
  let climbed = 0
  for (let leg = 0; leg < legs; leg++) {
    const east = leg * 40
    for (let m = 0; m <= legM; m += 10) {
      const north = leg % 2 === 0 ? m : legM - m
      pts.push({ lat: toLat(north), lon: toLon(east), elevationM: (climbed += climbPerPoint) })
    }
    if (leg === legs - 1) break
    // The turn: a half circle of radius 20 m over to the next leg.
    for (let a = 1; a < 12; a++) {
      const t = (a / 12) * Math.PI
      const north = leg % 2 === 0 ? legM + 20 * Math.sin(t) : -20 * Math.sin(t)
      pts.push({ lat: toLat(north), lon: toLon(east + 20 - 20 * Math.cos(t)), elevationM: (climbed += climbPerPoint) })
    }
  }
  return buildRoute(pts)
}

describe('hairpins', () => {
  it('finds every turn of a zig-zag and numbers them down to 1 at the top', () => {
    const hp = findHairpins(zigzag(6))
    expect(hp).toHaveLength(5)
    expect(hp.map((h) => h.number)).toEqual([5, 4, 3, 2, 1])
  })

  it('a right-hand hairpin has its outside on the left, and the next one the other way', () => {
    const [first, second] = findHairpins(zigzag(3))
    expect(first.outside).toBe(-1) // north then east then south: a right turn
    expect(second.outside).toBe(1)
  })

  it('matches the numbered hairpins of the famous climbs', () => {
    // Detection alone also finds two street corners in the resort at the top.
    expect(findHairpins(preset('alpe-dhuez').points)).toHaveLength(23)
    expect(findHairpins(preset('alpe-dhuez').points, 21).filter((h) => h.number > 0)).toHaveLength(21)
    expect(findHairpins(preset('alpe-dhuez').points, 21)[0].number).toBe(21)
    expect(findHairpins(preset('stelvio').points, 48)[0].number).toBe(48)
    expect(findHairpins(preset('oosterschelde').points)).toHaveLength(0)
  })
})

describe('barriers', () => {
  it('guard rails on the outside of every hairpin', () => {
    const points = zigzag(4, 0) // level, so no drops: walls would take the rails' place
    const hp = findHairpins(points)
    const rails = findBarriers(points, hp, flat).filter((b) => b.kind === 'rail')
    for (const h of hp) expect(rails.some((r) => r.side === h.outside && r.fromM <= h.distanceM && r.toM >= h.distanceM)).toBe(true)
  })

  it('walls where the ground drops away beside the road, none on the flat', () => {
    const points = zigzag(2, 0)
    expect(findBarriers(points, [], flat).filter((b) => b.kind === 'wall')).toHaveLength(0)
    const cliff = findBarriers(points, [], () => -100)
    expect(cliff.filter((b) => b.kind === 'wall').length).toBeGreaterThan(0)
    expect(cliff.filter((b) => b.kind === 'rail')).toHaveLength(0) // a wall replaces the rail
  })
})

describe('signs and paint', () => {
  const alpe = preset('alpe-dhuez')
  const signs = placeSigns(alpe.points, findHairpins(alpe.points, 21), alpe.name, alpe.subtitle, 'fr')

  it('cyclist kilometre signs count down to the summit with the next kilometre\'s gradient', () => {
    const km = signs.filter((s) => s.kind === 'climb-km')
    expect(km.length).toBeGreaterThan(10)
    expect(km[0].lines[0]).toMatch(/^Sommet 1[23]\.?\d* km$/)
    expect(parseFloat(km[0].lines[1])).toBeGreaterThan(5)
  })

  it('numbered hairpin signs, a summit sign and the towns from the subtitle', () => {
    expect(signs.filter((s) => s.kind === 'hairpin').map((s) => s.lines.join(' '))[0]).toBe('Virage 21')
    expect(signs.find((s) => s.kind === 'summit')?.lines[0]).toBe("Alpe d'Huez")
    expect(signs.filter((s) => s.kind === 'town').map((s) => s.lines[0])).toEqual(['Le Bourg-d’Oisans'])
  })

  it('keeps the regional town sign style independent of the hairpin translation', () => {
    const pass = preset('stelvio')
    const local = placeSigns(pass.points, findHairpins(pass.points, 48), pass.name, pass.subtitle, 'it', 'Kehre / Tornante')
    expect(local.find(s => s.kind === 'town')).toMatchObject({ language: 'it', lines: ['Prato allo Stelvio'] })
    expect(local.find(s => s.kind === 'hairpin')?.lines).toEqual(['Kehre / Tornante', '48'])
    expect(signs.find(s => s.kind === 'town')?.language).toBe('fr')
  })

  it('flat roads get plain kilometre posts and towns at both ends', () => {
    const o = preset('oosterschelde')
    const s = placeSigns(o.points, [], o.name, o.subtitle, 'other')
    expect(s.some((x) => x.kind === 'climb-km' || x.kind === 'summit')).toBe(false)
    expect(s.filter((x) => x.kind === 'km')[0].lines).toEqual(['1'])
    expect(s.filter((x) => x.kind === 'town').map((x) => x.lines[0])).toEqual(['Burgh-Haamstede', 'Vrouwenpolder'])
  })

  it('paint only on steep climbs, the same every time', () => {
    expect(placePaint(alpe.points, 'fr').length).toBeGreaterThan(5)
    expect(placePaint(alpe.points, 'fr')).toEqual(placePaint(alpe.points, 'fr'))
    expect(placePaint(preset('oosterschelde').points, 'other')).toHaveLength(0)
  })

  it('sign language from the location', () => {
    expect(signLanguage(45.06, 6.04)).toBe('fr') // Alpe d'Huez
    expect(signLanguage(46.6, 10.5)).toBe('it') // Stelvio
    expect(signLanguage(51.6, 3.7)).toBe('other') // Zeeland
  })
})
