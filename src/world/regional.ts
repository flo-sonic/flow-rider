import { sampleRoute, type RoutePoint } from '../route/RouteBuilder'
import type { Landscape } from './Landscape'
import { hash2, valueNoise } from './noise'

// Sward height relative to a meadow, proportion of straw, and local flower colours.
// These are illustrative planting choices, independent of mapped land cover.
const regions = {
  chianti:        { height: 1.18, straw: .83, flowers: [0xecd99b, 0xd5734b, 0xf2e5bf] },
  mosel:          { height: 1.12, straw: .16, flowers: [0xfff4db, 0xe7ca69, 0xa39dc7] },
  'richmond-park': { height: 1.66, straw: .63, flowers: [0xe8dec5, 0xd7b451, 0xb898ad] },
  flanders:       { height: 1.25, straw: .24, flowers: [0xf8ebd1, 0xeac35b, 0xdbaebc] },
  'paris-roubaix': { height: 1.36, straw: .59, flowers: [0xf8e8b7, 0xd56146, 0x879ac4] },
  oosterschelde:  { height: 1.48, straw: .52, flowers: [0xe4c3ce, 0xbaa1bf, 0xf0eac9] },
  nurburgring:    { height: .85, straw: .09, flowers: [0xf4ebcf, 0xe7c965, 0xb3a0c9] },
}
export type RegionId = keyof typeof regions
export function regionFor(id?: string) {
  return id && Object.hasOwn(regions, id) ? id as RegionId : undefined
}
export function sward(id: RegionId) { return regions[id] }

export interface BorderPlant {
  x: number
  z: number
  kind: 'spruce' | 'broadleaf' | 'scrub'
  size: number
  margin: number
}

// Follow the road tangent so rows survive streaming-cell boundaries and bends.
// Leave gaps between runs for views across fields. Actual parcel, road and
// building clearances are evaluated lazily when the forest cell is populated.
export function fieldBorders(points: RoutePoint[], map: Landscape): BorderPlant[] {
  const id = map.region
  const tuscan = id === 'chianti', hedge = id === 'flanders' || id === 'paris-roubaix'
  const coast = id === 'oosterschelde'
  if (!tuscan && !hedge && !coast) return []
  const out: BorderPlant[] = []
  const step = tuscan ? 6.2 : coast ? 3 : 1.72
  const limit = points[points.length - 1].distanceFromStartM
  for (const side of [-1, 1]) {
    const seed = 327 + side
    for (let n = 1; n * step < limit; n++) {
      const d = n * step
      const row = valueNoise(d / (tuscan ? 46 : 70), side, seed)
      const patch = valueNoise(d / 9, side, seed + 3)
      const r = hash2(n, side, seed)
      const tree = hedge && n % 7 === 0 && row > .16 && patch > -.25 && r > .23
      if (!tree && row + patch * .21 < (tuscan ? .48 : coast ? .44 : id === 'flanders' ? .08 : .39)) continue
      if (r < (tuscan ? .12 : coast ? .25 : .04)) continue
      const a = sampleRoute(points, d - 2), b = sampleRoute(points, d + 2)
      const dx = b.x - a.x, dz = b.z - a.z
      const verge = tree ? 6.8 : tuscan ? 6.1 : coast ? 5.2 : 3.45
      const offset = (map.roadHalfWidth(d) + verge + .8 * patch + (r - .5) * (coast ? 4 : .56)) * side / (Math.hypot(dx, dz) || 1)
      const x = (a.x + b.x) / 2 + dz * offset, z = -(a.z + b.z) / 2 + dx * offset
      const size = tree ? .83 + .45 * r : tuscan ? .97 + .45 * r : (.84 + .31 * r + .22 * patch) * (coast ? .77 : 1)
      out.push({ x, z, kind: tree ? 'broadleaf' : tuscan ? 'spruce' : 'scrub', size, margin: (tree ? 4.5 : 1.65) * size })
    }
  }
  return out
}
