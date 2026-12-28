const files = import.meta.glob<unknown>('../../route/presets/scenery/*.json', { eager: true, import: 'default' })

interface Interval { from: number; to: number | 'end' }
export interface RoadSection extends Interval {
  kind: 'pass' | 'circuit' | 'access' | 'path' | 'public' | 'town'
  widthM?: number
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
  features: Record<typeof groups[number], boolean> & {
    lighting?: boolean
    circuit?: boolean
    facilities?: boolean
    setts?: boolean
    water?: boolean
    crossing?: boolean
    turbines?: boolean
    velodrome?: boolean
    parcels?: boolean
    parkland?: boolean
    families?: boolean
    walls?: boolean
  }
  marshalPosts?: { m: number; side: -1 | 1 }[]
  roads: RoadSection[]
  lines: LinearFeature[]
  landmarks: Landmark[]
  accessWalks?: AccessWalk[]
}

export function flagship(id: string) { return id === 'stelvio' || id === 'nurburgring' }

const transferRoutes = ['mosel', 'flanders', 'paris-roubaix'] as const
export type TransferRoute = typeof transferRoutes[number]
export function transferRoute(id: string): id is TransferRoute {
  return transferRoutes.some(route => route === id)
}

// Regional feature permissions are independent of shared rendering quality.
const pass = ['road', 'verge', 'lighting', 'streaming']
const regional: Record<string, readonly string[]> = {
  mosel: ['parcels', 'families'],
  flanders: ['parcels', 'families'],
  'paris-roubaix': ['families'],
  chianti: ['parcels', 'families'],
  'richmond-park': ['parkland', 'families'],
  'mont-ventoux': ['geology', ...pass],
  tourmalet: ['geology', 'families', ...pass],
  'sa-calobra': ['geology', 'families', ...pass],
  'alpe-dhuez': ['walls', ...pass],
  zoncolan: ['walls', ...pass],
}
const extras = ['parcels', 'parkland', 'families', 'walls'] as const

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
  if (!flagship(id) && !transferRoute(id) && id !== 'oosterschelde' && !(id in regional)) return
  const s = input as Scenery
  try {
    if (!s || s.version !== 1 || s.id !== id || !hash || s.routeHash !== hash || !Number.isFinite(length) || length <= 0 ||
        ![s.roads, s.lines, s.landmarks].every(Array.isArray) ||
        s.source.assetVersion !== 1 || ![s.source.id, s.source.attribution, s.source.retrieved].every(v => typeof v === 'string' && v.trim()) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(s.source.retrieved) || !Number.isFinite(Date.parse(s.source.retrieved)) ||
        !['illustrative', 'verified'].includes(s.source.confidence) ||
        !groups.every(g => typeof s.features[g] === 'boolean')) throw Error('missing or stale manifest')
    if (!intervalsValid(s.roads, length) || s.roads.some(r =>
      !['none','dashed','edge'].includes(r.paint) ||
      !['grass','gravel'].includes(r.shoulder))) throw Error('invalid road section')
    if (id === 'mosel') {
      if (s.roads.at(-1)?.to !== 'end' || s.roads.some((r,i) =>
        r.from !== (i ? s.roads[i-1].to : 0) || !['path','public','town'].includes(r.kind) ||
        !Number.isFinite(r.widthM) || r.widthM! < 3 || r.widthM! > 7 ||
        (r.paint !== 'none' && (r.kind !== 'public' || r.widthM! < 5)))) throw Error('invalid Mosel road')
    } else if (s.roads.some(r => !['pass','circuit','access'].includes(r.kind) || r.widthM !== undefined)) {
      throw Error('invalid road class')
    }
    const allowed = regional[id] ?? []
    if (extras.some(f => s.features[f] !== undefined && (typeof s.features[f] !== 'boolean' || (s.features[f] && !allowed.includes(f)))))
      throw Error('invalid regional switch')
    if (!flagship(id) && !transferRoute(id) && id !== 'oosterschelde') {
      if (groups.some(g => s.features[g] && !allowed.includes(g)) ||
          (s.features.road ? s.roads.length !== 1 || s.roads[0].kind !== 'pass' ||
            s.roads[0].from !== 0 || s.roads[0].to !== 'end' : s.roads.length > 0) ||
          (s.features.lighting !== undefined && !allowed.includes('lighting')) ||
          s.lines.length || s.landmarks.length || s.accessWalks || s.marshalPosts || [s.features.setts, s.features.water, s.features.crossing,
            s.features.turbines, s.features.velodrome].some(v => v !== undefined)) throw Error('invalid regional settings')
    } else if (transferRoute(id)) {
      if (typeof s.features.setts !== 'boolean' || groups.some(g => s.features[g] && !(g === 'road' && id === 'mosel')) ||
          s.features.lighting || (id !== 'mosel' && s.roads.length) || s.lines.length || s.landmarks.length || s.accessWalks)
        throw Error('invalid road transfer settings')
    } else if (s.features.setts !== undefined) throw Error('invalid sett switch')
    const { crossing, turbines, water, velodrome } = s.features
    if ([crossing, turbines, water, velodrome].some(v => v !== undefined && typeof v !== 'boolean') ||
        (id !== 'oosterschelde' && (crossing || turbines)) || (velodrome && id !== 'paris-roubaix') ||
        (water && id !== 'mosel' && id !== 'oosterschelde') ||
        (id === 'oosterschelde' && (s.roads.length || s.lines.length || s.landmarks.length ||
          groups.some(g => s.features[g]) || s.features.lighting || s.accessWalks))) throw Error('invalid venue settings')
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
