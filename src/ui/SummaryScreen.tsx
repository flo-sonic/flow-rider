import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { bridge, bridgeError } from '../bridge'
import { HistoryStore } from '../ride/HistoryStore'
import { saveFitFile } from '../ride/export'
import { metricsBuffer } from '../ride/MetricsBuffer'
import { buildGhostTrace } from '../ride/ghost'
import { rideId, toRecord } from '../ride/history'
import { SegmentTimer, type SegmentResult } from '../ride/segmentTimer'
import { summarize } from '../ride/summary'
import { RouteStore } from '../route/RouteStore'
import { DeviceStore } from '../sensors/DeviceStore'
import {
  SettingsStore, distanceUnit, elevationUnit, fmtDistance, fmtDuration, fmtElevation, fmtSpeed, speedUnit,
} from '../settings/SettingsStore'
import { StravaStore } from '../strava/StravaStore'
import { WorkoutStore } from '../workout/WorkoutStore'
import { trainingResult } from '../workout/result'
import { rampTestFtp } from '../workout/workouts'
import { HR_ZONES, timeInHrZones } from '../ride/zones'
import TrainingResultTable, { trainingStatus } from './TrainingResultTable'
import AppHeader from './AppHeader'
import ApplyFtpButton from './ApplyFtpButton'
import StravaUploadDialog from './StravaUploadDialog'
import { toast } from './toast'

const CURVE_LABEL: Record<number, string> = { 1: '1s', 5: '5s', 10: '10s', 30: '30s', 60: '1m', 300: '5m', 1200: '20m' }

