// History by week: the 12-week progress chart, week headers with week-over-week change, gaps.
import { useState } from 'react'
import type { TimelineRide } from '../ride/history'
import type { GoalMetric, WeeklyGoal } from '../ride/weeklyGoal'
import { addWeeks, change, lastWeeks, metricValue, weeklyAverage, type HistoryItem, type Totals } from '../ride/weeks'
import type { Settings } from '../settings/SettingsStore'
import { METRIC_LABEL, fmt } from './WeeklyGoalProgress'

type WeekItem = Extract<HistoryItem, { kind: 'week' }>
type Units = Settings['units']

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** "30 Nov – 6 Dec" for the days from `fromS` up to `toS` (exclusive), with the year when it isn't this year. */
export function fmtRange(fromS: number, toS: number, nowMs: number): string {
  const a = new Date(fromS * 1000)
  const b = new Date(toS * 1000 - 1)
  const year = new Date(nowMs).getFullYear()
  const withYear = a.getFullYear() !== year || b.getFullYear() !== year
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', ...(withYear && { year: 'numeric' }) }).formatRange(a, b)
}

const dayDate = (startS: number, i: number) => {
  const d = new Date(startS * 1000)
  d.setDate(d.getDate() + i)
  return d
}

const METRICS: GoalMetric[] = ['time', 'distance', 'elevation']
const WEEKS = 12
const TOP = 24 // room for the value above the tallest bar
const BASE = 160

/** Bars for the last 12 weeks in time, distance or climbing; a click jumps to that week. */
export function ProgressChart({ rides, current, nowMs, onPick, units, goal, compact }: {
  rides: TimelineRide[]
  current: WeekItem | undefined
  nowMs: number
  onPick: (weekStartS: number) => void
  units: Units
  goal: WeeklyGoal | null
  compact?: boolean
}) {
  const width = compact ? 460 : 1000
  const slot = width / WEEKS
  const bar = slot * 0.624
  const [metric, setMetric] = useState<GoalMetric>(goal?.metric ?? 'time')

  const weeks = lastWeeks(rides, nowMs, WEEKS)
  const values = weeks.map((w) => metricValue(w.totals, metric))
  const goalValue = goal?.metric === metric ? goal.target : null
  const top = Math.max(...values, goalValue ?? 0) || 1
  const y = (v: number) => BASE - (v / top) * (BASE - TOP)
  const firstRideS = rides.reduce((a, r) => Math.min(a, r.startedAt), Infinity)
  const avg = weeklyAverage(weeks, nowMs, firstRideS, metric)
  const cur = current ? metricValue(current.week.totals, metric) : 0
  const prev = current?.prev ? metricValue(current.prev, metric) : null

  return (
    <section className="progress-card" aria-labelledby="progress-title">
      <div className="progress-head">
        <h2 id="progress-title">Last 12 weeks</h2>
        <div className="segmented" role="group" aria-label="Chart shows">
          {METRICS.map((m) => (
            <button key={m} className={m === metric ? 'active' : ''} aria-pressed={m === metric} onClick={() => setMetric(m)}>{METRIC_LABEL[m]}</button>
          ))}
        </div>
      </div>
      <svg className="progress-chart" viewBox={`0 0 ${width} 190`} role="img" aria-label={`${METRIC_LABEL[metric]} per week, last 12 weeks`}>
        <line className="axis" x1={0} x2={width} y1={BASE} y2={BASE} />
        {weeks.map((w, i) => {
          const v = values[i]
          const x = i * slot + (slot - bar) / 2
          const isCurrent = i === WEEKS - 1
          const labelAt = compact && isCurrent ? width - 2 : x + bar / 2
          const label = isCurrent ? 'This week' : new Date(w.startS * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
          const value = fmt(metric, v, units)
          const pick = w.rides.length ? () => onPick(w.startS) : undefined
          return (
            <g
              key={w.startS} className={`week-bar${isCurrent ? ' current' : ''}${pick ? ' pickable' : ''}`}
              onClick={pick} onKeyDown={pick && ((e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick() } })}
              tabIndex={pick ? 0 : undefined} role={pick ? 'button' : undefined}
            >
              <title>{`${fmtRange(w.startS, addWeeks(w.startS, 1), nowMs)}: ${value}, ${plural(w.totals.count, 'ride')}`}</title>
              <rect className="hit" x={i * slot} y={0} width={slot} height={190} />
              <rect className="bar" x={x} y={y(v)} width={bar} height={Math.max(BASE - y(v), v ? 2 : 0)} rx={4} />
              {v > 0 && <text className="bar-value" x={x + bar / 2} y={y(v) - 7} textAnchor="middle">{compact ? value.split(' ')[0] : value}</text>}
              {(!compact || isCurrent || i % 3 === 0) && <text className="bar-label" x={labelAt} y={180} textAnchor={compact && isCurrent ? 'end' : 'middle'}>{label}</text>}
            </g>
          )
        })}
        {goalValue !== null && (
          <g className="goal-line">
            <line x1={0} x2={width} y1={y(goalValue)} y2={y(goalValue)} />
            <text x={width - 4} y={y(goalValue) - 5} textAnchor="end">Goal</text>
          </g>
        )}
      </svg>
      <p className="progress-caption">
        <span>This week <b>{fmt(metric, cur, units)}</b></span>
        {prev !== null && change(cur, prev) !== null && <span><Delta cur={cur} prev={prev} metric={metric} units={units} absolute /> vs. this point last week</span>}
        {avg && <span>Weekly average <b>{fmt(metric, avg.value, units)}</b> over the last {plural(avg.weeks, 'week')}</span>}
      </p>
    </section>
  )
}

