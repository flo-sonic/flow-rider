import { MathUtils } from 'three'
import type { RoutePoint } from '../../route/RouteBuilder'
import type { Scenery } from '../environment/Scenery'

// N57 bridge limits and first/last machinery axes, in metres along the baked route.
// © OpenStreetMap contributors (ODbL), ways 758115485, 383122139, 854669601.
export const channels = [
  { from: 3805, to: 4640, first: 3879.2, last: 4553.8, gates: 15 },
  { from: 5400, to: 6291, first: 5485.5, last: 6204.5, gates: 16 },
  { from: 10115, to: 11681, first: 10200.5, last: 11594, gates: 31 },
]
export const trackEntry = 15670
export const deckHeight = 9
export function onDeck(d: number) {
  return channels.some(c => d >= c.from && d <= c.to)
}

// Apply only to the separate, rounded display path. The DEM samples the sea floor.
export function fitVenueHeight(points: RoutePoint[], features?: Scenery['features']) {
  if (features?.crossing) {
    for (const p of points) {
      for (const c of channels) {
        const gap = Math.max(c.from - p.distanceFromStartM, p.distanceFromStartM - c.to)
        if (gap < 190) p.elevationM = MathUtils.lerp(deckHeight, p.elevationM, MathUtils.smoothstep(gap, 4, 190))
      }
    }
  }
  if (features?.velodrome) {
    const level = points.at(-1)!.elevationM
    for (const p of points) {
      const t = MathUtils.smoothstep(p.distanceFromStartM, trackEntry - 45, trackEntry)
      if (t) p.elevationM = MathUtils.lerp(p.elevationM, level, t)
    }
  }
}

export function banking(d: number) {
  return Math.tan(Math.PI / 12) * MathUtils.smoothstep(d, 15740, 15787) * (1 - MathUtils.smoothstep(d, 15848, 15895))
}
