// The real buildings along a route (baked from OpenStreetMap by scripts/gen-buildings.py):
// decoding, the shape of each footprint, what it is (house, barn, church...), how tall, which
// roof, in which regional style. Pure (no three.js), so it can be tested.
import { type RoutePoint, routeProjection } from '../route/RouteBuilder'
import { bridge } from '../bridge'
import { hashString, queryOverpass } from '../route/OSMFetcher'
import { bakeBuildings, buildingQueries, type OverpassBuilding } from './osmBuildings'
import { hash2, rng } from './noise'
import type { TerrainField } from './TerrainMesh'

/** [tag, levels, height (dm), roof shape, lat0, lon0, dlat1, dlon1, ...] in micro-degrees. */
export interface BuildingFile { source: string; buildings: (string | number)[][] }

export interface XZ { x: number; z: number }

export const LANDING_DEPTH_M = 1.65
export const LANDING_HALF_M = 0.78
const ACCESS_STEP_M = 0.5
const ACCESS_GRADE = 0.16

type AccessPoint = XZ & { y: number }
type AccessRow = [AccessPoint, AccessPoint, AccessPoint]

/** Fit a supported landing and a continuous walk to the verge. All three
 * tracks across the walk must clear the lane and meet the grade limit. */
export function planEntrance(
  door: XZ & { nx: number; nz: number; floor: number },
  field: Pick<TerrainField, 'surfaceAt' | 'distanceToEdge'>,
  blocked: (x: number, z: number) => boolean,
  distanceToWalk?: (x: number, z: number) => number,
) {
  const { x, z, nx, nz, floor } = door
  const rowAt = (d: number): AccessRow => {
    const point = (side: number) => {
      const u = x + d * nx - side * nz
      const w = z + d * nz + side * nx
      return { x: u, z: w, y: field.surfaceAt(u, w) + 0.04 }
    }
    return [point(-LANDING_HALF_M), point(0), point(LANDING_HALF_M)]
  }
  const clear = (row: AccessRow) => row.every(p => field.distanceToEdge(p.x, p.z, 24) >= 0.35 && !blocked(p.x, p.z))
  const distanceToAccess = (p: XZ) => Math.min(field.distanceToEdge(p.x, p.z, 24), distanceToWalk?.(p.x, p.z) ?? Infinity)
  // A door close to the street opens onto the pavement: shorten its landing to the verge.
  const depth = Math.min(LANDING_DEPTH_M, field.distanceToEdge(x, z, 24) - 0.45)
  if (depth < 0.6) return
  const front = rowAt(0.1), middle = rowAt(Math.min(0.8, depth / 2)), end = rowAt(depth)
  if (![front, middle, end].every(clear)) return
  const heights = [...front, ...middle, ...end].map(p => p.y)
  const level = Math.max(...heights)
  const foot = Math.min(...heights) - 0.1
  if (level - foot > 0.38 || floor - level > 0.48 || level - floor > 0.3) return
  const landing = [front[0], front[2], end[2], end[0]]
  const rows: AccessRow[] = [end.map(p => ({ ...p, y: level })) as AccessRow]
  for (let d = depth; d <= 21; d += ACCESS_STEP_M) {
    const last = rows[rows.length - 1]
    if (field.distanceToEdge(last[1].x, last[1].z, 24) <= 1.35 ||
      (distanceToWalk?.(last[1].x, last[1].z) ?? Infinity) <= 0.12) return { landing, level, foot, rows }
    const next = rowAt(d + ACCESS_STEP_M)
    if (!clear(next) || Math.abs(next[0].y - next[1].y) > 0.1 || Math.abs(next[1].y - next[2].y) > 0.1 ||
        next.some((p, i) => Math.abs(p.y - last[i].y) > ACCESS_GRADE * ACCESS_STEP_M)) return
    // At crossings or when the door faces away, stop if the walk no longer approaches the road.
    if (distanceToAccess(next[1]) >= distanceToAccess(last[1])) return
    rows.push(next)
  }
}

/** A footprint in three.js coordinates (x = east, z = -north). */
export interface Footprint {
  tag: string
  levels: number // 0: not mapped
  heightM: number // 0: not mapped
  roof: string // OSM roof:shape, '' when not mapped
  lat: number
  lon: number
  ring: XZ[]
  seed: number
}

