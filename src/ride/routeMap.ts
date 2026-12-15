// Geometry for the pause screen's route map: which stretch of road to show, how to fit it into the
// map (north up), and a round scale bar. Pure, so it can be tested.
import type { RoutePoint } from '../route/RouteBuilder'

export const MAP_BEHIND_M = 300 // the map shows a little of the road ridden…
export const MAP_AHEAD_M = 2600 // …and the next couple of km: about six hairpins on the Stelvio
export const MAP_MIN_SPAN_M = 500 // never zoomed in further than this across

type XZ = Pick<RoutePoint, 'x' | 'z'>

/** Map pixels from route metres (x east, z north), north up. */
export interface MapFrame { pxPerM: number; project: (p: XZ) => [number, number] }

/** Fits the points into a size × size box with `pad` px to spare, centred, north up. */
export function fitFrame(points: XZ[], size: number, pad: number, minSpanM = 0): MapFrame {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
  for (const p of points) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x)
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z)
  }
  const pxPerM = (size - 2 * pad) / Math.max(maxX - minX, maxZ - minZ, minSpanM, 1)
  const cx = (minX + maxX) / 2
  const cz = (minZ + maxZ) / 2
  return { pxPerM, project: (p) => [size / 2 + (p.x - cx) * pxPerM, size / 2 - (p.z - cz) * pxPerM] }
}

/** The route points the map frames around the rider at `atM` (`here` is the rider's own point). */
export function roadWindow(points: RoutePoint[], atM: number, here: XZ): XZ[] {
  const from = atM - MAP_BEHIND_M
  const to = atM + MAP_AHEAD_M
  return [...points.filter((p) => p.distanceFromStartM >= from && p.distanceFromStartM <= to), here]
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
