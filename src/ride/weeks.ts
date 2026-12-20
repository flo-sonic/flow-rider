// Ride history by calendar week (Monday to Sunday, local time) and the change from week to week.
import { totals, type TimelineRide } from './history'
import { weekStartS, type GoalMetric } from './weeklyGoal'

export type Totals = ReturnType<typeof totals>

export interface Week<Ride extends TimelineRide = TimelineRide> {
  startS: number // Monday 00:00, unix seconds
  rides: Ride[] // newest first
  totals: Totals
  dayTimeS: number[] // moving time per weekday, Monday first
}

export type HistoryItem<Ride extends TimelineRide = TimelineRide> =
  /** `prev`: the week before, up to the same point for the current week; null before the first ride. */
  | { kind: 'week'; week: Week<Ride>; prev: Totals | null; current: boolean }
  /** A run of weeks without rides, from Monday `fromS` to Monday `toS` (exclusive). */
  | { kind: 'gap'; fromS: number; toS: number; weeks: number }

/** Monday 00:00 `n` weeks after `startS` (before, for negative `n`). Day steps, so a DST week is 167 or 169 h. */
export function addWeeks(startS: number, n: number): number {
  const d = new Date(startS * 1000)
  d.setDate(d.getDate() + 7 * n)
  return Math.floor(d.getTime() / 1000)
}

/** The same weekday and clock time one week before `nowMs`, in unix seconds. */
function sameTimeLastWeek(nowMs: number): number {
  const d = new Date(nowMs)
  d.setDate(d.getDate() - 7)
  return d.getTime() / 1000
}

function byWeek<Ride extends TimelineRide>(rides: Ride[]): Map<number, Ride[]> {
  const out = new Map<number, Ride[]>()
  for (const r of rides) {
    const s = weekStartS(r.startedAt * 1000)
    out.set(s, [...(out.get(s) ?? []), r])
  }
  return out
}

function weekOf<Ride extends TimelineRide>(startS: number, rides: Ride[]): Week<Ride> {
  const dayTimeS = Array.from({ length: 7 }, () => 0)
  for (const r of rides) dayTimeS[(new Date(r.startedAt * 1000).getDay() + 6) % 7] += r.summary.movingTimeS ?? 0
  return { startS, rides: [...rides].sort((a, b) => b.startedAt - a.startedAt), totals: totals(rides), dayTimeS }
}

/**
 * The history from the current week back to the first ride's week, newest first. The current
 * week is always there; other weeks without rides are folded into gaps.
 */
export function historyItems<Ride extends TimelineRide>(rides: Ride[], nowMs: number): HistoryItem<Ride>[] {
  if (!rides.length) return []
  const weeks = byWeek(rides)
  const current = weekStartS(nowMs)
  const starts = [...weeks.keys()]
  const first = Math.min(...starts)
  const last = Math.max(current, ...starts)
  const items: HistoryItem<Ride>[] = []
  let gap: Extract<HistoryItem, { kind: 'gap' }> | null = null
  for (let s = last; s >= first; s = addWeeks(s, -1)) {
    const rs = weeks.get(s) ?? []
    const isCurrent = s === current
    if (!rs.length && !isCurrent) {
      if (gap) { gap.fromS = s; gap.weeks++ } else gap = { kind: 'gap', fromS: s, toS: addWeeks(s, 1), weeks: 1 }
      continue
    }
    if (gap) { items.push(gap); gap = null }
    const prevStart = addWeeks(s, -1)
    const cutoff = isCurrent ? sameTimeLastWeek(nowMs) : Infinity
    const prev = prevStart < first ? null : totals((weeks.get(prevStart) ?? []).filter((r) => r.startedAt < cutoff))
    items.push({ kind: 'week', week: weekOf(s, rs), prev, current: isCurrent })
  }
  return items
}

/** The last `count` weeks up to and including the current one, oldest first, empty weeks included. */
export function lastWeeks<Ride extends TimelineRide>(rides: Ride[], nowMs: number, count: number): Week<Ride>[] {
  const weeks = byWeek(rides)
  const current = weekStartS(nowMs)
  return Array.from({ length: count }, (_, i) => {
    const s = addWeeks(current, i - count + 1)
    return weekOf(s, weeks.get(s) ?? [])
  })
}

/** Change from `prev` to `cur` as a fraction; 'new' when there was nothing before, null when there is nothing either way. */
export function change(cur: number, prev: number): number | 'new' | null {
  if (prev > 0) return (cur - prev) / prev
  return cur > 0 ? 'new' : null
}

export const metricValue = (t: Totals, m: GoalMetric) =>
  m === 'distance' ? t.distanceM : m === 'elevation' ? t.elevationGainM : t.movingTimeS

/** Average weekly `metric` over the finished weeks in `weeks`, counting only weeks from the first ride's on. */
export function weeklyAverage(weeks: Week[], nowMs: number, firstRideS: number, metric: GoalMetric) {
  const current = weekStartS(nowMs)
  const firstWeek = weekStartS(firstRideS * 1000)
  const done = weeks.filter((w) => w.startS < current && w.startS >= firstWeek)
  return done.length ? { value: done.reduce((a, w) => a + metricValue(w.totals, metric), 0) / done.length, weeks: done.length } : null
}
