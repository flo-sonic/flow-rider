import type { RoutePoint } from '../../src/route/RouteBuilder'

/** A straight route heading `bearingDeg` (or following `heading(d)`), elevation `elev(d)`, a point every 25 m. */
export function route(lengthM: number, elev: (d: number) => number, heading: (d: number) => number = () => 0): RoutePoint[] {
  const pts: RoutePoint[] = []
  let x = 0
  let z = 0
  for (let d = 0; d <= lengthM; d += 25) {
    if (d > 0) {
      const b = (heading(d - 25) * Math.PI) / 180
      x += 25 * Math.sin(b)
      z += 25 * Math.cos(b)
    }
    pts.push({ distanceFromStartM: d, elevationM: elev(d), gradientPercent: 0, lat: 0, lon: 0, x, z })
  }
  for (let i = 0; i < pts.length - 1; i++) pts[i].gradientPercent = ((pts[i + 1].elevationM - pts[i].elevationM) / 25) * 100
  return pts
}

/** Flat, then a climb of `lengthM` at `grade` % from `startM`, then flat. */
export const climbAt = (startM: number, lengthM: number, grade: number) => (d: number) =>
  100 + (Math.min(Math.max(d - startM, 0), lengthM) * grade) / 100
