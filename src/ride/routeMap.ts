// Geometry shared by the pause screen and the companion's static route previews.
import { sampleRoute, type RoutePoint } from '../route/RouteBuilder'
import { summitOf, type Hairpin } from '../world/roadside'

type XZ = Pick<RoutePoint, 'x' | 'z'>
type XY = [number, number]

export const MAP_SIZE = 400
export const MAP_PAD = 44
export const BADGE_RADIUS = 9
const BADGE_GAP_PX = 20

interface MapBadge { number: number; distanceM: number; at: XY }
export interface RouteMapDrawing {
  path: string
  pxPerM: number
  badges: MapBadge[]
  summit: { at: XY; elevationM: number } | null
}

/** Map pixels from route metres (x east, z north), north up. */
export interface MapFrame { pxPerM: number; project: (p: XZ) => XY }

/** Fits the points into a size × size box with `pad` px to spare, centred, north up. */
export function fitFrame(points: XZ[], size: number, pad: number): MapFrame {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
  for (const p of points) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x)
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z)
  }
  const pxPerM = (size - 2 * pad) / Math.max(maxX - minX, maxZ - minZ, 1)
  const cx = (minX + maxX) / 2
  const cz = (minZ + maxZ) / 2
  return { pxPerM, project: (p) => [size / 2 + (p.x - cx) * pxPerM, size / 2 - (p.z - cz) * pxPerM] }
}

export function mapPath(points: XZ[], frame: MapFrame, minSpacingPx = 0): string {
  const coordinates: XY[] = []
  for (const [i, point] of points.entries()) {
    const at = frame.project(point)
    const last = coordinates[coordinates.length - 1]
    // At preview size, points less than a pixel apart can share a vertex.
    if (last && i < points.length - 1 && Math.hypot(at[0] - last[0], at[1] - last[1]) < minSpacingPx) continue
    coordinates.push(at)
  }
  return 'M' + coordinates.map((at) => at.map((v) => v.toFixed(1)).join(',')).join('L')
}

/** Path for one covered interval, including its interpolated ends. */
export function mapLegPath(points: RoutePoint[], frame: MapFrame, fromM: number, toM: number): string {
  if (toM <= fromM) return ''
  const start = sampleRoute(points, fromM)
  const end = sampleRoute(points, toM)
  return mapPath([start, ...points.slice(start.index + 1, end.index + 1), end], frame)
}

/** Place bends in priority order, skipping numbers that would overlap. */
export function mapHairpinBadges(points: RoutePoint[], hairpins: Hairpin[], frame: MapFrame): MapBadge[] {
  const badges: MapBadge[] = []
  for (const { number, distanceM } of hairpins) {
    if (number <= 0) continue
    const at = frame.project(sampleRoute(points, distanceM))
    if (badges.some((badge) => Math.hypot(badge.at[0] - at[0], badge.at[1] - at[1]) < BADGE_GAP_PX)) continue
    badges.push({ number, distanceM, at })
  }
  return badges
}

export function mapSummit(points: RoutePoint[], frame: MapFrame): RouteMapDrawing['summit'] {
  const { topM, elevationM, climb } = summitOf(points)
  return climb ? { at: frame.project(sampleRoute(points, topM)), elevationM } : null
}

const METRIC_BARS: [number, string][] = [[100, '100 m'], [200, '200 m'], [500, '500 m'], [1000, '1 km'], [2000, '2 km'], [5000, '5 km']]
const YARD_M = 0.9144
const MILE_M = 1609.344
const IMPERIAL_BARS: [number, string][] = [
  [100 * YARD_M, '100 yd'], [200 * YARD_M, '200 yd'], [500 * YARD_M, '500 yd'], [MILE_M / 2, '½ mi'], [MILE_M, '1 mi'], [2 * MILE_M, '2 mi'],
]

/** The longest round length that fits in `maxPx` (the shortest one if none does). */
export function scaleBar(pxPerM: number, maxPx: number, units: 'metric' | 'imperial'): { lengthM: number; label: string } {
  const bars = units === 'metric' ? METRIC_BARS : IMPERIAL_BARS
  const [lengthM, label] = bars.filter(([m]) => m * pxPerM <= maxPx).pop() ?? bars[0]
  return { lengthM, label }
}
