import { type XZ, insideRing } from './buildings'
import { rng } from './noise'
import { ROAD_HALF_WIDTH } from './RoadMesh'
import type { TerrainField } from './TerrainMesh'

// Gardens behind the houses of a mapped village: a fenced plot on the side of
// the house away from the road, with fruit trees, sometimes a hedge and a
// vegetable bed. Planned here; fences and beds are built with the houses
// (BuildingMesh), trees and hedges are planted with the forest (Forest).

export type FenceKind = 'rail' | 'picket'

/** One straight run of fence or hedge, from `a` to `b`, with an optional gate gap centred at `gate` (0–1). */
export interface Boundary { a: XZ; b: XZ; kind: FenceKind | 'hedge'; gate?: number }

export interface Garden {
  ring: XZ[] // the plot: along the house wall (extended), then out and back
  boundaries: Boundary[]
  beds: XZ[][] // flat rectangles on the ground
  trees: { x: number; z: number; size: number }[]
  hedge: { x: number; z: number; size: number }[]
}

const ROAD_CLEAR_M = ROAD_HALF_WIDTH + 2.5
const MAX_SPREAD_M = 3 // ground height spread across a plot

/**
 * Plans a garden for the house standing on `walls` (a box ring), or null when
 * there is no room: the plot must stay clear of the road, other buildings and
 * the gardens already planned, on ground no steeper than a garden would be.
 */
export function planGarden(walls: XZ[], seed: number, field: TerrainField,
  blocked: (x: number, z: number, margin: number) => boolean, taken: Garden[]): Garden | null {
  const village = field.landscape?.scenery?.features.village
  const rand = rng(seed ^ 0x27d4eb2f)
  const ccw = walls.reduce((s, a, i) => { const b = walls[(i + 1) % walls.length]; return s + a.x * b.z - b.x * a.z }, 0) > 0
  // The walls facing away from the road first.
  const sides = walls.map((p, i) => {
    const q = walls[(i + 1) % walls.length]
    const len = Math.hypot(q.x - p.x, q.z - p.z)
    const ex = (q.x - p.x) / len, ez = (q.z - p.z) / len
    const nx = ccw ? ez : -ez, nz = ccw ? -ex : ex
    const away = field.distanceToRoad((p.x + q.x) / 2 + nx * 7, (p.z + q.z) / 2 + nz * 7, 40)
    return { p, q, len, ex, ez, nx, nz, away }
  }).sort((a, b) => b.away - a.away)

  for (const side of sides.slice(0, 2)) {
    if (side.len < 4) continue
    for (const depth of [9 + rand() * 5, 7, 4.5]) {
      const left = 0.8 + rand() * 2.6, right = 0.8 + rand() * 2.6
      const { p, q, ex, ez, nx, nz } = side
      const A = { x: p.x - ex * left, z: p.z - ez * left }, B = { x: q.x + ex * right, z: q.z + ez * right }
      const ring = [A, B, { x: B.x + nx * depth, z: B.z + nz * depth }, { x: A.x + nx * depth, z: A.z + nz * depth }]
      const width = side.len + left + right
      if (!clear(ring, width, depth, ex, ez, nx, nz, field, blocked, taken)) continue
      return furnish(ring, width, depth, left, right, ex, ez, nx, nz, rand, !!village)
    }
  }
  return null
}