export function decodeBuildings(file: BuildingFile, points: RoutePoint[]): Footprint[] {
  const project = routeProjection(points)
  return file.buildings.map((b) => {
    const [tag, levels, heightDm, roof, ...coords] = b as [string, number, number, string, ...number[]]
    const ring: XZ[] = []
    let lat = 0
    let lon = 0
    for (let i = 0; i < coords.length; i += 2) {
      lat += coords[i]
      lon += coords[i + 1]
      const p = project(lat / 1e6, lon / 1e6)
      ring.push({ x: p.x, z: -p.z })
    }
    return {
      tag, levels, heightM: heightDm / 10, roof,
      lat: coords[0] / 1e6, lon: coords[1] / 1e6, ring,
      seed: (Math.imul(coords[0], 73856093) ^ Math.imul(coords[1], 19349663)) >>> 0,
    }
  })
}

export function ringArea(ring: XZ[]): number {
  let s = 0
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]
    const b = ring[(i + 1) % ring.length]
    s += a.x * b.z - b.x * a.z
  }
  return s / 2 // signed
}

export interface Shape {
  area: number
  centre: XZ // of the oriented bounding box
  axis: XZ // unit vector along its long side
  halfLong: number
  halfShort: number
  rectangularity: number // footprint area / box area: 1 for a rectangle
}

/** The smallest box around the footprint (one side along one of its edges). */
export function footprintShape(ring: XZ[]): Shape {
  const area = Math.abs(ringArea(ring))
  let best: Shape | null = null
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]
    const b = ring[(i + 1) % ring.length]
    const len = Math.hypot(b.x - a.x, b.z - a.z)
    if (len < 1e-6) continue
    const ux = (b.x - a.x) / len
    const uz = (b.z - a.z) / len
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity
    for (const p of ring) {
      const u = p.x * ux + p.z * uz
      const v = -p.x * uz + p.z * ux
      u0 = Math.min(u0, u); u1 = Math.max(u1, u)
      v0 = Math.min(v0, v); v1 = Math.max(v1, v)
    }
    const boxArea = (u1 - u0) * (v1 - v0)
    if (best && boxArea >= best.halfLong * best.halfShort * 4) continue
    const cu = (u0 + u1) / 2
    const cv = (v0 + v1) / 2
    const centre = { x: cu * ux - cv * uz, z: cu * uz + cv * ux }
    const long = u1 - u0 >= v1 - v0
    best = {
      area, centre,
      axis: long ? { x: ux, z: uz } : { x: -uz, z: ux },
      halfLong: Math.max(u1 - u0, v1 - v0) / 2,
      halfShort: Math.min(u1 - u0, v1 - v0) / 2,
      rectangularity: boxArea > 0 ? area / boxArea : 0,
    }
  }
  return best ?? { area, centre: ring[0], axis: { x: 1, z: 0 }, halfLong: 0, halfShort: 0, rectangularity: 0 }
}

export type Region = 'french-alpine' | 'alpine' | 'mediterranean' | 'lowlands' | 'english' | 'continental'

/** The building tradition of the area, from where it is; a heuristic for the preset routes. */
export function regionAt(lat: number, lon: number): Region {
  if (lat > 50.5) return lon < 1.6 ? 'english' : 'lowlands'
  if (lat > 42.4 && lat < 43.4 && lon > -2 && lon < 3) return 'alpine' // the Pyrenees: stone and slate
  if (lat < 44.7) return 'mediterranean'
  return 'continental'
}

/** Mountain villages build alike whatever the country: above this, chalets. */
const ALPINE_FROM_M: Record<Region, number> = { 'french-alpine': Infinity, alpine: 0, continental: 600, mediterranean: 900, lowlands: Infinity, english: Infinity }

export function styleAt(region: Region, groundM: number): Region {
  return groundM >= ALPINE_FROM_M[region] ? 'alpine' : region
}

export type Kind = 'house' | 'small' | 'barn' | 'church' | 'large'
export type Roof = 'gable' | 'hip' | 'flat'

