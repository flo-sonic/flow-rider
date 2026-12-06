import { create } from 'zustand'
import { buildRoute, routeStats, type RoutePoint, type Waypoint } from './RouteBuilder'

/** A route the rider brought in (GPX file or OSM relation), kept between sessions. */
export interface ImportedRoute {
  id: string
  name: string
  subtitle: string
  points: RoutePoint[]
  distanceM: number
  elevationGainM: number
}

interface Saved { id: string; name: string; subtitle: string; waypoints: Waypoint[] }

const KEY = 'spinroad.routes'

// Imported routes are often recorded rides, whose heights wobble from point to point; averaging
// over ±5 points (about ±50 m at the 10 m import spacing) keeps that noise out of the gradient.
const SMOOTH_RADIUS = 5

const toRoute = (s: Saved): ImportedRoute => {
  const points = buildRoute(s.waypoints, SMOOTH_RADIUS)
  return { id: s.id, name: s.name, subtitle: s.subtitle, points, ...routeStats(points) }
}

function read(): Saved[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(list) ? list.filter((s) => s && typeof s.id === 'string' && Array.isArray(s.waypoints) && s.waypoints.length > 1) : []
  } catch {
    return []
  }
}

/** Saves the list; false when storage is unavailable or full (the routes then last for this session). */
function write(list: Saved[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
    return true
  } catch {
    return false
  }
}

interface ImportedRoutesState {
  saved: Saved[]
  routes: ImportedRoute[]
  /** Adds (or replaces, same id) a route from evenly spaced waypoints with elevation. Returns whether it was saved to disk. */
  add: (s: Saved) => { route: ImportedRoute; persisted: boolean }
  remove: (id: string) => void
  /** Gives a route a new name (blank names are ignored). */
  rename: (id: string, name: string) => void
}

export const ImportedRoutes = create<ImportedRoutesState>((set, get) => {
  const saved = read()
  const routes: ImportedRoute[] = []
  for (const s of saved) {
    try {
      routes.push(toRoute(s))
    } catch {
      // a broken entry is skipped
    }
  }
  return {
    saved,
    routes,
    add: (s) => {
      const route = toRoute(s)
      const list = [...get().saved.filter((x) => x.id !== s.id), s]
      set({ saved: list, routes: [...get().routes.filter((r) => r.id !== s.id), route] })
      return { route, persisted: write(list) }
    },
    remove: (id) => {
      const list = get().saved.filter((x) => x.id !== id)
      set({ saved: list, routes: get().routes.filter((r) => r.id !== id) })
      write(list)
    },
    rename: (id, name) => {
      const trimmed = name.trim()
      if (!trimmed) return
      const list = get().saved.map((x) => (x.id === id ? { ...x, name: trimmed } : x))
      set({ saved: list, routes: get().routes.map((r) => (r.id === id ? { ...r, name: trimmed } : r)) })
      write(list)
    },
  }
})
