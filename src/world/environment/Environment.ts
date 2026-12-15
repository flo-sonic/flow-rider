import previews from './previews.json'
import profiles from './profiles.json'
import type { Region } from '../buildings'

export type EnvironmentStyle = typeof profiles.styles.alpine
export type RouteEnvironment = Omit<typeof profiles.routes.stelvio, 'hairpinLabel' | 'ridgeStepM' | 'reliefSize'> & {
  ridgeStepM?: number
  reliefSize?: number
  hairpinLabel: string | null
  preview?: boolean
  /** Carriageway width (m) where no interval applies; 7 m when absent. */
  roadWidthM?: number
  /** [fromM, toM, widthM] along the route, e.g. narrow cobbled climbs. */
  roadWidths?: number[][]
}
export function routeEnvironment(id?: string): RouteEnvironment | undefined {
  return id ? (profiles.routes as Record<string, RouteEnvironment>)[id] : undefined
}
export function environmentStyle(id?: string): EnvironmentStyle {
  const name = routeEnvironment(id)?.style ?? 'alpine'
  return (profiles.styles as Record<string, EnvironmentStyle>)[name] ?? profiles.styles.alpine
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