function clear(ring: XZ[], width: number, depth: number, ex: number, ez: number, nx: number, nz: number,
  field: TerrainField, blocked: (x: number, z: number, margin: number) => boolean, taken: Garden[]) {
  const [A] = ring
  const centre = { x: (ring[0].x + ring[2].x) / 2, z: (ring[0].z + ring[2].z) / 2 }
  const reach = Math.hypot(width, depth) / 2
  // Only the gardens near enough to touch this one.
  const near = taken.filter((g) => {
    const c = { x: (g.ring[0].x + g.ring[2].x) / 2, z: (g.ring[0].z + g.ring[2].z) / 2 }
    return Math.hypot(c.x - centre.x, c.z - centre.z) < reach + Math.hypot(g.ring[2].x - g.ring[0].x, g.ring[2].z - g.ring[0].z) / 2
  })
  if (near.some((g) => g.ring.some((c) => insideRing(ring, c.x, c.z)))) return false
  const nu = Math.ceil(width / 2.5), nv = Math.ceil(depth / 2.5)
  for (let a = 0; a <= nu; a++) for (let b = 0; b <= nv; b++) {
    // From 1.3 m off the wall line, so the house's own walls don't count.
    const u = (a / nu) * width, v = 1.3 + (b / nv) * (depth - 1.3)
    const x = A.x + ex * u + nx * v, z = A.z + ez * u + nz * v
    if (field.landscape?.scenery?.features.village && (field.distanceToEdge(x, z, 20) < 2.5 || field.landscape.water(x, z) > 0.2)) return false
    if (near.some((g) => insideRing(g.ring, x, z)) || blocked(x, z, 1.2) || field.distanceToRoad(x, z, 20) < ROAD_CLEAR_M) return false
  }
  const heights = [...ring, centre].map((p) => field.surfaceAt(p.x, p.z))
  return Math.max(...heights) - Math.min(...heights) <= MAX_SPREAD_M
}

function furnish(ring: XZ[], width: number, depth: number, left: number, right: number, ex: number, ez: number, nx: number, nz: number, rand: () => number, village: boolean): Garden {
  const [A, B, C, D] = ring
  const at = (u: number, v: number) => ({ x: A.x + ex * u + nx * v, z: A.z + ez * u + nz * v })
  const fence: FenceKind = rand() < 0.45 ? 'picket' : 'rail'
  const hedgeBack = rand() < (village ? 0.6 : 0.3)
  // Fence the open sides and the wall line beyond the house; the far side may be a hedge. A gate in one side.
  const gateSide = rand() < 0.5 ? 1 : 3
  const boundaries: Boundary[] = [
    { a: B, b: C, kind: fence, gate: gateSide === 1 ? 0.3 + rand() * 0.2 : undefined },
    { a: C, b: D, kind: hedgeBack ? 'hedge' : fence },
    { a: D, b: A, kind: fence, gate: gateSide === 3 ? 0.5 + rand() * 0.2 : undefined },
    { a: A, b: at(left, 0), kind: fence },
    { a: at(width - right, 0), b: B, kind: fence },
  ]
  const hedge: Garden['hedge'] = []
  if (hedgeBack) {
    const n = Math.max(2, Math.round(width / 1.15))
    for (let i = 0; i <= n; i++) {
      const t = i / n, p = { x: D.x + (C.x - D.x) * t, z: D.z + (C.z - D.z) * t }
      hedge.push({ x: p.x - nx * 0.5, z: p.z - nz * 0.5, size: 0.62 + rand() * 0.18 })
    }
  }
  const beds: XZ[][] = []
  let bed: { u0: number; u1: number; v0: number; v1: number } | null = null
  if (depth > 6 && width > 6 && rand() < 0.55) {
    // A vegetable bed parallel to the house, a path's width out from it.
    const length = Math.min(width - 3, 2.5 + rand() * 3)
    const u0 = 1.5 + rand() * (width - 3 - length)
    bed = { u0, u1: u0 + length, v0: 2.2, v1: 3.4 }
    beds.push([at(bed.u0, bed.v0), at(bed.u1, bed.v0), at(bed.u1, bed.v1), at(bed.u0, bed.v1)])
  }
  // Fruit trees, spaced apart, off the house, the fence and the bed.
  const trees: Garden['trees'] = []
  const want = depth < 6 ? 0 : Math.min(4, Math.max(1, Math.round((width * depth) / 45)))
  for (let k = 0; k < want * 6 && trees.length < want; k++) {
    const u = 2 + rand() * (width - 4), v = 3.4 + rand() * Math.max(0, depth - 5.6)
    if (bed && u > bed.u0 - 1.8 && u < bed.u1 + 1.8 && v < bed.v1 + 1.8) continue
    const p = at(u, v)
    if (trees.some((t) => Math.hypot(t.x - p.x, t.z - p.z) < 4.5)) continue
    trees.push({ ...p, size: 0.4 + rand() * 0.2 })
  }
  return { ring, boundaries, beds, trees, hedge }
}
