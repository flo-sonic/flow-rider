// Ride recovery: while a real ride runs, a snapshot of it is written every 30 s (and right
// away when the app hits an error). If the app crashes or is closed mid-ride, Home offers to
// finish that ride from the snapshot: it goes to the summary and into the history as usual.

import { isPracticeResult, type PracticeResult } from './sectionPractice'
import { bridge } from '../bridge'
import type { RoutePoint } from '../route/RouteBuilder'
import { RouteStore, type RouteMeta } from '../route/RouteStore'
import { DeviceStore } from '../sensors/DeviceStore'
import { WorkoutStore, type Adjustment } from '../workout/WorkoutStore'
import type { Workout } from '../workout/workouts'
import { ghostLapTimeS, isGhostTrace, type GhostTrace } from './ghost'
import { isPacingResult, type PacingResult } from './pacingResult'
import { isHistoryRide } from './history'
import { metricsBuffer, type RideSample } from './MetricsBuffer'
import { ChapterStore } from './ChapterStore'
import { isChapterAttempt, type ChapterAttempt } from './chapterTiming'
import { SegmentTimer } from './segmentTimer'

export const SNAPSHOT_INTERVAL_MS = 30_000
const KEY = 'ride-in-progress' // a cache file in the app (userData/cache), localStorage in a browser
const LOCAL_KEY = 'spinroad.ride-in-progress'

export interface RideSnapshot {
  v: 1
  chapters?: ChapterAttempt
  savedAtMs: number
  routeName: string
  practice?: PracticeResult
  routeMeta: RouteMeta
  routePoints: RoutePoint[]
  pacing?: PacingResult
  workout: Workout | null
  adjustments: Adjustment[]
  samples: RideSample[]
  bestLap?: GhostTrace
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)

/** The stored snapshot, or null when there is none, it is damaged, or the ride is too short to keep. */
export function parseSnapshot(text: string | null): RideSnapshot | null {
  if (!text) return null
  let s: RideSnapshot
  try {
    s = JSON.parse(text)
  } catch {
    return null
  }
  if (!s || s.v !== 1 || typeof s.routeName !== 'string' || !isNum(s.savedAtMs)) return null
  if (s.chapters !== undefined && !isChapterAttempt(s.chapters)) delete s.chapters
  if (!Array.isArray(s.routePoints) || s.routePoints.length < 2) return null
  if (!Array.isArray(s.samples) || !s.samples.every((x) => x && isNum(x.timestampS) && isNum(x.power) && isNum(x.distanceM))) return null
  if (s.practice !== undefined && !isPracticeResult(s.practice)) delete s.practice
  if (!isHistoryRide(s.samples)) return null
  if (s.pacing !== undefined && !isPacingResult(s.pacing)) delete s.pacing
  const { bestLap, ...snapshot } = s
  return {
    ...snapshot, routeMeta: s.routeMeta ?? {}, workout: s.workout ?? null,
    adjustments: Array.isArray(s.adjustments) ? s.adjustments : [],
    ...(isGhostTrace(bestLap) && ghostLapTimeS(bestLap) !== null ? { bestLap } : {}),
  }
}

/** The ride being ridden now, or null for a demo ride or before the first recorded second. */
export function currentSnapshot(nowMs = Date.now()): RideSnapshot | null {
  if (DeviceStore.getState().sourceMode !== 'ble' || metricsBuffer.length === 0) return null
  const route = RouteStore.getState()
  const { workout, adjustments } = WorkoutStore.getState()
  return {
    chapters: ChapterStore.getState().attempt ?? undefined,
    v: 1, savedAtMs: nowMs, routeName: route.name, routeMeta: route.meta, routePoints: route.points,
    practice: metricsBuffer.practice ?? undefined,
    workout, adjustments, samples: metricsBuffer.samples,
    pacing: metricsBuffer.pacing ?? undefined,
    ...(metricsBuffer.bestLap ? { bestLap: metricsBuffer.bestLap } : {}),
  }
}

async function write(text: string): Promise<void> {
  if (bridge) await bridge.cacheWrite(KEY, text)
  else localStorage.setItem(LOCAL_KEY, text)
}

/** Writes the ride in progress, if there is one worth keeping. Never throws. */
export async function saveRideSnapshot(): Promise<void> {
  const snap = currentSnapshot()
  if (!snap || !isHistoryRide(snap.samples)) return
  try {
    await write(JSON.stringify(snap))
  } catch (e) {
    console.warn('Could not save the ride in progress:', e)
  }
}

export async function loadRideSnapshot(): Promise<RideSnapshot | null> {
  try {
    return parseSnapshot(bridge ? await bridge.cacheRead(KEY) : localStorage.getItem(LOCAL_KEY))
  } catch {
    return null
  }
}

/** Forgets the snapshot: the ride ended normally, was recovered, or was discarded. */
export async function clearRideSnapshot(): Promise<void> {
  try {
    await write('')
  } catch (e) {
    console.warn('Could not clear the saved ride:', e)
  }
}

/** Puts the snapshot's ride back as the ride that just ended, ready for the summary screen. */
export function restoreRide(snap: RideSnapshot): void {
  RouteStore.getState().load(snap.routePoints, snap.routeName, snap.routeMeta)
  WorkoutStore.setState({ workout: snap.workout, adjustments: snap.adjustments })
  SegmentTimer.getState().reset()
  ChapterStore.setState({ checkpoints: [], attempt: snap.chapters ?? null })
  metricsBuffer.clear()
  for (const s of snap.samples) metricsBuffer.push(s)
  metricsBuffer.practice = snap.practice ?? null
  metricsBuffer.bestLap = snap.bestLap ?? null
  metricsBuffer.pacing = snap.pacing ?? null
}
