import type { Waypoint } from './RouteBuilder'

/**
 * Elevation for custom routes. Preset routes ship with elevation already (see
 * scripts/gen-elevation.py), so this is only an optional enrichment:
 *
 * 1. Live lookup against an Open-Elevation-compatible endpoint. The public instance is
 *    best-effort only; point ELEVATION_API_URL at a self-hosted instance for reliability.
 *    At most MAX_LOOKUPS points are queried and the rest interpolated.
 * 2. Fallback: linear interpolation between any known elevations, else flat 0 m.
 *    Always warns, never throws.
 */
export const ELEVATION_API_URL = 'https://api.open-elevation.com/api/v1/lookup'
const MAX_LOOKUPS = 200

export async function fetchElevations(
  waypoints: Waypoint[],
  warn: (msg: string) => void = console.warn,
): Promise<Waypoint[]> {
  if (waypoints.every((w) => w.elevationM !== undefined)) return waypoints

  const stride = Math.max(1, Math.ceil(waypoints.length / MAX_LOOKUPS))
  const idx = waypoints.map((_, i) => i).filter((i) => i % stride === 0 || i === waypoints.length - 1)
  try {
    const res = await fetch(ELEVATION_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locations: idx.map((i) => ({ latitude: waypoints[i].lat, longitude: waypoints[i].lon })) }),
    })
    if (!res.ok) throw new Error(`elevation service answered ${res.status}`)
    const json = (await res.json()) as { results: { elevation: number }[] }
    if (json.results?.length !== idx.length) throw new Error('elevation service returned an unexpected result')
    const known = waypoints.map((w) => ({ ...w }))
    idx.forEach((i, k) => (known[i].elevationM = json.results[k].elevation))
    return interpolateMissing(known)
  } catch (e) {
    const out = interpolateMissing(waypoints)
    const anyKnown = waypoints.some((w) => w.elevationM !== undefined)
    warn(
      `No live elevation (${(e as Error).message}); ` +
        (anyKnown ? 'interpolating between known points.' : 'riding this route flat.'),
    )
    return out
  }
}

/** Fill gaps linearly between known elevations (by index); hold the ends; 0 m if none known. */
export function interpolateMissing(waypoints: Waypoint[]): Waypoint[] {
  const known = waypoints.map((w, i) => [i, w.elevationM] as const).filter(([, e]) => e !== undefined) as [number, number][]
  if (!known.length) return waypoints.map((w) => ({ ...w, elevationM: 0 }))
  return waypoints.map((w, i) => {
    if (w.elevationM !== undefined) return w
    const after = known.findIndex(([k]) => k > i)
    if (after === -1) return { ...w, elevationM: known[known.length - 1][1] }
    if (after === 0) return { ...w, elevationM: known[0][1] }
    const [i0, e0] = known[after - 1]
    const [i1, e1] = known[after]
    return { ...w, elevationM: e0 + ((e1 - e0) * (i - i0)) / (i1 - i0) }
  })
}
