import { ChapterResults } from './ChapterResults'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ImportedRoutes } from '../route/ImportedRoutes'
import { PRESETS } from '../route/presets'
import { bridge, bridgeError } from '../bridge'
import { HistoryStore } from '../ride/HistoryStore'
import type { RideRecord } from '../ride/history'
import { loadSeries, rideStress } from '../ride/load'
import { SettingsStore, type Settings } from '../settings/SettingsStore'
import AppHeader from './AppHeader'
import WeeklyGoalCard from './WeeklyGoal'
import PacingResultCard from './PacingResultCard'
import HistoryContent from './HistoryContent'
import HistoryRideRow from './HistoryRideRow'
import ApplyFtpButton from './ApplyFtpButton'
import TrainingResultTable, { trainingStatus } from './TrainingResultTable'
import { toast } from './toast'

export default function HistoryScreen() {
  const rides = HistoryStore((s) => s.rides)
  const loaded = HistoryStore((s) => s.loaded)
  const units = SettingsStore((s) => s.units)
  const goal = SettingsStore((s) => s.weeklyGoal)
  const ftpW = SettingsStore((s) => s.ftpW)

  useEffect(() => {
    HistoryStore.getState().load().catch((e) => toast(`Could not load your ride history: ${bridgeError(e)}`, 'error'))
  }, [])

  const nowMs = Date.now()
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
          <HistoryContent rides={rides} units={units} goal={goal} load={loadSeries(rides, ftpW, nowMs)} nowMs={nowMs}
            renderRide={(ride) => <RideRow key={ride.id} ride={ride} units={units} stress={rideStress(ride, ftpW)} />} />
        )}
      </main>
    </div>
  )
}

function RideRow({ ride, units, stress }: { ride: RideRecord; units: Settings['units']; stress: ReturnType<typeof rideStress> }) {
  const [confirm, setConfirm] = useState(false)
  const [open, setOpen] = useState(false)
  const imported = ImportedRoutes((state) => state.routes)
  const practice = ride.practice
  const practiceRoute = practice && [...PRESETS, ...imported].find((route) =>
    route.id === practice.routeId && route.distanceM === practice.routeLengthM)
  const remove = () =>
    HistoryStore.getState().remove(ride.id).catch((e) => toast(`Could not delete the ride: ${bridgeError(e)}`, 'error'))

  return (
    <HistoryRideRow ride={ride} units={units} stress={stress} actions={
        confirm ? (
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
        )
      }>
      {open && ride.chapters && <div className="ride-details"><ChapterResults attempt={ride.chapters} rideId={ride.id} /></div>}
      {open && ride.training && (
        <div className="ride-details">
          <p className="muted">{trainingStatus(ride.training)}</p>
          <TrainingResultTable result={ride.training} />
        </div>
      )}
      {ride.pacing && <details className="ride-details"><summary>Pacing</summary><PacingResultCard result={ride.pacing} /></details>}
    </HistoryRideRow>
  )
}
