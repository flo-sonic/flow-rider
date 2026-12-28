// Where the roadside furniture goes: pure analysis of the route (no three.js), so it can be
// tested against the real preset roads. Distances are along the route; side +1 is right of
// the direction of travel, -1 left. Route x = east, z = north.
import type { RoutePoint } from '../route/RouteBuilder'

export type Side = 1 | -1
export interface Hairpin { distanceM: number; outside: Side; number: number }
export interface Barrier { fromM: number; toM: number; side: Side; kind: 'rail' | 'wall' }
export interface Sign { distanceM: number; side: Side; kind: 'km' | 'climb-km' | 'hairpin' | 'summit' | 'town'; lines: string[]; language?: Language }
export interface Paint { distanceM: number; text: string }
export type Language = 'fr' | 'it' | 'other'

const HAIRPIN_WINDOW_M = 40 // net turn measured over ±40 m
const HAIRPIN_TURN = (135 * Math.PI) / 180
const HAIRPIN_MIN_GAP_M = 90
const CURVE_WINDOW_M = 15
const CURVE_TURN = 0.45 // rad over ±15 m: a radius under ~35 m
const DROP_PROBE_M = 14 // how far beside the road the ground is checked
const DROP_M = 4 // ground this far below the road beside it: a drop that gets a wall
const MIN_RUN_M = 20
const GAP_FILL_M = 25
const PAD_M = 6

/** Rough language of the road signs from the location (France / Italy); a heuristic. */
export function signLanguage(lat: number, lon: number): Language {
  if (lat > 42 && lat < 51.2 && lon > -5 && lon < 6.65) return 'fr'
  if (lat > 36.5 && lat < 47.1 && lon >= 6.65 && lon < 18.6) return 'it'
  return 'other'
}

/** Heading of each segment (radians, counter-clockwise from east: + = turning left). */
function headings(points: RoutePoint[]): number[] {
  const out: number[] = []
  let prev = 0
  for (let i = 0; i < points.length - 1; i++) {
    let h = Math.atan2(points[i + 1].z - points[i].z, points[i + 1].x - points[i].x)
    if (i > 0) {
      while (h - prev > Math.PI) h -= 2 * Math.PI
      while (h - prev < -Math.PI) h += 2 * Math.PI
    }
    out.push(h)
    prev = h
  }
  return out
}

/** Index of the segment containing distance d. */
function segAt(points: RoutePoint[], d: number): number {
  let lo = 0
  let hi = points.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (points[mid].distanceFromStartM <= d) lo = mid
    else hi = mid
  }
  return Math.min(lo, points.length - 2)
}

/** Net signed turn (radians, + = left) between d - w and d + w. */
function turnAround(points: RoutePoint[], h: number[], d: number, w: number): number {
  return h[segAt(points, d + w)] - h[segAt(points, d - w)]
}

/**
 * Hairpins: the road turns back on itself (≥ 135° within ±40 m). Numbered as on the famous
 * climbs, counting down to 1 at the top. `numbered`: the climb's official count (Alpe d'Huez
 * 21, Stelvio 48); detected bends past it (streets in a resort at the top) get number 0.
 */
export function findHairpins(points: RoutePoint[], numbered?: number): Hairpin[] {
  if (points.length < 3) return []
  const h = headings(points)
  const end = points[points.length - 1].distanceFromStartM
  const found: { distanceM: number; turn: number }[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const d = points[i].distanceFromStartM
    if (d < HAIRPIN_WINDOW_M || d > end - HAIRPIN_WINDOW_M) continue
    const turn = turnAround(points, h, d, HAIRPIN_WINDOW_M)
    if (Math.abs(turn) < HAIRPIN_TURN) continue
    const last = found[found.length - 1]
    if (last && d - last.distanceM < HAIRPIN_MIN_GAP_M && Math.sign(last.turn) === Math.sign(turn)) {
      if (Math.abs(turn) > Math.abs(last.turn)) Object.assign(last, { distanceM: d, turn }) // the apex
    } else {
      found.push({ distanceM: d, turn })
    }
  }
  const total = numbered ?? found.length
  return found.map((f, i) => ({ distanceM: f.distanceM, outside: f.turn > 0 ? 1 : -1, number: Math.max(0, total - i) }))
}

/** Marks [from, to] as true on a 10 m grid. */
function mark(flags: boolean[], fromM: number, toM: number) {
  for (let k = Math.max(0, Math.floor(fromM / 10)); k <= Math.min(flags.length - 1, Math.ceil(toM / 10)); k++) flags[k] = true
}