const SMALL = new Set(['shed', 'garage', 'garages', 'hut', 'cabin', 'carport', 'service', 'transformer_tower', 'kiosk', 'toilets', 'lavoir', 'storage_tank'])
const BARN = new Set(['barn', 'farm_auxiliary', 'stable', 'cowshed', 'sty', 'greenhouse', 'silo'])
const CHURCH = new Set(['church', 'chapel', 'cathedral', 'religious', 'shrine'])
const LARGE = new Set(['apartments', 'hotel', 'industrial', 'warehouse', 'commercial', 'retail', 'supermarket', 'school', 'public', 'hospital', 'office', 'civic', 'sports_hall', 'university', 'dormitory', 'manufacture'])

interface Palette { walls: number[]; upper?: number[]; plinth?: number; roofs: number[]; pitchDeg: number; hip: number; lowRise?: boolean }

// Colours per tradition; one is picked per building. `upper`: the wooden upper floor of a chalet.
const PALETTES: Record<Region, Palette> = {
  'french-alpine': { walls: [0xd8d0bc, 0xe7dfcc, 0xc4bda9, 0xddd8cd], plinth: 0x8c8981, roofs: [0x55575c, 0x67696b, 0x45484b], pitchDeg: 30, hip: 0.1 },
  alpine: { walls: [0xe9e2d3, 0xd8cdb8, 0xf1ece2, 0xcfc4ae], upper: [0x8a5a35, 0x7a4e2e, 0x93653e], plinth: 0x8d877d, roofs: [0x4b4b50, 0x5c4a3c, 0x3f3f44, 0x6a5444], pitchDeg: 24, hip: 0.1 },
  mediterranean: { walls: [0xe3c79a, 0xd9b38a, 0xead8b5, 0xc9a37a, 0xd8b98f, 0xb9a283], roofs: [0xb5603b, 0xa8553a, 0xc06d45, 0x9e5236], pitchDeg: 18, hip: 0.55 },
  // Flemish farmhouses: mostly one storey with living space under a steep roof.
  lowlands: { walls: [0xb36a50, 0xa86048, 0xbd7a5c, 0x9e6a52, 0xe8e2d6], roofs: [0x3c3c42, 0x9a4a30, 0x2f2f35, 0x8a3f2c], pitchDeg: 42, hip: 0.15, lowRise: true },
  english: { walls: [0xb79a6a, 0xa8865a, 0x9c5a40, 0xc2a77a], roofs: [0x4a4d55, 0x55585f, 0x5e4a40], pitchDeg: 35, hip: 0.3 },
  continental: { walls: [0xeee6d6, 0xe7d8b8, 0xd9d0c0, 0xe9dcc0], plinth: 0x9a948a, roofs: [0x9b4a33, 0x7d4a36, 0x8c5a40], pitchDeg: 30, hip: 0.25 },
}
const STONE = 0xb8b0a0
const BARN_WOOD = [0x7a5333, 0x6b4a2f, 0x8a6240]
const FLAT_ROOF = 0x7d7d80

/** A wall treatment of a regional family: colour and finish, optional timber upper floor and stone
 * base, painted surrounds (`trim`) and shutters, null where the tradition has none. */
export interface Facade { wall: number; finish: 'plaster' | 'brick' | 'stone'; upper?: number; plinth?: number; trim: number | null; shutter: number | null }
export interface RoofFinish { material: 'slate' | 'tile'; color: number; pitchDeg: number; hip: number }
export interface Family { facades: [Facade, Facade, Facade]; roofs: [RoofFinish, RoofFinish] }

