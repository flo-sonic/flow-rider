import { ChapterResults } from './ChapterResults'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ImportedRoutes } from '../route/ImportedRoutes'
import { PRESETS } from '../route/presets'
import { bridge, bridgeError } from '../bridge'
import { HistoryStore } from '../ride/HistoryStore'
import { totals, type RideRecord } from '../ride/history'
import { rideStress } from '../ride/load'
import { historyItems } from '../ride/weeks'
import {
  SettingsStore, distanceUnit, elevationUnit, fmtDistance, fmtDuration, fmtElevation, type Settings,
} from '../settings/SettingsStore'
import AppHeader from './AppHeader'
import WeeklyGoalCard from './WeeklyGoal'
import PacingResultCard from './PacingResultCard'
import FitnessCard from './FitnessCard'
import ApplyFtpButton from './ApplyFtpButton'
import { AllTime, ProgressChart, WeekGap, WeekHeader } from './HistoryWeeks'
import TrainingResultTable, { trainingStatus } from './TrainingResultTable'
import { toast } from './toast'

const fmtDate = (s: number) => {
  const d = new Date(s * 1000)
  return {
    day: d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }), // the week header has the year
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

  const nowMs = Date.now()
  const items = historyItems(rides, nowMs)
  const current = items.find((i) => i.kind === 'week' && i.current)
  const showWeek = (startS: number) =>
    document.getElementById(`week-${startS}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })

  return (
    <div className="screen history">
      <AppHeader />
      <main className="history-main">
        <h1>Ride history</h1>
        <WeeklyGoalCard />
        {!loaded ? (
          <p className="muted">Loading…</p>
        ) : !rides.length ? (
          <p className="notice">No rides yet. Every ride you finish with your trainer or power meter shows up here. Demo rides aren't saved.</p>
        ) : (
          <>
            <ProgressChart rides={rides} current={current?.kind === 'week' ? current : undefined} nowMs={nowMs} onPick={showWeek} />
            <FitnessCard rides={rides} nowMs={nowMs} />
            {items.map((item) => item.kind === 'gap' ? <WeekGap key={`gap-${item.fromS}`} item={item} nowMs={nowMs} /> : (
              <section key={item.week.startS} id={`week-${item.week.startS}`} className="week">
                <WeekHeader item={item} units={units} nowMs={nowMs} />
                {item.week.rides.length ? (
                  <ul className="ride-list">
                    {item.week.rides.map((r) => <RideRow key={r.id} ride={r} units={units} />)}
                  </ul>
                ) : <p className="week-empty muted">No rides yet this week.</p>}
              </section>
            ))}
            <AllTime t={totals(rides)} units={units} />
          </>
        )}
      </main>
    </div>
  )
}

function RideRow({ ride, units }: { ride: RideRecord; units: Settings['units'] }) {
  const [confirm, setConfirm] = useState(false)
  const [open, setOpen] = useState(false)
  const imported = ImportedRoutes((state) => state.routes)
  const practice = ride.practice
  const practiceRoute = practice && [...PRESETS, ...imported].find((route) =>
    route.id === practice.routeId && route.distanceM === practice.routeLengthM)
  const s = ride.summary
  const { day, time } = fmtDate(ride.startedAt)
  const stress = rideStress(ride, SettingsStore.getState().ftpW)
  const remove = () =>
    HistoryStore.getState().remove(ride.id).catch((e) => toast(`Could not delete the ride: ${bridgeError(e)}`, 'error'))

  return (
    <li className="ride-row">
      <span className="ride-title">
        <b>{ride.routeName || 'Untitled route'}</b>
        {practice && <span className="ride-training">Section practice{practice.timeS === null ? ' · ended early' : ` · ${fmtDuration(practice.timeS)}`}</span>}
        {ride.training && <span className="ride-training">{ride.training.name}{ride.training.completed ? '' : ' · ended early'}</span>}
        {ride.ftpTest && (
          <span className="ride-training">Ramp FTP Test · FTP {ride.ftpTest.ftpW} W <small>(best minute {ride.ftpTest.bestMinuteW} W)</small></span>
        )}
        <small>{day} · {time}{stress && <> · <span title={`Training stress: intensity ${stress.intensityFactor.toFixed(2)} of FTP`}>{stress.tss} TSS</span></>}</small>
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
            {(ride.training || ride.chapters) && (
              <button className="ghost-button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? 'Hide' : ride.chapters ? 'Chapters' : 'Efforts'}</button>
            )}
            {practice && practiceRoute && (
              <Link className="ghost-button" to="/" state={{ section: { routeId: practiceRoute.id, bounds: practice.section } }}>Repeat section</Link>
            )}
            {ride.stravaActivityId && bridge && (
              <button className="ghost-button" onClick={() => void bridge!.openStravaActivity(ride.stravaActivityId!)}>Strava ↗</button>
            )}
            <button className="ghost-button" aria-label="Delete ride" onClick={() => setConfirm(true)}>Delete</button>
          </>
        )}
      </span>
      {open && ride.chapters && <div className="ride-details"><ChapterResults attempt={ride.chapters} rideId={ride.id} /></div>}
      {open && ride.training && (
        <div className="ride-details">
          <p className="muted">{trainingStatus(ride.training)}</p>
          <TrainingResultTable result={ride.training} />
        </div>
      )}
      {ride.pacing && <details className="ride-details"><summary>Pacing</summary><PacingResultCard result={ride.pacing} /></details>}
    </li>
  )
}