/** ▲ 24 % / ▼ 8 % (or the difference itself with `absolute`), with the earlier value on hover. */
function Delta({ cur, prev, metric, units, absolute = false, prevLabel }: {
  cur: number; prev: number; metric: GoalMetric; units: Units; absolute?: boolean; prevLabel?: string
}) {
  const c = change(cur, prev)
  if (c === null) return null
  const title = prevLabel && `${prevLabel}: ${fmt(metric, prev, units)}`
  if (c === 'new') return <span className="delta up" title={title}>{absolute ? `▲ ${fmt(metric, cur, units)}` : 'new'}</span>
  const pct = Math.round(c * 100)
  if (pct === 0) return <span className="delta" title={title}>{absolute ? '±0' : '±0 %'}</span>
  const text = absolute ? fmt(metric, Math.abs(cur - prev), units) : `${Math.abs(pct)} %`
  return <span className={pct > 0 ? 'delta up' : 'delta down'} title={title}>{pct > 0 ? '▲' : '▼'} {text}</span>
}

/** The week's dates and totals (above the ride columns) with the change from the week before, and a dot per day sized by riding time. */
export function WeekHeader({ item, units, nowMs }: { item: WeekItem; units: Units; nowMs: number }) {
  const { week, prev, current } = item
  const t = week.totals
  const prevLabel = current ? 'Last week by this time' : 'Week before'
  const stat = (metric: GoalMetric, label: string) => (
    <div className="week-stat">
      <span className="week-stat-label">{label}</span>
      <b>{fmt(metric, metricValue(t, metric), units)}</b>
      {prev && <Delta cur={metricValue(t, metric)} prev={metricValue(prev, metric)} metric={metric} units={units} prevLabel={prevLabel} />}
    </div>
  )
  return (
    <header className="week-head">
      <div className="week-title">
        <b>{fmtRange(week.startS, addWeeks(week.startS, 1), nowMs)}</b>
        <small>{current && <span className="week-badge">This week · </span>}{plural(t.count, 'ride')}</small>
      </div>
      {stat('time', 'Time')}
      {stat('distance', 'Distance')}
      {stat('elevation', 'Climbing')}
      <ol className="week-days" aria-label="Riding time per day">
        {week.dayTimeS.map((s, i) => {
          const d = dayDate(week.startS, i)
          const size = s ? 8 + 14 * Math.sqrt(Math.min(1, s / 7200)) : 4 // full size at 2 h
          return (
            <li key={i} title={`${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}: ${s ? fmt('time', s, units) : 'no ride'}`}>
              <span className={s ? 'day-dot ridden' : 'day-dot'} style={{ width: size, height: size }} />
              <small>{d.toLocaleDateString(undefined, { weekday: 'narrow' })}</small>
            </li>
          )
        })}
      </ol>
    </header>
  )
}

export function WeekGap({ item, nowMs }: { item: Extract<HistoryItem, { kind: 'gap' }>; nowMs: number }) {
  return (
    <p className="week-gap">
      No rides · {fmtRange(item.fromS, item.toS, nowMs)} <small>({plural(item.weeks, 'week')})</small>
    </p>
  )
}

/** All-time totals, one line. */
export function AllTime({ t, units }: { t: Totals; units: Units }) {
  return (
    <p className="history-alltime">
      All time · {plural(t.count, 'ride')} · {fmt('time', t.movingTimeS, units)} · {fmt('distance', t.distanceM, units)} · {fmt('elevation', t.elevationGainM, units)} climbed
    </p>
  )
}
