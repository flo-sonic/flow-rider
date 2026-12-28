import previews from './previews.json'
import profiles from './profiles.json'
import { regionAt, type Region } from '../buildings'

export type EnvironmentStyle = typeof profiles.styles.alpine
export type RouteEnvironment = Omit<typeof profiles.routes.stelvio, 'hairpinLabel' | 'ridgeStepM' | 'reliefSize' | 'styleOverrides'> & {
  /** Apply only on this route. Keep imported routes and their cached colours independent. */
  styleOverrides?: Partial<EnvironmentStyle>
  ridgeStepM?: number
  reliefSize?: number
  hairpinLabel: string | null
  /** Carriageway width (m) where no interval applies; 7 m when absent. */
  roadWidthM?: number
  /** [fromM, toM, widthM] along the route, e.g. narrow cobbled climbs. */
  roadWidths?: number[][]
  /** The building tradition, where not the style's (imported routes). */
  architecture?: Region
}
export function routeEnvironment(id?: string): RouteEnvironment | undefined {
  return id ? (profiles.routes as Record<string, RouteEnvironment>)[id] : undefined
}
export function environmentStyle(id?: string): EnvironmentStyle {
  return styleOf(routeEnvironment(id))
}
export function styleOf(env?: RouteEnvironment): EnvironmentStyle {
  const style = (profiles.styles as Record<string, EnvironmentStyle>)[env?.style ?? 'alpine'] ?? profiles.styles.alpine
  return env?.styleOverrides ? { ...style, ...env.styleOverrides } : style
}

/**
 * The regional style an imported route is drawn in, from where it is and how high it climbs:
 * the presets' regions where it lies in one, otherwise by climate and altitude.
 */
export function importedStyle(points: { lat: number; lon: number; elevationM: number }[]): string {
  const mid = points[Math.floor(points.length / 2)]
  const { lat, lon } = mid
  const top = Math.max(...points.map(p => p.elevationM))
  const within = (s: number, n: number, w: number, e: number) => lat >= s && lat <= n && lon >= w && lon <= e
  if (within(49.8, 61, -11, 1.8)) return 'english'
  if (top >= 900 && within(42.2, 43.6, -2.5, 3.3)) return 'pyrenean'
  if (top >= 900 && within(44, 46.5, 5.3, 7.2)) return 'french-alps'
  if (top >= 900 && within(45.5, 48, 7, 16.5)) return 'alpine'
  const south = Math.abs(lat) < 44.7
  if (south && top >= 1200) return 'limestone'
  if (south) return 'mediterranean'
  return top >= 1200 ? 'alpine' : 'lowlands'
}

// Styles drawn for one region build in its tradition; the broader ones leave it to regionAt.
const REGIONAL_ARCHITECTURE: Record<string, Region> = { english: 'english', 'french-alps': 'french-alpine', pyrenean: 'alpine' }

/** The full mapped world for an imported route, in its region's style. */
export function importedEnvironment(points: { lat: number; lon: number; elevationM: number }[]): RouteEnvironment {
  const style = importedStyle(points)
  const mid = points[Math.floor(points.length / 2)]
  return {
    style, enabled: true, hairpinLabel: null,
    features: { terrain: true, vegetation: true, buildings: true, road: true, atmosphere: true },
    architecture: REGIONAL_ARCHITECTURE[style] ?? regionAt(mid.lat, mid.lon),
  }
}
export function architecture(style: EnvironmentStyle): Region {
  return style.architecture as Region
}

export function routePreviews(id: string): { m: number; label: string }[] {
  return (previews as Record<string, { m: number; label: string }[]>)[id] ?? []
}

const FULL_WIDTH_M = 7
const TAPER_M = 15

/** Half the carriageway width at a distance along the route, tapering between intervals. */
export function roadHalfWidth(env: RouteEnvironment | undefined, distanceM: number): number {
  if (!env?.features.road) return FULL_WIDTH_M / 2
  const base = env.roadWidthM ?? FULL_WIDTH_M
  // Weighted by how far inside each interval; touching intervals meet halfway.
  let weight = 0
  let sum = 0
  for (const [from, to, w] of env.roadWidths ?? []) {
    const inside = Math.min(1, Math.min(distanceM - from, to - distanceM) / TAPER_M + 0.5)
    if (inside <= 0) continue
    const t = inside * inside * (3 - 2 * inside)
    weight += t
    sum += t * w
  }
  return (weight > 1 ? sum / weight : base * (1 - weight) + sum) / 2
}
