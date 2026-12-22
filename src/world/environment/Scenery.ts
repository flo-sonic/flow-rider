const files = import.meta.glob<unknown>('../../route/presets/scenery/*.json', { eager: true, import: 'default' })

interface Interval { from: number; to: number | 'end' }
export interface RoadSection extends Interval {
  kind: 'pass' | 'circuit' | 'access'
  paint: 'dashed' | 'edge' | 'none'
  shoulder: 'gravel' | 'grass'
}
export interface LinearFeature extends Interval {
  side: -1 | 1
  offset: number
  spacing: number
  asset: 'timber' | 'reflector' | 'snowPole' | 'hedge'
}
export interface Landmark {
  lat: number
  lon: number
  heading: number
  elevation: 'ground'
  exclusionM: number
  model: 'waysideCross'
}
export interface AccessWalk {
  osmWay: number
  width: number
  points: [lat: number, lon: number][]
}
const groups = ['streaming', 'resolution', 'road', 'village', 'verge', 'geology', 'furniture'] as const
export interface Scenery {
  version: 1
  id: string
  routeHash: string
  source: { id: string; retrieved: string; attribution: string; confidence: 'verified' | 'illustrative'; assetVersion: 1 }
  features: Record<typeof groups[number], boolean> & { lighting?: boolean; circuit?: boolean; facilities?: boolean }
  marshalPosts?: { m: number; side: -1 | 1 }[]
  roads: RoadSection[]
  lines: LinearFeature[]
  landmarks: Landmark[]
  accessWalks?: AccessWalk[]
}

export function flagship(id: string) { return id === 'stelvio' || id === 'nurburgring' }

export function endOf(section: Interval, length: number) {
  return section.to === 'end' ? length : section.to
}

function intervalsValid(rows: Interval[], length: number) {
  let last = 0
  for (const row of rows) {
    const end = endOf(row, length)
    if (!Number.isFinite(row.from) || !Number.isFinite(end) || row.from < last || row.from >= end || end > length) return false
    last = end
  }
  return true
}

/** Caller supplies the fingerprint computed from the actual ride, never a style name. */
export function sceneryFor(id: string, hash: string, length: number,
  input = files['../../route/presets/scenery/' + id + '.json']): Scenery | undefined {
  if (!flagship(id)) return
  const s = input as Scenery
  try {
    if (!s || s.version !== 1 || s.id !== id || !hash || s.routeHash !== hash || !Number.isFinite(length) || length <= 0 ||
        ![s.roads, s.lines, s.landmarks].every(Array.isArray) ||
        s.source.assetVersion !== 1 || ![s.source.id, s.source.attribution, s.source.retrieved].every(v => typeof v === 'string' && v.trim()) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(s.source.retrieved) || !Number.isFinite(Date.parse(s.source.retrieved)) ||
        !['illustrative', 'verified'].includes(s.source.confidence) ||
        !groups.every(g => typeof s.features[g] === 'boolean')) throw Error('missing or stale manifest')
    if (!intervalsValid(s.roads, length) || s.roads.some(r =>
      !['pass','circuit','access'].includes(r.kind) || !['none','dashed','edge'].includes(r.paint) ||
      !['grass','gravel'].includes(r.shoulder))) throw Error('invalid road section')
    const { lighting, circuit, facilities } = s.features
    if ([lighting, circuit, facilities].some(v => v !== undefined && typeof v !== 'boolean') ||
        (id !== 'nurburgring' && (circuit || facilities || s.marshalPosts))) throw Error('invalid scenery switch')
    if (s.marshalPosts && (!Array.isArray(s.marshalPosts) || s.marshalPosts.some((post, i) =>
      !Number.isFinite(post.m) || post.m < 0 || post.m >= length || ![-1, 1].includes(post.side) ||
      (i > 0 && post.m - s.marshalPosts![i - 1].m < 6)))) throw Error('invalid marshal posts')
    for (const line of s.lines) {
      if (![1,-1].includes(line.side) || !['timber','reflector','snowPole','hedge'].includes(line.asset) ||
          !Number.isFinite(line.spacing) || line.spacing < 1 || !Number.isFinite(line.offset) ||
          line.offset < 1 || line.offset > 20) throw Error('invalid roadside feature')
    }
    for (const [i, line] of s.lines.entries()) {
      if (!intervalsValid([line], length) || s.lines.slice(0, i).some(other =>
        other.side === line.side && Math.abs(line.offset - other.offset) < 1 &&
        line.from < endOf(other, length) && other.from < endOf(line, length))) throw Error('overlapping features')
    }
    const seen = new Set<string>()
    for (const l of s.landmarks) {
      const key = l.lat + ',' + l.lon
      if (seen.has(key) || l.model !== 'waysideCross' || l.elevation !== 'ground' ||
          ![l.lat,l.lon,l.heading,l.exclusionM].every(Number.isFinite) || Math.abs(l.lat) > 90 ||
          Math.abs(l.lon) > 180 || l.exclusionM < 1 || l.exclusionM > 25) throw Error('invalid landmark')
      seen.add(key)
    }
    if (s.accessWalks !== undefined && (!Array.isArray(s.accessWalks) ||
      s.accessWalks.some(w => !Number.isSafeInteger(w.osmWay) || w.osmWay <= 0 ||
        !Number.isFinite(w.width) || w.width < 1 || w.width > 5 || !Array.isArray(w.points) || w.points.length < 2 ||
        w.points.some(p => !Array.isArray(p) || p.length !== 2 ||
          !p.every(Number.isFinite) || Math.abs(p[0]) > 90 || Math.abs(p[1]) > 180)))) throw Error('invalid access walk')
    return s
  } catch (e) {
    console.warn('Optional scenery unavailable for ' + id, e)
    return
  }
}

export function roadSection(s: Scenery, d: number) {
  return s.roads.find(r => d >= r.from && (r.to === 'end' || d < r.to))
}
