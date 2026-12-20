import type { ReactNode } from 'react'
import type { GoalMetric, WeeklyGoal, WeeklyProgress } from '../ride/weeklyGoal'
import { distanceUnit, elevationUnit, fmtDistance, fmtElevation } from '../settings/format'
import type { Settings } from '../settings/SettingsStore'
import { POWER_ZONE_NAMES } from '../workout/workouts'

export const METRIC_LABEL: Record<GoalMetric, string> = { distance: 'Distance', elevation: 'Climbing', time: 'Time' }

/** Goal units (m or s) → display units (km/mi, m/ft, hours). */
export function toDisplay(metric: GoalMetric, v: number, units: Settings['units']): number {
  return metric === 'distance' ? fmtDistance(v, units) : metric === 'elevation' ? fmtElevation(v, units) : v / 3600
}
export const unitOf = (metric: GoalMetric, units: Settings['units']) =>
  metric === 'distance' ? distanceUnit(units) : metric === 'elevation' ? elevationUnit(units) : 'h'

export function fmt(metric: GoalMetric, v: number, units: Settings['units']): string {
  if (metric === 'time') {
    const min = Math.round(v / 60)
    return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')} h`
  }
  const d = toDisplay(metric, v, units)
  return `${metric === 'distance' ? d.toFixed(1) : Math.round(d)} ${unitOf(metric, units)}`
}

export function WeeklyGoalProgress({ goal, progress: p, units, action }: {
  goal: WeeklyGoal; progress: WeeklyProgress; units: Settings['units']; action?: ReactNode
}) {
  // Segments are a share of the goal; once past it, a share of what was ridden (the bar is full).
  const denom = Math.max(goal.target, p.done)
  const segments = [
    ...p.perZone.map((v, i) => ({ key: `z${i + 1}`, label: `Z${i + 1} ${POWER_ZONE_NAMES[i]}`, v })),
    { key: 'unzoned', label: 'Rides without zone data', v: p.unzoned },
  ].filter((s) => s.v > 0)

  return (
    <section className="weekly-goal" aria-labelledby="weekly-goal-title">
      <div className="weekly-goal-head">
        <h2 id="weekly-goal-title">This week · {METRIC_LABEL[goal.metric]}</h2>
        <span className="weekly-goal-value"><b>{fmt(goal.metric, p.done, units)}</b> of {fmt(goal.metric, goal.target, units)}</span>
        <span className={p.fraction >= 1 ? 'weekly-goal-pct reached' : 'weekly-goal-pct'}>
          {p.fraction >= 1 ? 'Goal reached' : `${Math.floor(p.fraction * 100)} %`}
        </span>
        {action}
      </div>
      <div
        className="weekly-goal-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={Math.min(100, Math.floor(p.fraction * 100))} aria-label="Weekly goal progress"
      >
        {segments.map((s) => (
          <span key={s.key} className={`seg ${s.key}`} style={{ width: `${(s.v / denom) * 100}%` }} title={`${s.label}: ${fmt(goal.metric, s.v, units)}`} />
        ))}
      </div>
      {segments.length > 0 && (
        <ul className="weekly-goal-legend">
          {segments.map((s) => (
            <li key={s.key}><i className={`seg ${s.key}`} />{s.label} <span className="muted">{fmt(goal.metric, s.v, units)}</span></li>
          ))}
        </ul>
      )}
    </section>
  )
}
