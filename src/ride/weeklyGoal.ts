// Weekly goal (distance, climbing or time) and the progress towards it, split by power zone.
import { stepClimb, startClimb } from '../route/climbing'
import { powerZone } from '../workout/workouts'
import type { TimelineRide } from './history'
import type { RideSample } from './MetricsBuffer'

export type GoalMetric = 'distance' | 'elevation' | 'time'
/** `target` in metres (distance, elevation) or seconds (time). */
export interface WeeklyGoal { metric: GoalMetric; target: number }

/** How much of a ride was ridden in each power zone (index 0 = Z1 … 6 = Z7). */
export interface ZoneSplit { timeS: number[]; distanceM: number[]; gainM: number[] }

const ZONES = 7
const zeros = () => Array.from({ length: ZONES }, () => 0)

/** Per-second samples split by the power zone (at `ftpW`) each second was ridden in. Coasting counts as Z1. */
export function zoneSplit(samples: RideSample[], ftpW: number): ZoneSplit {
  const out: ZoneSplit = { timeS: zeros(), distanceM: zeros(), gainM: zeros() }
  let climb = startClimb(samples[0]?.elevationM ?? 0)
  samples.forEach((s, i) => {
    const z = powerZone(ftpW > 0 ? s.power / ftpW : 0) - 1
    out.timeS[z]++
    out.distanceM[z] += Math.max(0, s.distanceM - (i ? samples[i - 1].distanceM : 0))
    const next = stepClimb(climb, s.elevationM)
    out.gainM[z] += next.gainM - climb.gainM
    climb = next
  })
  return out
}

export function isZoneSplit(x: unknown): x is ZoneSplit {
  const z = x as ZoneSplit
  const ok = (a: unknown) => Array.isArray(a) && a.length === ZONES && a.every((v) => typeof v === 'number' && v >= 0)
  return !!z && ok(z.timeS) && ok(z.distanceM) && ok(z.gainM)
}

export function isWeeklyGoal(x: unknown): x is WeeklyGoal {
  const g = x as WeeklyGoal
  return !!g && ['distance', 'elevation', 'time'].includes(g.metric) && typeof g.target === 'number' && g.target > 0
}

/** Monday 00:00 (local time) of the week containing `nowMs`, in unix seconds. */
export function weekStartS(nowMs: number): number {
  const d = new Date(nowMs)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return Math.floor(d.getTime() / 1000)
}

const KEY = { distance: 'distanceM', elevation: 'gainM', time: 'timeS' } as const
type GoalRide = TimelineRide & { zones?: ZoneSplit }
const total = (r: GoalRide, m: GoalMetric) =>
  (m === 'distance' ? r.summary.distanceM : m === 'elevation' ? r.summary.elevationGainM : r.summary.movingTimeS) ?? 0

export interface WeeklyProgress {
  perZone: number[] // goal units ridden in each power zone
  unzoned: number // from rides saved without a zone split
  done: number
  fraction: number // done / target, may exceed 1
}

/** This week's rides (Monday to now) counted towards the goal. */
export function weeklyProgress(rides: GoalRide[], goal: WeeklyGoal, nowMs: number): WeeklyProgress {
  const from = weekStartS(nowMs)
  const perZone = zeros()
  let unzoned = 0
  for (const r of rides) {
    if (r.startedAt < from || r.startedAt > nowMs / 1000) continue
    const values = r.zones?.[KEY[goal.metric]]
    // Older rides counted every upward fluctuation in the zone split. Retain the recorded
    // summary for those rides. Their per-zone climbing cannot be recovered from aggregates.
    const amount = total(r, goal.metric)
    if (values && (goal.metric !== 'elevation' || Math.abs(values.reduce((a, b) => a + b, 0) - amount) < 0.001)) {
      values.forEach((v, i) => (perZone[i] += v))
    } else {
      unzoned += amount
    }
  }
  const done = perZone.reduce((a, b) => a + b, 0) + unzoned
  return { perZone, unzoned, done, fraction: done / goal.target }
}