export default function SummaryScreen() {
  const s = useMemo(() => summarize(metricsBuffer.samples), [])
  const training = useMemo(() => {
    const { workout, adjustments } = WorkoutStore.getState()
    return workout && !workout.test && metricsBuffer.length
      ? trainingResult(workout, metricsBuffer.samples, SettingsStore.getState().ftpW, adjustments)
      : null
  }, [])
  // undefined: not a ramp test; null: a ramp test too short to estimate FTP.
  const rampTest = useMemo(
    () => (WorkoutStore.getState().workout?.test === 'ramp' ? rampTestFtp(metricsBuffer.samples.map((x) => x.power)) : undefined),
    [],
  )
  const segmentResults = useMemo(() => SegmentTimer.getState().results, [])
  const routeName = RouteStore((st) => st.name)
  const settings = SettingsStore()
  const u = settings.units
  const navigate = useNavigate()
  const [askStrava, setAskStrava] = useState(false)
  const [activityId, setActivityId] = useState<string | null>(null)
  const isDemo = DeviceStore((st) => st.sourceMode) === 'mock'

  const hasData = metricsBuffer.length > 0

  // Add the ride to the history (real rides only, not demo mode). Saving the same ride again
  // when this screen remounts replaces its record instead of adding a second one.
  useEffect(() => {
    if (DeviceStore.getState().sourceMode !== 'ble') return
    const route = RouteStore.getState()
    const lapM = route.points.length ? route.points[route.points.length - 1].distanceFromStartM : 0
    const ghost = buildGhostTrace(metricsBuffer.samples, lapM)
    const record = toRecord(metricsBuffer.samples, route.name, training ?? undefined, rampTest ?? undefined, ghost)
    if (record) {
      HistoryStore.getState().save(record).catch((e) => toast(`Could not save the ride to your history: ${bridgeError(e)}`, 'error'))
    }
  }, [])

  const onUploaded = (id: string) => {
    setActivityId(id)
    const ride = rideId(metricsBuffer.samples)
    if (ride) HistoryStore.getState().linkStrava(ride, id).catch(() => {}) // no-op for demo rides (not in history)
  }
  const maxCurve = Math.max(1, ...s.powerCurve.map((p) => p.watts ?? 0))

  return (
    <div className="screen summary">
      <AppHeader />
      <main className="summary-main">
        <h1>Ride complete</h1>
        <p className="muted">
          {training ? `${training.name} on ${routeName}` : routeName}
          {isDemo && hasData ? ' · Demo ride, not saved to your history' : ''}
        </p>

        <div className="stat-grid">
          <Stat label="Moving time" value={fmtDuration(s.movingTimeS)} />
          <Stat label="Distance" value={fmtDistance(s.distanceM, u).toFixed(2)} unit={distanceUnit(u)} />
          <Stat label="Elevation gain" value={Math.round(fmtElevation(s.elevationGainM, u)).toString()} unit={elevationUnit(u)} />
          <Stat label="Avg speed" value={fmtSpeed(s.avgSpeedKmh / 3.6, u).toFixed(1)} unit={speedUnit(u)} />
          <Stat label="Avg power" value={String(s.avgPower)} unit="W" sub={`max ${s.maxPower} W`} />
          <Stat label="Normalized power" value={String(s.normalizedPower)} unit="W" />
          <Stat label="Heart rate" value={s.avgHeartRate ? String(s.avgHeartRate) : '--'} unit="bpm" sub={s.maxHeartRate ? `max ${s.maxHeartRate}` : 'no sensor'} />
          <Stat label="Cadence" value={s.avgCadence ? String(s.avgCadence) : '--'} unit="rpm" sub={s.maxCadence ? `max ${s.maxCadence}` : undefined} />
        </div>

        {rampTest && <FtpResult bestMinuteW={rampTest.bestMinuteW} ftpW={rampTest.ftpW} isDemo={isDemo} />}
        {rampTest === null && hasData && (
          <section className="summary-card">
            <div>
              <h3>No FTP from this test</h3>
              <p className="muted">The test needs at least a minute of riding to estimate your FTP. Ride the ramp until you can't hold the target.</p>
            </div>
          </section>
        )}

        {training && (
          <section className="training-result">
            <h2>{training.name}</h2>
            <p className={`muted ${training.completed ? 'training-done' : ''}`}>{trainingStatus(training)}</p>
            <TrainingResultTable result={training} />
          </section>
        )}

        {segmentResults.length > 0 && <SegmentResults results={segmentResults} />}

        {settings.maxHrBpm > 0 && s.avgHeartRate > 0 && <HrZones samples={metricsBuffer.samples} maxHr={settings.maxHrBpm} />}

        <h2>Power curve</h2>
        <svg className="power-curve" viewBox="0 0 700 200" role="img" aria-label="Best average power by duration">
          {s.powerCurve.map((p, i) => {
            const x = 20 + i * 97
            const h = p.watts ? (p.watts / maxCurve) * 140 : 0
            return (
              <g key={p.durationS}>
                <rect x={x} y={170 - h} width={70} height={Math.max(h, 1)} rx={4} className={p.watts ? 'bar' : 'bar empty'} />
                <text x={x + 35} y={164 - h} textAnchor="middle" className="bar-value">{p.watts ? `${p.watts} W` : '-'}</text>
                <text x={x + 35} y={190} textAnchor="middle" className="bar-label">{CURVE_LABEL[p.durationS]}</text>
              </g>
            )
          })}
        </svg>

        {hasData && (
          <StravaCard
            activityId={activityId}
            onUpload={() => setAskStrava(true)}
            onSaveFit={() => void saveFitFile(routeName, settings.riderMassKg)}
          />
        )}

        <div className="summary-actions">
          <button className="primary-button big" onClick={() => navigate('/')}>Done</button>
          {hasData && !isDemo && <Link className="secondary-button big" to="/history">View in history</Link>}
        </div>
        {!hasData && <p className="muted">The ride ended before you started pedalling, so there is nothing to show.</p>}
      </main>
      {askStrava && hasData && (
        <StravaUploadDialog
          routeName={routeName}
          onClose={() => setAskStrava(false)}
          onUploaded={onUploaded}
        />
      )}
    </div>
  )
}