/** Runs of true on a 10 m grid, small gaps filled, short runs dropped, padded a little. */
function runs(flags: boolean[], endM: number): [number, number][] {
  const out: [number, number][] = []
  let start = -1
  for (let k = 0; k <= flags.length; k++) {
    if (k < flags.length && flags[k]) {
      if (start < 0) start = k
    } else if (start >= 0) {
      const from = start * 10
      const to = (k - 1) * 10
      const last = out[out.length - 1]
      if (last && from - last[1] <= GAP_FILL_M) last[1] = to
      else out.push([from, to])
      start = -1
    }
  }
  return out
    .filter(([a, b]) => b - a >= MIN_RUN_M)
    .map(([a, b]) => [Math.max(0, a - PAD_M), Math.min(endM, b + PAD_M)])
}

/**
 * Guard rails on the outside of hairpins and tight bends; low stone walls where the ground
 * falls away beside the road. `groundAt(x, z)` is the terrain height in route coordinates.
 */
export function findBarriers(points: RoutePoint[], hairpins: Hairpin[], groundAt: (x: number, z: number) => number): Barrier[] {
  if (points.length < 3) return []
  const h = headings(points)
  const end = points[points.length - 1].distanceFromStartM
  const n = Math.ceil(end / 10) + 1
  const rail = { 1: new Array<boolean>(n).fill(false), [-1]: new Array<boolean>(n).fill(false) } as Record<Side, boolean[]>
  const wall = { 1: new Array<boolean>(n).fill(false), [-1]: new Array<boolean>(n).fill(false) } as Record<Side, boolean[]>

  for (const hp of hairpins) mark(rail[hp.outside], hp.distanceM - 35, hp.distanceM + 35)
  for (let k = 0; k < n; k++) {
    const d = Math.min(end, k * 10)
    const turn = turnAround(points, h, d, CURVE_WINDOW_M)
    if (Math.abs(turn) > CURVE_TURN) rail[turn > 0 ? 1 : -1][k] = true
    // Probe the ground beside the road on both sides.
    const i = segAt(points, d)
    const a = points[i]
    const b = points[i + 1]
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1
    const f = (d - a.distanceFromStartM) / ((b.distanceFromStartM - a.distanceFromStartM) || 1)
    const x = a.x + (b.x - a.x) * f
    const z = a.z + (b.z - a.z) * f
    const y = a.elevationM + (b.elevationM - a.elevationM) * f
    // Right of travel in (east, north) is (dz, -dx).
    const rx = (b.z - a.z) / len
    const rz = -(b.x - a.x) / len
    for (const side of [1, -1] as Side[]) {
      const g = groundAt(x + rx * side * DROP_PROBE_M, z + rz * side * DROP_PROBE_M)
      if (y - g > DROP_M) wall[side][k] = true
    }
  }

  const out: Barrier[] = []
  for (const side of [1, -1] as Side[]) {
    for (const [fromM, toM] of runs(wall[side], end)) out.push({ fromM, toM, side, kind: 'wall' })
    // Rails where there is no wall already.
    const free = rail[side].map((r, k) => r && !wall[side][k])
    for (const [fromM, toM] of runs(free, end)) out.push({ fromM, toM, side, kind: 'rail' })
  }
  return out.sort((a, b) => a.fromM - b.fromM)
}

/** Average gradient (%) from d over the next `spanM` metres. */
export function gradeAhead(points: RoutePoint[], d: number, spanM: number): number {
  const elev = (x: number) => {
    const i = segAt(points, x)
    const a = points[i]
    const b = points[i + 1]
    const f = (x - a.distanceFromStartM) / ((b.distanceFromStartM - a.distanceFromStartM) || 1)
    return a.elevationM + (b.elevationM - a.elevationM) * Math.max(0, Math.min(1, f))
  }
  const end = points[points.length - 1].distanceFromStartM
  const to = Math.min(end, d + spanM)
  return to > d ? ((elev(to) - elev(d)) / (to - d)) * 100 : 0
}

const TEXT = {
  fr: { hairpin: 'Virage', summit: 'Sommet', km: (n: string) => `Sommet ${n} km`, alt: 'alt.' },
  it: { hairpin: 'Tornante', summit: 'Vetta', km: (n: string) => `Vetta ${n} km`, alt: 'alt.' },
  other: { hairpin: 'Hairpin', summit: 'Summit', km: (n: string) => `Summit ${n} km`, alt: 'alt.' },
}

