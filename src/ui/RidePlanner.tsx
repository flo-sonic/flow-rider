import { useEffect, useMemo, useState } from 'react'
import { fitFrame, MAP_PAD, MAP_SIZE, mapHairpinBadges, mapLegPath, mapPath, mapSummit } from '../ride/routeMap'
import { findHairpins } from '../world/roadside'
import RouteMapGraphic from './RouteMapGraphic'
import { MAX_POWER_W } from '../ride/pacing'
import { HistoryStore } from '../ride/HistoryStore'
import { progressFingerprint, routeProgress } from '../ride/routeProgress'
import type { RoutePoint } from '../route/RouteBuilder'
import type { PlanStart, RidePlan } from '../route/ridePlanner'
import { distanceUnit, fmtDistance, SettingsStore, type Settings } from '../settings/SettingsStore'

export interface PlannerInputs {
  minutes: string
  power: string
  reserve: number
  start: PlanStart | 'resume'
}

interface ProgressRoute {
  id: string
  points: RoutePoint[]
  distanceM: number
}

export type SavedProgress = NonNullable<ReturnType<typeof routeProgress>>
export function useRouteProgress(routes: ProgressRoute[]): ReadonlyMap<string, SavedProgress> {
  const rides = HistoryStore((s) => s.rides)
  const [progress, setProgress] = useState<ReadonlyMap<string, SavedProgress>>(new Map())
  useEffect(() => {
    void HistoryStore.getState().load().catch(console.warn)
  }, [])
  useEffect(() => {
    let active = true
    const savedIds = new Set(rides.map((r) => r.routeProgress?.routeId))
    void Promise.all(routes.filter((route) => savedIds.has(route.id)).map(async (route) => {
      const fingerprint = await progressFingerprint(route.points)
      return [route.id, routeProgress(rides, route.id, fingerprint, route.distanceM)] as const
    })).then((entries) => {
      if (active) setProgress(new Map(entries.filter((pair): pair is [string, SavedProgress] => !!pair[1])))
    }).catch((error) => { if (active) console.warn('Could not read route progress:', error) })
    return () => { active = false }
  }, [rides, routes])
  return progress
}

export function validPlannerInputs({ minutes, power, reserve }: PlannerInputs) {
  return Number.isInteger(Number(minutes)) && Number(minutes) >= 5 && Number(minutes) <= 360 &&
    Number(minutes) > reserve && validPlanningPower(Number(power))
}

function validPlanningPower(power: number) {
  return Number.isInteger(power) && power > 0 && power <= MAX_POWER_W
}

export function planDestination(plan: RidePlan, routeLengthM: number, units: Settings['units']) {
  if (plan.endM === routeLengthM) return plan.startM === 0 ? 'Full route' : 'Route finish'
  return plan.bend ? `Bend ${plan.bend}` : `${fmtDistance(plan.endM, units).toFixed(1)} ${distanceUnit(units)} finish`
}

export default function RidePlanner({ open, onOpen, inputs, onChange, hasBookmarks }: {
  open: boolean
  onOpen: (open: boolean) => void
  inputs: PlannerInputs
  onChange: (inputs: PlannerInputs) => void
  hasBookmarks: boolean
}) {
  return (
    <details className="ride-planner" open={open} onToggle={(event) => onOpen(event.currentTarget.open)}>
      <summary>Plan a ride by time</summary>
      {open && <>
        <div className="ride-plan-fields">
          <label className="field">
            <span>Time available (min)</span>
            <input className="text-input" type="number" min={5} max={360} value={inputs.minutes}
              onChange={(e) => onChange({ ...inputs, minutes: e.target.value })} />
          </label>
          <label className="field">
            <span>Steady power (W)</span>
            <input className="text-input" type="number" min={1} max={MAX_POWER_W} value={inputs.power}
              onChange={(e) => onChange({ ...inputs, power: e.target.value })}
              onBlur={() => {
                const power = Number(inputs.power)
                if (validPlanningPower(power) && power !== SettingsStore.getState().ridePlanPowerW) {
                  SettingsStore.getState().update({ ridePlanPowerW: power })
                }
              }} />
          </label>
          <label className="field">
            <span>Time in reserve</span>
            <select className="text-input" value={inputs.reserve} onChange={(e) => onChange({ ...inputs, reserve: Number(e.target.value) })}>
              {[0, 5, 10, 15].map((m) => <option key={m} value={m}>{m} min</option>)}
            </select>
          </label>
          <label className="field">
            <span>Plan around</span>
            <select className="text-input" value={inputs.start} onChange={(e) => onChange({ ...inputs, start: e.target.value as PlannerInputs['start'] })}>
              <option value="bottom">Start of the route</option>
              <option value="finish">Finish of the route</option>
              <option value="resume" disabled={!hasBookmarks}>Saved position</option>
            </select>
          </label>
        </div>
        {!validPlannerInputs(inputs) && (
          <p className="error-text">Enter a time from 5 to 360 min, a smaller reserve, and a steady power from 1 to {MAX_POWER_W} W.</p>
        )}
      </>}
    </details>
  )
}

export function SavedRouteMap({ points, name, hairpins, progress, units }: {
  points: RoutePoint[]; name: string; hairpins?: number; progress: SavedProgress; units: Settings['units']
}) {
  const view = useMemo(() => {
    const frame = fitFrame(points, MAP_SIZE, MAP_PAD)
    return {
      map: { path: mapPath(points, frame), summit: mapSummit(points, frame), pxPerM: frame.pxPerM,
        badges: mapHairpinBadges(points, hairpins ? findHairpins(points, hairpins) : [], frame) },
      coveredPath: progress.intervals.map(({ startM, endM }) => mapLegPath(points, frame, startM, endM)).join(' '),
    }
  }, [points, hairpins, progress])
  return <RouteMapGraphic name={name} units={units} {...view} />
}
