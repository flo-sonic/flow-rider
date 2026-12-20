import type { ReactNode } from 'react'
import { historyItems } from '../ride/weeks'
import { totals, type TimelineRide } from '../ride/history'
import type { WeeklyGoal } from '../ride/weeklyGoal'
import type { LoadDay } from '../ride/load'
import type { Settings } from '../settings/SettingsStore'
import { AllTime, ProgressChart, WeekGap, WeekHeader } from './HistoryWeeks'
import FitnessCard from './FitnessCard'

export default function HistoryContent<Ride extends TimelineRide & { id: string }>({
  rides, units, goal, load, nowMs, compact, renderRide, listControls, filterRide,
}: {
  rides: Ride[]
  units: Settings['units']
  goal: WeeklyGoal | null
  load: LoadDay[]
  nowMs: number
  compact?: boolean
  renderRide: (ride: Ride) => ReactNode
  listControls?: ReactNode
  filterRide?: (ride: Ride) => boolean
}) {
  const items = historyItems(rides, nowMs)
  const displayed = filterRide ? items.flatMap((item) => {
    if (item.kind === 'gap') return []
    const matching = item.week.rides.filter(filterRide)
    return matching.length ? [{ ...item, week: { ...item.week, rides: matching } }] : []
  }) : items
  const current = items.find((item) => item.kind === 'week' && item.current)
  const showWeek = (startS: number) =>
    document.getElementById(`week-${startS}`)?.scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      block: 'start',
    })

  return (
    <>
      <ProgressChart rides={rides} units={units} goal={goal} compact={compact}
        current={current?.kind === 'week' ? current : undefined} nowMs={nowMs} onPick={showWeek} />
      <FitnessCard days={load} compact={compact} />
      {listControls}
      {displayed.length === 0 && filterRide && <p className="notice">No rides match your search.</p>}
      {displayed.map((item) => item.kind === 'gap' ? <WeekGap key={`gap-${item.fromS}`} item={item} nowMs={nowMs} /> : (
        <section key={item.week.startS} id={`week-${item.week.startS}`} className="week">
          <WeekHeader item={item} units={units} nowMs={nowMs} />
          {item.week.rides.length ? (
            <ul className="ride-list">{item.week.rides.map(renderRide)}</ul>
          ) : <p className="week-empty muted">No rides yet this week.</p>}
        </section>
      ))}
      <AllTime t={totals(rides)} units={units} />
    </>
  )
}