/**
 * Signs: kilometre posts (on climbs, cyclist signs with the distance to the summit and the
 * next kilometre's gradient), numbered hairpin signs, the summit, and the towns at either
 * end, read from a subtitle like "Le Bourg-d'Oisans → Alpe d'Huez (D211)".
 */
export function placeSigns(points: RoutePoint[], hairpins: Hairpin[], routeName: string, subtitle: string, lang: Language, hairpinLabel?: string): Sign[] {
  if (points.length < 3) return []
  const t = TEXT[lang]
  const end = points[points.length - 1].distanceFromStartM
  const { topM, elevationM, climb } = summitOf(points)
  const signs: Sign[] = []

  for (let d = 1000; d < end - 150; d += 1000) {
    if (climb && d < topM - 150) {
      const toGo = Math.round((topM - d) / 100) / 10
      signs.push({ distanceM: d, side: 1, kind: 'climb-km', lines: [t.km(toGo.toFixed(toGo < 10 ? 1 : 0)), `${gradeAhead(points, d, 1000).toFixed(1)} %`] })
    } else {
      signs.push({ distanceM: d, side: 1, kind: 'km', lines: [String(d / 1000)] })
    }
  }
  for (const hp of hairpins.filter((x) => x.number > 0)) signs.push({ distanceM: Math.max(0, hp.distanceM - 30), side: hp.outside, kind: 'hairpin', lines: [hairpinLabel ?? t.hairpin, String(hp.number)] })
  if (climb) signs.push({ distanceM: Math.max(0, topM - 15), side: 1, kind: 'summit', lines: [routeName, `${t.alt} ${Math.round(elevationM)} m`] })

  const [from, to] = endTowns(subtitle, routeName)
  if (from) signs.push({ distanceM: 40, side: 1, kind: 'town', language: lang, lines: [from] })
  if (to && end > 600) signs.push({ distanceM: end - 120, side: 1, kind: 'town', language: lang, lines: [to] })
  return signs.sort((a, b) => a.distanceM - b.distanceM)
}

/** The route's high point, and whether the road climbs more than 250 m up to it. */
export function summitOf(points: RoutePoint[]): { topM: number; elevationM: number; climb: boolean } {
  let top = 0
  for (let i = 1; i < points.length; i++) if (points[i].elevationM > points[top].elevationM) top = i
  const climb = points[top].elevationM - Math.min(...points.slice(0, top + 1).map((p) => p.elevationM)) > 250
  return { topM: points[top].distanceFromStartM, elevationM: points[top].elevationM, climb }
}

/** The towns at either end, read from a subtitle like "Le Bourg-d'Oisans → Alpe d'Huez (D211)"; '' where there is none. */
export function endTowns(subtitle: string, routeName: string): [from: string, to: string] {
  const m = /^(.+?)\s*→\s*(.+?)(\s*\(.*\))?$/.exec(subtitle)
  // "Vrouwenpolder over the storm barrier": the place is the part before the description.
  const place = (s: string) => s.split(/\s+(?:over|via|through|by)\s+/)[0].trim()
  const isPlace = (s: string) => /^\p{Lu}/u.test(s) && s !== routeName
  const [from, to] = m ? [place(m[1]), place(m[2])] : ['', '']
  return [isPlace(from) ? from : '', isPlace(to) ? to : '']
}

const CHEERS = {
  fr: ['ALLEZ', 'ALLEZ ALLEZ', 'COURAGE', 'ALLEZ !', 'VAS-Y'],
  it: ['FORZA', 'DAI DAI', 'VAI', 'FORZA !', 'DAI'],
  other: ['GO GO', 'ALLEZ', 'FORZA', 'VAMOS', 'COME ON'],
}

/** Painted cheers on the steep parts of a climb, as fans leave them: deterministic per route. */
export function placePaint(points: RoutePoint[], lang: Language, seed = 1): Paint[] {
  if (points.length < 3) return []
  const end = points[points.length - 1].distanceFromStartM
  const words = CHEERS[lang]
  let s = seed >>> 0
  const rand = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296)
  const out: Paint[] = []
  for (let d = 300; d < end - 100; d += 120 + rand() * 260) {
    if (gradeAhead(points, d, 300) < 6) continue
    if (rand() < 0.45) continue
    out.push({ distanceM: d, text: words[Math.floor(rand() * words.length)] })
  }
  return out
}
