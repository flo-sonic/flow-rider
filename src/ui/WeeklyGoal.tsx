import { useEffect, useState } from 'react'
import { HistoryStore } from '../ride/HistoryStore'
import { weeklyProgress, type GoalMetric, type WeeklyGoal } from '../ride/weeklyGoal'
import { SettingsStore, distanceUnit, elevationUnit, fmtDistance, fmtElevation, type Settings } from '../settings/SettingsStore'
import { POWER_ZONE_NAMES } from '../workout/workouts'

const METRIC_LABEL: Record<GoalMetric, string> = { distance: 'Distance', elevation: 'Climbing', time: 'Time' }

/** Goal units (m or s) → display units (km/mi, m/ft, hours). */
function toDisplay(metric: GoalMetric, v: number, units: Settings['units']): number {
  return metric === 'distance' ? fmtDistance(v, units) : metric === 'elevation' ? fmtElevation(v, units) : v / 3600
}
const fromDisplay = (metric: GoalMetric, v: number, units: Settings['units']) => v / toDisplay(metric, 1, units)
const unitOf = (metric: GoalMetric, units: Settings['units']) =>
  metric === 'distance' ? distanceUnit(units) : metric === 'elevation' ? elevationUnit(units) : 'h'

function fmt(metric: GoalMetric, v: number, units: Settings['units']): string {
  if (metric === 'time') {
    const min = Math.round(v / 60)
    return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')} h`
  }
  const d = toDisplay(metric, v, units)
  return `${metric === 'distance' ? d.toFixed(1) : Math.round(d)} ${unitOf(metric, units)}`
}

/** "This week": the weekly goal, and a bar of the progress coloured by the power zone it was ridden in. */
export default function WeeklyGoalCard() {
  const goal = SettingsStore((s) => s.weeklyGoal)
  const units = SettingsStore((s) => s.units)
  const rides = HistoryStore((s) => s.rides)
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    HistoryStore.getState().load().catch(() => {}) // without a history the week is just empty
  }, [])

  if (editing || !goal) {
    return (
      <section className="weekly-goal" aria-labelledby="weekly-goal-title">
        <h2 id="weekly-goal-title">Weekly goal</h2>
        {editing
          ? <GoalForm goal={goal} units={units} onDone={() => setEditing(false)} />
          : (
            <div className="weekly-goal-empty">
              <p className="muted">Set a target for the week in distance, climbing or time.</p>
              <button className="secondary-button" onClick={() => setEditing(true)}>Set a weekly goal</button>
            </div>
          )}
      </section>
    )
  }

  const p = weeklyProgress(rides, goal, Date.now())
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
        <span className="weekly-goal-value">
          <b>{fmt(goal.metric, p.done, units)}</b> of {fmt(goal.metric, goal.target, units)}
          <span className={p.fraction >= 1 ? 'weekly-goal-pct reached' : 'weekly-goal-pct'}>
            {p.fraction >= 1 ? 'Goal reached' : `${Math.floor(p.fraction * 100)} %`}
          </span>
        </span>
        <button className="ghost-button" onClick={() => setEditing(true)}>Edit</button>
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

function GoalForm({ goal, units, onDone }: { goal: WeeklyGoal | null; units: Settings['units']; onDone: () => void }) {
  const [metric, setMetric] = useState<GoalMetric>(goal?.metric ?? 'distance')
  const [value, setValue] = useState(() => {
    if (!goal) return ''
    const d = toDisplay(goal.metric, goal.target, units)
    return String(Math.round(d * 10) / 10)
  })
  const n = Number(value.trim().replace(',', '.')) // 2,5 as well as 2.5
  const valid = value.trim() !== '' && Number.isFinite(n) && n > 0
  const save = (g: WeeklyGoal | null) => {
    SettingsStore.getState().update({ weeklyGoal: g })
    onDone()
  }
  return (
    <form className="weekly-goal-form" onSubmit={(e) => { e.preventDefault(); if (valid) save({ metric, target: fromDisplay(metric, n, units) }) }}>
      <select className="text-input" value={metric} onChange={(e) => setMetric(e.target.value as GoalMetric)} aria-label="Goal type">
        {(Object.keys(METRIC_LABEL) as GoalMetric[]).map((m) => <option key={m} value={m}>{METRIC_LABEL[m]}</option>)}
      </select>
      <input className="text-input" type="text" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} aria-label="Weekly target" autoFocus />
      <span className="muted">{unitOf(metric, units)} per week</span>
      <button className="primary-button" type="submit" disabled={!valid}>Save</button>
      <button className="ghost-button" type="button" onClick={onDone}>Cancel</button>
      {goal && <button className="ghost-button danger" type="button" onClick={() => save(null)}>Remove goal</button>}
    </form>
  )
}