// Step 14: small building families per route, illustrative of each tradition. Each house takes
// one facade and one roof from its OSM seed, so neighbours vary and reloads agree.
export const FAMILIES: Record<string, Family> = {
  // Flemish brick farmhouses: tarred plinths, some whitewashed, pantiles or dark glazed tiles.
  flanders: {
    facades: [
      { wall: 0xa05a44, finish: 'brick', plinth: 0x5a5450, trim: 0xf0ede6, shutter: null },
      { wall: 0x7f4a3c, finish: 'brick', plinth: 0x4d4a47, trim: null, shutter: null },
      { wall: 0xe9e4d8, finish: 'brick', plinth: 0x3f3d3b, trim: null, shutter: 0x2f4a3a },
    ],
    roofs: [{ material: 'tile', color: 0x8e4430, pitchDeg: 45, hip: 0.1 }, { material: 'tile', color: 0x34363b, pitchDeg: 42, hip: 0.1 }],
  },
  // Northern French brick terraces, some with stone dressings.
  'paris-roubaix': {
    facades: [
      { wall: 0xa4543e, finish: 'brick', plinth: 0x6b6660, trim: 0xd8d0c0, shutter: null },
      { wall: 0xb8684a, finish: 'brick', plinth: 0x5f5a55, trim: null, shutter: null },
      { wall: 0x8f4a38, finish: 'brick', plinth: 0x4f4b47, trim: 0xe6e0d4, shutter: null },
    ],
    roofs: [{ material: 'slate', color: 0x3a3c42, pitchDeg: 40, hip: 0.05 }, { material: 'tile', color: 0x9a4f35, pitchDeg: 38, hip: 0.1 }],
  },
  // Mosel riverside: render with red sandstone dressings, timber-framed upper floors, slate.
  mosel: {
    facades: [
      { wall: 0xf0ece2, finish: 'plaster', plinth: 0x9c6a52, trim: 0xb27a60, shutter: null },
      { wall: 0xead9b0, finish: 'plaster', plinth: 0x8a7f72, trim: 0xe0d8c8, shutter: 0x5a6a50 },
      { wall: 0xefe8d8, finish: 'plaster', upper: 0x5a3a2a, plinth: 0x8c8378, trim: null, shutter: null },
    ],
    roofs: [{ material: 'slate', color: 0x3b3d44, pitchDeg: 48, hip: 0.1 }, { material: 'slate', color: 0x45474e, pitchDeg: 42, hip: 0.35 }],
  },
  // Tuscan farmhouses: rubble stone, ochre and pale render, louvred shutters, coppi roofs.
  chianti: {
    facades: [
      { wall: 0xb8a88e, finish: 'stone', plinth: 0x9b8e7a, trim: null, shutter: 0x6b4a32 },
      { wall: 0xd9b07a, finish: 'plaster', plinth: 0xa2957f, trim: 0xece2cc, shutter: 0x4f6248 },
      { wall: 0xe8dcc2, finish: 'plaster', plinth: 0xa89a84, trim: null, shutter: 0x6a4b35 },
    ],
    roofs: [{ material: 'tile', color: 0xb2603e, pitchDeg: 18, hip: 0.55 }, { material: 'tile', color: 0x9f5338, pitchDeg: 20, hip: 0.3 }],
  },
  // Mallorcan render and marès stone with green shutters.
  'sa-calobra': {
    facades: [
      { wall: 0xcdb48a, finish: 'stone', plinth: 0xa89878, trim: null, shutter: 0x4c6b45 },
      { wall: 0xf1ece0, finish: 'plaster', plinth: 0xb0a690, trim: 0xd9c9a4, shutter: 0x4c6b45 },
      { wall: 0xdcbb88, finish: 'plaster', plinth: 0xa69a84, trim: null, shutter: 0x7a4b32 },
    ],
    roofs: [{ material: 'tile', color: 0xb7653f, pitchDeg: 17, hip: 0.2 }, { material: 'tile', color: 0xa85a3a, pitchDeg: 20, hip: 0.1 }],
  },
  // Pyrenean villages such as Barèges: granite rubble and render under slate.
  tourmalet: {
    facades: [
      { wall: 0xa19c92, finish: 'stone', plinth: 0x7e7a72, trim: 0xd9d4c8, shutter: 0x5a6b5c },
      { wall: 0xe6e2d8, finish: 'plaster', plinth: 0x8a867d, trim: null, shutter: 0x7b5236 },
      { wall: 0xdcd2bc, finish: 'plaster', plinth: 0x8a867d, trim: 0xb8b2a6, shutter: 0x48607a },
    ],
    roofs: [{ material: 'slate', color: 0x4a4c52, pitchDeg: 45, hip: 0.25 }, { material: 'slate', color: 0x55575c, pitchDeg: 40, hip: 0.1 }],
  },
  // English park lodges and stables: red and yellow stock brick, white stucco, slate or clay tile.
  'richmond-park': {
    facades: [
      { wall: 0x9a5442, finish: 'brick', plinth: 0x5e5651, trim: 0xeeeae0, shutter: null },
      { wall: 0xbfa074, finish: 'brick', plinth: 0x6a645c, trim: 0xeeeae0, shutter: null },
      { wall: 0xeeeae0, finish: 'plaster', plinth: 0x8c877e, trim: null, shutter: null },
    ],
    roofs: [{ material: 'slate', color: 0x4b4e56, pitchDeg: 35, hip: 0.45 }, { material: 'tile', color: 0x8c4d3a, pitchDeg: 42, hip: 0.2 }],
  },
}
/** Confirmed industrial and sporting tags: plain cladding, no house dressing. */
const PLAIN = new Set(['industrial', 'warehouse', 'manufacture', 'factory', 'sports_hall', 'sports_centre', 'stadium', 'grandstand', 'hangar', 'riding_hall'])
// Untagged footprints can be homes, but confirmed public, commercial and
// industrial sites should never acquire domestic bays and roof details.
export function residentialTag(tag: string) {
  return !PLAIN.has(tag) && (!LARGE.has(tag) || tag === 'apartments' || tag === 'hotel' || tag === 'dormitory')
}

