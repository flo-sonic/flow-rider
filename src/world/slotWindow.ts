import { type RoutePoint, sampleRoute } from '../route/RouteBuilder'

// Roadside objects are placed per slot of route distance. Which slots are shown goes by
// straight-line distance from the rider, not by distance along the route: on a climb the
// hairpins above are a kilometre ahead on the route but only a hundred metres away on the
// hillside in view, and their trees must already be there.

/** Centre (three.js x, z) of every slot of `slotM` metres along the route. */
export function slotCentres(points: RoutePoint[], slotM: number): Float64Array {
  const end = points[points.length - 1].distanceFromStartM
  const n = Math.floor(end / slotM) + 1
  const out = new Float64Array(n * 2)
  for (let s = 0; s < n; s++) {
    const p = sampleRoute(points, Math.min(end, (s + 0.5) * slotM))
    out[s * 2] = p.x
    out[s * 2 + 1] = -p.z
  }
  return out
}

/** Slots whose centre lies within `radius` of (x, z), nearest first, with their distances. */
export function slotsNear(centres: Float64Array, x: number, z: number, radius: number): { slot: number; dist: number }[] {
  const out: { slot: number; dist: number }[] = []
  for (let s = 0; s < centres.length / 2; s++) {
    const dist = Math.hypot(centres[s * 2] - x, centres[s * 2 + 1] - z)
    if (dist <= radius) out.push({ slot: s, dist })
  }
  return out.sort((a, b) => a.dist - b.dist)
}

/**
 * Size factor for objects near the edge of the window: they grow in over the last `fadeM`
 * metres instead of popping in (by the time they are full size they are well inside it).
 */
export function edgeScale(dist: number, radius: number, fadeM: number): number {
  const t = Math.max(0, Math.min(1, (radius - dist) / fadeM))
  return t * t * (3 - 2 * t)
}
