import { create } from 'zustand'
import { bridge, bridgeError } from '../bridge'
import type { RoutePoint } from '../route/RouteBuilder'
import { PRESET_SEGMENTS } from '../route/presetSegments'
import { matchSegments, parseStravaTime, segmentQueryBoxes, type RouteSegment } from '../route/segments'

export interface RouteSegments {
  status: 'loading' | 'ready' | 'error'
  segments: RouteSegment[]
  fetchedAt: number | null
  error: string | null
}

interface Cached { fetchedAt: number; routeLengthM: number; segments: RouteSegment[] }

// Strava data is refreshed rather than kept indefinitely; KOM times change too.
const MAX_AGE_MS = 7 * 24 * 3600_000
const MAX_BOXES = 40 // explore calls per lookup, within Strava's ~100 calls / 15 min
const cacheKey = (routeId: string) => `strava-segments-${routeId}`
const lengthOf = (points: RoutePoint[]) => points[points.length - 1].distanceFromStartM

interface SegmentState {
  byRoute: Record<string, RouteSegments>
  /** Segments saved for this route on this computer, if recent and for the same geometry. */
  loadCached: (routeId: string, points: RoutePoint[]) => Promise<void>
  /** Asks Strava for the segments along the route and saves them. */
  find: (routeId: string, points: RoutePoint[]) => Promise<void>
}

/** Strava segments per route: found with the athlete's Strava connection, cached on disk. */
export const SegmentStore = create<SegmentState>((set, get) => {
  const put = (routeId: string, entry: RouteSegments) => set({ byRoute: { ...get().byRoute, [routeId]: entry } })
  return {
    byRoute: {},

    loadCached: async (routeId, points) => {
      if (!bridge || get().byRoute[routeId]) return
      try {
        const c = JSON.parse((await bridge.cacheRead(cacheKey(routeId))) ?? 'null') as Cached | null
        if (!c || Date.now() - c.fetchedAt > MAX_AGE_MS || Math.abs(c.routeLengthM - lengthOf(points)) > 1) return
        if (!get().byRoute[routeId]) put(routeId, { status: 'ready', segments: c.segments, fetchedAt: c.fetchedAt, error: null })
      } catch {
        // no usable cache: the rider can look the segments up
      }
    },

    find: async (routeId, points) => {
      if (!bridge || get().byRoute[routeId]?.status === 'loading') return
      const previous = get().byRoute[routeId]
      put(routeId, { status: 'loading', segments: previous?.segments ?? [], fetchedAt: previous?.fetchedAt ?? null, error: null })
      try {
        // Long routes get larger boxes so one lookup stays within the call budget.
        const chunkM = Math.max(2000, lengthOf(points) / (MAX_BOXES - 1))
        // Popular segments (explore; skipped where Strava refuses it), the preset route's built-in
        // ones and the rider's starred ones.
        const boxes = segmentQueryBoxes(points, chunkM)
        const [explored, known] = await Promise.all([
          bridge.stravaExploreSegments(boxes),
          bridge.stravaKnownSegments(boxes[0], PRESET_SEGMENTS[routeId] ?? []),
        ])
        const candidates = new Map([...explored, ...known.candidates].map((c) => [c.id, c]))
        const matched = matchSegments(points, [...candidates.values()])
        const records = new Map(known.records.map((r) => [r.id, r]))
        const missing = matched.map((m) => m.id).filter((id) => !records.has(id))
        for (const r of await bridge.stravaSegmentRecords(missing)) records.set(r.id, r)
        const segments: RouteSegment[] = matched.map((m) => {
          const r = records.get(m.id)
          return {
            id: m.id, name: m.name, startM: m.startM, endM: m.endM, distanceM: m.distanceM, avgGrade: m.avgGrade,
            climbCategory: m.climbCategory, komS: parseStravaTime(r?.kom), qomS: parseStravaTime(r?.qom), prS: r?.prS ?? null,
          }
        })
        const fetchedAt = Date.now()
        put(routeId, { status: 'ready', segments, fetchedAt, error: null })
        const cached: Cached = { fetchedAt, routeLengthM: lengthOf(points), segments }
        await bridge.cacheWrite(cacheKey(routeId), JSON.stringify(cached)).catch(() => {}) // still shown this session
      } catch (e) {
        put(routeId, { status: 'error', segments: previous?.segments ?? [], fetchedAt: previous?.fetchedAt ?? null, error: bridgeError(e) })
      }
    },
  }
})