const CLADDING = [0xb7b3a9, 0xa6a39a, 0xc9c4b6]

export interface Plan {
  kind: Kind
  levels: number
  wallM: number // height of the walls above the highest ground under them
  roof: Roof
  pitch: number // rad
  wall: number
  upper: number | null // colour above the ground floor (chalet wood), null: same as `wall`
  plinth: number | null
  roofColor: number
  roofMaterial?: RoofFinish['material']
  windows: boolean
  /** The family facade (step 14), for the near-rider dressing. */
  facade?: Facade
  /** Industrial or sporting: no shutters, surrounds, balconies or planting. */
  plain?: boolean
}

/** What a footprint is and how it is built: from its tags, else from its size and shape. */
export function planBuilding(fp: Footprint, shape: Shape, style: Region, village = false, family?: Family): Plan {
  const r = rng(fp.seed)
  const pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length) % xs.length]
  const pal = PALETTES[style]
  const plain = !!family && PLAIN.has(fp.tag)
  const roofing = family && !plain ? family.roofs[Math.floor(hash2(fp.seed, 2, 14) * 2)] : undefined
  const area = shape.area
  const kind: Kind = CHURCH.has(fp.tag) ? 'church'
    : BARN.has(fp.tag) ? 'barn'
    : SMALL.has(fp.tag) || area < 28 ? 'small'
    : LARGE.has(fp.tag) || area > 450 ? 'large'
    : 'house'

  let levels = fp.levels
  if (!levels) {
    const x = r()
    levels = kind === 'small' ? 1
      : kind === 'barn' ? 2
      : kind === 'church' ? 3
      : kind === 'large' ? (['apartments', 'hotel'].includes(fp.tag) ? 3 + Math.floor(x * 3)
        : pal.lowRise ? 1 + Math.floor(x * 2)
        : fp.tag === 'yes' && area > 700 ? 3 + Math.floor(x * 3) : 2 + Math.floor(x * 2))
      : pal.lowRise ? (area < 70 || x < 0.6 ? 1 : 2)
      : area < 70 ? 1 + Math.floor(x * 2)
      : x < 0.8 ? 2 : 3
  }
  levels = Math.min(levels, 12)
  const levelM = kind === 'church' ? 3.4 : kind === 'barn' ? 2.8 : 2.9
  let wallM = kind === 'small' ? 2.5 : levels * levelM + 0.3
  // Houses, barns and churches get a pitched roof over their box unless far from rectangular
  // (an L-shaped house still reads as a house); big irregular blocks get a flat one.
  const pitched = shape.halfShort > 1 && (shape.rectangularity > 0.82 || (kind !== 'large' && shape.rectangularity > 0.6))
  let roof: Roof = !pitched ? 'flat'
    : fp.roof === 'flat' ? 'flat'
    : fp.roof === 'hipped' ? 'hip'
    : fp.roof === 'gabled' ? 'gable'
    : kind === 'large' && area > 900 ? 'flat'
    : r() < (roofing?.hip ?? pal.hip) && kind !== 'church' ? 'hip' : 'gable'
  if (shape.halfShort > 14 && roof !== 'flat') roof = 'flat' // a ridge 10 m up looks like a hangar
  const pitchDeg = roofing?.pitchDeg ?? pal.pitchDeg
  const pitch = ((kind === 'church' ? pitchDeg + 12 : kind === 'small' ? pitchDeg * 0.7 : pitchDeg) * Math.PI) / 180
  // A mapped height is to the ridge: the walls stop where the roof begins.
  if (fp.heightM > 0) wallM = Math.max(2.3, fp.heightM - (roof === 'flat' ? 0 : shape.halfShort * Math.tan(pitch)))

  if (village && (kind === 'house' || kind === 'large')) {
    // Mineral plaster below a boarded storey. Keep surveyed dimensions and roof geometry intact.
    const timber = levels > 1 && r() < (kind === 'large' ? 0.3 : 0.62)
    return {
      kind, levels, wallM, roof, pitch, windows: true,
      wall: pick([0xe5d6ae, 0xede6d7, 0xf0cd9d, 0xe7d9c7, 0xd7b59d, 0xd2c7af, 0xe2e1cd]),
      upper: timber ? pick([0x826049, 0x674534, 0x986c49, 0x705345]) : null,
      plinth: pick([0x998e7c, 0x8c8173, 0xa39b8d, 0x796f63]),
      roofColor: roof === 'flat' ? FLAT_ROOF : pick([0x604e47, 0x6a6060, 0x855140, 0x4a4749]),
    }
  }
  const facade = family && !plain && kind !== 'church' && kind !== 'barn' ? family.facades[Math.floor(hash2(fp.seed, 1, 14) * 3)] : undefined
  if (facade || plain) {
    return {
      kind, levels, wallM, roof, pitch, facade, plain,
      wall: facade?.wall ?? pick(CLADDING),
      upper: facade?.upper !== undefined && levels > 1 && kind !== 'small' ? facade.upper : null,
      plinth: kind === 'small' ? null : facade?.plinth ?? null,
      roofColor: roof === 'flat' ? FLAT_ROOF : roofing?.color ?? 0x6d6f72,
      roofMaterial: roofing?.material,
      windows: kind === 'house' || kind === 'large',
    }
  }
  const wall = kind === 'church' ? STONE : kind === 'barn' ? pick(BARN_WOOD) : pick(pal.walls)
  return {
    kind, levels, wallM, roof, pitch, wall,
    upper: kind === 'house' && pal.upper && levels > 1 && r() < 0.6 ? pick(pal.upper) : null,
    plinth: kind === 'small' ? null : pal.plinth ?? null,
    roofColor: roof === 'flat' ? FLAT_ROOF : pick(pal.roofs),
    windows: kind === 'house' || kind === 'large' || kind === 'church',
  }
}

