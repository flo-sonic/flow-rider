import { useEffect, useState } from 'react'
import { HistoryStore } from '../ride/HistoryStore'
import { weeklyProgress, type GoalMetric, type WeeklyGoal } from '../ride/weeklyGoal'
import { SettingsStore, type Settings } from '../settings/SettingsStore'

import { METRIC_LABEL, toDisplay, unitOf, WeeklyGoalProgress } from './WeeklyGoalProgress'

const fromDisplay = (metric: GoalMetric, v: number, units: Settings['units']) => v / toDisplay(metric, 1, units)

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
  return <WeeklyGoalProgress goal={goal} progress={p} units={units}
    action={<button className="ghost-button" onClick={() => setEditing(true)}>Edit</button>} />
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
