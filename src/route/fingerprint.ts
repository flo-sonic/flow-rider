import type { RoutePoint } from './RouteBuilder'

/** Shared with the offline landscape bake. Decimal rounding is explicit in both runtimes. */
export async function routeFingerprint(route: RoutePoint[]): Promise<string> {
  const canonical = route.map(p => [p.lat, p.lon, p.elevationM].map(n => Math.floor(n * 1e6 + 0.5)).join(',')).join('\n')
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical))
  return [...new Uint8Array(bytes)].map(n => n.toString(16).padStart(2, '0')).join('')
}