/** Circuit grounds: flat-roofed, light-clad service buildings rather than farmhouses. */
export function paddockPlan(fp: Footprint, plan: Plan): Plan {
  const r = rng(fp.seed ^ 0x2c1b3c6d)
  const small = plan.kind === 'small'
  const levels = small ? 1 : fp.levels || 2
  return {
    ...plan,
    kind: small ? 'small' : 'large',
    levels,
    wallM: fp.heightM > 0 ? Math.max(2.3, fp.heightM) : small ? 2.8 : levels * 3.4 + 0.6,
    roof: 'flat',
    wall: [0xe4e6e4, 0xd6dadb, 0xeceae3, 0xcfd4d6][Math.floor(r() * 4)],
    upper: null,
    plinth: 0x5f666b,
    roofColor: FLAT_ROOF,
    windows: !small,
  }
}

/** Point-in-polygon and distance to the edges, over a grid of footprints. */
export class BuildingIndex {
  private cells = new Map<string, number[]>()
  private static CELL = 25

  private rings: XZ[][] = []

  constructor(rings: XZ[][]) {
    for (const ring of rings) this.add(ring)
  }

  add(ring: XZ[]) {
    const C = BuildingIndex.CELL
    const i = this.rings.push(ring) - 1
    const xs = ring.map((p) => p.x)
    const zs = ring.map((p) => p.z)
    for (let cx = Math.floor(Math.min(...xs) / C); cx <= Math.floor(Math.max(...xs) / C); cx++)
      for (let cz = Math.floor(Math.min(...zs) / C); cz <= Math.floor(Math.max(...zs) / C); cz++) {
        const key = `${cx},${cz}`
        const list = this.cells.get(key)
        if (list) list.push(i)
        else this.cells.set(key, [i])
      }
  }

