import { useEffect, useState } from 'react'
import { bridge, bridgeError } from '../bridge'
import { HistoryStore } from '../ride/HistoryStore'
import { totals, type RideRecord } from '../ride/history'
import {
  SettingsStore, distanceUnit, elevationUnit, fmtDistance, fmtDuration, fmtElevation, type Settings,
} from '../settings/SettingsStore'
import AppHeader from './AppHeader'
import ApplyFtpButton from './ApplyFtpButton'
import { Stat } from './SummaryScreen'
import TrainingResultTable, { trainingStatus } from './TrainingResultTable'
import { toast } from './toast'

const fmtDate = (s: number) => {
  const d = new Date(s * 1000)
  return {
    day: d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
    time: d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }),
  }
}

export default function HistoryScreen() {
  const rides = HistoryStore((s) => s.rides)
  const loaded = HistoryStore((s) => s.loaded)
  const units = SettingsStore((s) => s.units)

  useEffect(() => {
    HistoryStore.getState().load().catch((e) => toast(`Could not load your ride history: ${bridgeError(e)}`, 'error'))
  }, [])

  const t = totals(rides)

  return (
    <div className="screen history">
      <AppHeader />
      <main className="history-main">
        <h1>Ride history</h1>
        {!loaded ? (
          <p className="muted">Loading…</p>
        ) : !rides.length ? (
          <p className="notice">No rides yet. Every ride you finish with your trainer or power meter shows up here. Demo rides aren't saved.</p>
        ) : (
          <>
            <div className="stat-grid">
              <Stat label="Rides" value={String(t.count)} />
              <Stat label="Moving time" value={fmtDuration(t.movingTimeS)} />
              <Stat label="Distance" value={fmtDistance(t.distanceM, units).toFixed(1)} unit={distanceUnit(units)} />
              <Stat label="Climbing" value={Math.round(fmtElevation(t.elevationGainM, units)).toLocaleString()} unit={elevationUnit(units)} />
            </div>
            <ul className="ride-list">
              <li className="ride-row ride-head" aria-hidden>
                <span>Ride</span><span>Time</span><span>Distance</span><span>Climb</span><span>Power</span><span>Heart rate</span><span />
              </li>
              {rides.map((r) => <RideRow key={r.id} ride={r} units={units} />)}
            </ul>
          </>
        )}
      </main>
    </div>
  )
}

function RideRow({ ride, units }: { ride: RideRecord; units: Settings['units'] }) {
  const [confirm, setConfirm] = useState(false)
  const [open, setOpen] = useState(false)
  const s = ride.summary
  const { day, time } = fmtDate(ride.startedAt)
  const remove = () =>
    HistoryStore.getState().remove(ride.id).catch((e) => toast(`Could not delete the ride: ${bridgeError(e)}`, 'error'))

  return (
    <li className="ride-row">
      <span className="ride-title">
        <b>{ride.routeName || 'Untitled route'}</b>
        {ride.training && <span className="ride-training">{ride.training.name}{ride.training.completed ? '' : ' · ended early'}</span>}
        {ride.ftpTest && (
          <span className="ride-training">Ramp FTP Test · FTP {ride.ftpTest.ftpW} W <small>(best minute {ride.ftpTest.bestMinuteW} W)</small></span>
        )}
        <small>{day} · {time}</small>
      </span>
      <span>{fmtDuration(s.movingTimeS)}</span>
      <span>{fmtDistance(s.distanceM, units).toFixed(2)} <small>{distanceUnit(units)}</small></span>
      <span>{Math.round(fmtElevation(s.elevationGainM, units))} <small>{elevationUnit(units)}</small></span>
      <span>{s.avgPower} <small>W avg · {s.normalizedPower} NP</small></span>
      <span>{s.avgHeartRate ? <>{s.avgHeartRate} <small>bpm</small></> : <small>--</small>}</span>
      <span className="ride-actions">
        {confirm ? (
          <>
            <button className="ghost-button danger" onClick={() => void remove()}>Delete</button>
            <button className="ghost-button" onClick={() => setConfirm(false)}>Keep</button>
          </>
        ) : (
          <>
            {ride.ftpTest && <ApplyFtpButton ftpW={ride.ftpTest.ftpW} compact />}
            {ride.training && (
              <button className="ghost-button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? 'Hide' : 'Efforts'}</button>
            )}
            {ride.stravaActivityId && bridge && (
              <button className="ghost-button" onClick={() => void bridge!.openStravaActivity(ride.stravaActivityId!)}>Strava ↗</button>
            )}
            <button className="ghost-button" aria-label="Delete ride" onClick={() => setConfirm(true)}>Delete</button>
          </>
        )}
      </span>
      {open && ride.training && (
        <div className="ride-details">
          <p className="muted">{trainingStatus(ride.training)}</p>
          <TrainingResultTable result={ride.training} />
        </div>
      )}
    </li>
  )
}