/** Strava segments ridden, against the KOM / QOM and the athlete's Strava PR. */
function SegmentResults({ results }: { results: SegmentResult[] }) {
  const vs = (timeS: number, refS: number | null) =>
    refS === null ? '--' : <>{fmtDuration(refS)} <small className={timeS > refS ? 'fit-low' : 'fit-ok'}>{timeS > refS ? '+' : '−'}{fmtDuration(Math.abs(timeS - refS))}</small></>
  return (
    <section className="training-result">
      <h2>Strava segments</h2>
      <p className="muted">Timed in Spinroad on moving time. Strava doesn't match segments on indoor rides, so these times stay in Spinroad.</p>
      <table className="training-table">
        <thead>
          <tr><th>Segment</th><th>Your time</th><th>KOM</th><th>QOM</th><th>Strava PR</th></tr>
        </thead>
        <tbody>
          {results.map((r, i) => (
            <tr key={i}>
              <td>{r.segment.name}</td>
              <td>{fmtDuration(r.timeS)}</td>
              <td>{vs(r.timeS, r.segment.komS)}</td>
              <td>{vs(r.timeS, r.segment.qomS)}</td>
              <td>{vs(r.timeS, r.segment.prS)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

/** Strava upload, offered on the page instead of interrupting the summary. Never automatic. */
function StravaCard({ activityId, onUpload, onSaveFit }: { activityId: string | null; onUpload: () => void; onSaveFit: () => void }) {
  const status = StravaStore((st) => st.status)
  useEffect(() => {
    void StravaStore.getState().load()
  }, [])
  return (
    <section className="summary-card">
      <div>
        <h3>Strava</h3>
        <p className="muted">
          {activityId ? 'This ride is on Strava.'
            : !bridge ? 'Strava upload needs the desktop app. You can save the FIT file and upload it yourself.'
            : status?.connected ? `Upload to ${status.athlete ?? 'your account'} as a virtual ride.`
            : 'Connect Strava in Settings to upload rides, or save the FIT file.'}
        </p>
      </div>
      <div className="summary-card-actions">
        {activityId ? (
          <button className="primary-button" onClick={() => void bridge?.openStravaActivity(activityId)}>View on Strava ↗</button>
        ) : (
          <>
            <button className="ghost-button" onClick={onSaveFit}>Save FIT file</button>
            {bridge && status?.connected ? (
              <button className="primary-button" onClick={onUpload}>Upload to Strava</button>
            ) : bridge ? (
              <Link className="secondary-button" to="/settings">Connect Strava</Link>
            ) : null}
          </>
        )}
      </div>
    </section>
  )
}

/** Ramp test result, with the choice to use it as the new FTP. */
function FtpResult({ bestMinuteW, ftpW, isDemo }: { bestMinuteW: number; ftpW: number; isDemo: boolean }) {
  const current = SettingsStore((st) => st.ftpW)
  return (
    <section className="summary-card ftp-result">
      <div>
        <h3>Your FTP: {ftpW} W</h3>
        <p className="muted">
          75 % of your best minute ({bestMinuteW} W). Your current FTP is {current} W.
          {isDemo ? ' This was a demo ride with simulated power.' : ' Saved with this ride in your history, so you can apply it later too.'}
        </p>
      </div>
      <div className="summary-card-actions">
        <ApplyFtpButton ftpW={ftpW} />
      </div>
    </section>
  )
}

/** Share of the ride's heart-rate seconds in each zone. */
function HrZones({ samples, maxHr }: { samples: { heartRate: number }[]; maxHr: number }) {
  const secs = timeInHrZones(samples, maxHr)
  const total = secs.reduce((a, b) => a + b, 0) || 1
  return (
    <section className="hr-zones">
      <h2>Heart-rate zones</h2>
      <p className="muted">Share of max heart rate ({maxHr} bpm).</p>
      {HR_ZONES.map((z, i) => (
        <div key={z.zone} className="hr-zone-row">
          <span className="hr-zone-name">Z{z.zone} {z.name}</span>
          <span className="hr-zone-bar"><span className={`hz${z.zone}`} style={{ width: `${(secs[i] / total) * 100}%` }} /></span>
          <span className="hr-zone-time">{fmtDuration(secs[i])}</span>
        </div>
      ))}
    </section>
  )
}

export function Stat({ label, value, unit, sub }: { label: string; value: string; unit?: string; sub?: string }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}{unit && <small> {unit}</small>}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  )
}