  /** True inside a building or within `margin` metres of one. */
  blocked(x: number, z: number, margin = 0): boolean {
    const C = BuildingIndex.CELL
    const seen = new Set<number>()
    for (let cx = Math.floor((x - margin) / C); cx <= Math.floor((x + margin) / C); cx++)
      for (let cz = Math.floor((z - margin) / C); cz <= Math.floor((z + margin) / C); cz++)
        for (const i of this.cells.get(`${cx},${cz}`) ?? []) {
          if (seen.has(i)) continue
          seen.add(i)
          if (insideRing(this.rings[i], x, z) || (margin > 0 && edgeDistance(this.rings[i], x, z) < margin)) return true
        }
    return false
  }
}

export function insideRing(ring: XZ[], x: number, z: number): boolean {
  let hit = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]
    const b = ring[j]
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) hit = !hit
  }
  return hit
}

function edgeDistance(ring: XZ[], x: number, z: number): number {
  let best = Infinity
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]
    const b = ring[(i + 1) % ring.length]
    const ex = b.x - a.x
    const ez = b.z - a.z
    const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez || 1)))
    best = Math.min(best, Math.hypot(a.x + ex * t - x, a.z + ez * t - z))
  }
  return best
}

const baked = import.meta.glob<BuildingFile>('../route/presets/buildings/*.json', { import: 'default' })

/** How long a ride waits for an imported route's buildings before it starts without them. */
const WAIT_MS = 45_000
const asking = new Map<string, Promise<BuildingFile | null>>()

/**
 * The buildings along a route: baked with the presets; for an imported route (given its
 * points), from the app's cache, else from OpenStreetMap and then cached. Null when there are
 * none to be had in `waitMs` (offline, or Overpass busy on a first ride): the ride goes on
 * without them, and if they still come they are kept for the next ride (never added mid-ride).
 */
export async function loadBuildings(routeId?: string, points?: { lat: number; lon: number }[], waitMs = WAIT_MS): Promise<BuildingFile | null> {
  const file = routeId ? baked[`../route/presets/buildings/${routeId}.json`] : undefined
  if (file) return file()
  if (!routeId || !points || points.length < 2) return null
  const queries = buildingQueries(points)
  const key = `buildings_v1_${hashString(queries.join('\n'))}`
  try {
    const cached = await bridge?.cacheRead(key)
    if (cached) return JSON.parse(cached) as BuildingFile
  } catch {
    // unreadable cache entry: ask again
  }
  let job = asking.get(key)
  if (!job) {
    job = askOverpass(points, queries, key).finally(() => asking.delete(key))
    asking.set(key, job)
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), waitMs) })
  return Promise.race([job, late]).finally(() => clearTimeout(timer))
}

async function askOverpass(points: { lat: number; lon: number }[], queries: string[], key: string) {
  const check = (json: unknown) => {
    if (!Array.isArray((json as { elements?: unknown }).elements)) throw new Error('Overpass answered without elements')
  }
  try {
    const elements: OverpassBuilding[] = []
    for (const query of queries) {
      // The servers are often busy: a second round after a pause.
      const text = await queryOverpass(query, check, 100_000)
        .catch(() => new Promise((r) => setTimeout(r, 5000)).then(() => queryOverpass(query, check, 100_000)))
      elements.push(...(JSON.parse(text) as { elements: OverpassBuilding[] }).elements)
    }
    const found = bakeBuildings(points, elements)
    await bridge?.cacheWrite(key, JSON.stringify(found)).catch(() => {})
    return found
  } catch (e) {
    console.warn('Buildings unavailable for this route:', e)
    return null
  }
}
