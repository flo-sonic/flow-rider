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

const TIME_PRESETS = [30, 45, 60, 90]
const RESERVES = [0, 5, 10, 15]

function minutesError({ minutes, reserve }: PlannerInputs) {
  const value = Number(minutes)
  if (!Number.isInteger(value) || value < 5 || value > 360) return 'Enter a time from 5 to 360 min.'
  return value <= reserve ? `Enter more time than the ${reserve} min in reserve.` : null
}

export function validPlannerInputs(inputs: PlannerInputs) {
  return !minutesError(inputs) && validPlanningPower(Number(inputs.power))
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
  const ftpW = SettingsStore((s) => s.ftpW)
  const timeError = minutesError(inputs)
  const powerError = validPlanningPower(Number(inputs.power)) ? null : `Enter a power from 1 to ${MAX_POWER_W} W.`
  const error = open ? timeError ?? powerError : null
  const starts: [PlannerInputs['start'], string][] = [['bottom', 'From the start'], ['finish', 'To the finish']]
  if (hasBookmarks) starts.push(['resume', 'Saved position'])
  return (
    <details className="ride-planner" open={open} onToggle={(event) => onOpen(event.currentTarget.open)}>
      <summary>
        <span className="ride-planner-title">Plan a ride by time</span>
        <span id="ride-planner-status" className={`ride-planner-status ${error ? 'invalid' : ''}`}>
          {!open ? 'See how far you’d get on each route in the time you have.'
            : error ?? `${Number(inputs.minutes) - inputs.reserve} min of riding at ${Number(inputs.power)} W${inputs.reserve ? `, with ${inputs.reserve} min in reserve` : ''}.`}
        </span>
      </summary>
      {open && (
        <div className="ride-plan-fields">
          <div className="field">
            <span>Time available</span>
            <div className="ride-plan-row">
              <label className="unit-input">
                <input className="text-input" type="number" min={5} max={360} value={inputs.minutes}
                  aria-label="Time available (min)" aria-invalid={!!timeError} aria-describedby="ride-planner-status"
                  onChange={(e) => onChange({ ...inputs, minutes: e.target.value })} />
                <span aria-hidden="true">min</span>
              </label>
              <Choice label="Common ride times" options={TIME_PRESETS.map((m) => [m, String(m)])} value={Number(inputs.minutes)}
                onPick={(m) => onChange({ ...inputs, minutes: String(m) })} />
            </div>
          </div>
          <div className="field">
            <span>Steady power</span>
            <div className="ride-plan-row">
              <label className="unit-input">
                <input className="text-input" type="number" min={1} max={MAX_POWER_W} value={inputs.power}
                  aria-label="Steady power (W)" aria-invalid={!!powerError} aria-describedby="ride-planner-status"
                  onChange={(e) => onChange({ ...inputs, power: e.target.value })}
                  onBlur={() => {
                    const power = Number(inputs.power)
                    if (validPlanningPower(power) && power !== SettingsStore.getState().ridePlanPowerW) {
                      SettingsStore.getState().update({ ridePlanPowerW: power })
                    }
                  }} />
                <span aria-hidden="true">W</span>
              </label>
              {!powerError && <small className="muted">{Math.round((Number(inputs.power) / ftpW) * 100)}% of your {ftpW} W FTP</small>}
            </div>
          </div>
          <div className="field">
            <span>Part of the route</span>
            <Choice label="Part of the route" options={starts} value={inputs.start} onPick={(start) => onChange({ ...inputs, start })} />
          </div>
          <div className="field">
            <span>Time in reserve</span>
            <Choice label="Time in reserve" options={RESERVES.map((m) => [m, m ? `${m} min` : 'None'])} value={inputs.reserve}
              onPick={(reserve) => onChange({ ...inputs, reserve })} />
          </div>
        </div>
      )}
    </details>
  )
}

function Choice<T extends string | number>({ label, options, value, onPick }: {
  label: string; options: [T, string][]; value: T; onPick: (value: T) => void
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(([option, text]) => (
        <button key={option} className={option === value ? 'active' : ''} aria-pressed={option === value} onClick={() => onPick(option)}>{text}</button>
      ))}
    </div>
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
