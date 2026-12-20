import type { ReactNode } from 'react'
import type { TimelineRide } from '../ride/history'
import type { RideStress } from '../ride/load'
import { distanceUnit, elevationUnit, fmtDistance, fmtDuration, fmtElevation } from '../settings/format'
import type { Settings } from '../settings/SettingsStore'

export interface HistoryRowRide extends TimelineRide {
  routeName: string
  summary: TimelineRide['summary'] & { avgPower: number | null; normalizedPower: number | null; avgHeartRate?: number }
  practice?: { timeS: number | null }
  training?: { name: string; completed: boolean }
  ftpTest?: { ftpW: number; bestMinuteW?: number }
}

export default function HistoryRideRow({ ride, units, stress, href, showHeartRate = true, actions, children }: {
  ride: HistoryRowRide
  units: Settings['units']
  stress?: RideStress | null
  href?: string
  showHeartRate?: boolean
  actions?: ReactNode
  children?: ReactNode
}) {
  const s = ride.summary
  const date = new Date(ride.startedAt * 1000)
  const day = date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
  const time = date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  const name = ride.routeName || 'Untitled route'

  return (
    <li className="ride-row">
      <span className="ride-title">
        <b>{href ? <a href={href}>{name}</a> : name}</b>
        {ride.practice && <span className="ride-training">Section practice{ride.practice.timeS === null ? ' · ended early' : ` · ${fmtDuration(ride.practice.timeS)}`}</span>}
        {ride.training && <span className="ride-training">{ride.training.name}{ride.training.completed ? '' : ' · ended early'}</span>}
        {ride.ftpTest && (
          <span className="ride-training">Ramp FTP Test · FTP {ride.ftpTest.ftpW} W
            {ride.ftpTest.bestMinuteW !== undefined && <> <small>(best minute {ride.ftpTest.bestMinuteW} W)</small></>}
          </span>
        )}
        <small>{day} · {time}{stress && <> · <span title={`Training stress: intensity ${stress.intensityFactor.toFixed(2)} of FTP`}>{stress.tss} TSS</span></>}</small>
      </span>
      <span data-label="Time">{s.movingTimeS === null ? '—' : fmtDuration(s.movingTimeS)}</span>
      <span data-label="Distance">{s.distanceM === null ? '—' : <>{fmtDistance(s.distanceM, units).toFixed(2)} <small>{distanceUnit(units)}</small></>}</span>
      <span data-label="Climbing">{s.elevationGainM === null ? '—' : <>{Math.round(fmtElevation(s.elevationGainM, units))} <small>{elevationUnit(units)}</small></>}</span>
      <span data-label="Power">{s.avgPower === null ? '—' : <>{s.avgPower} <small>W avg{s.normalizedPower === null ? '' : ` · ${s.normalizedPower} NP`}</small></>}</span>
      {showHeartRate && <span>{s.avgHeartRate ? <>{s.avgHeartRate} <small>bpm</small></> : <small>--</small>}</span>}
      {actions && <span className="ride-actions">{actions}</span>}
      {children}
    </li>
  )
}
