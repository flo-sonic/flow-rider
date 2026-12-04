import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { bridge } from '../bridge'
import { metricsBuffer } from '../ride/MetricsBuffer'
import { summarize } from '../ride/summary'
import { RouteStore } from '../route/RouteStore'
import {
  SettingsStore, distanceUnit, elevationUnit, fmtDistance, fmtDuration, fmtElevation, fmtSpeed, speedUnit,
} from '../settings/SettingsStore'
import StravaUploadDialog from './StravaUploadDialog'

const CURVE_LABEL: Record<number, string> = { 1: '1s', 5: '5s', 10: '10s', 30: '30s', 60: '1m', 300: '5m', 1200: '20m' }

export default function SummaryScreen() {
  const s = useMemo(() => summarize(metricsBuffer.samples), [])
  const routeName = RouteStore((st) => st.name)
  const settings = SettingsStore()
  const u = settings.units
  // Ask about Strava as soon as a ride with data ends.
  const [askStrava, setAskStrava] = useState(metricsBuffer.length > 0)
  const [activityId, setActivityId] = useState<string | null>(null)

  const hasData = metricsBuffer.length > 0
  const maxCurve = Math.max(1, ...s.powerCurve.map((p) => p.watts ?? 0))

  return (
    <div className="screen summary">
      <header className="screen-header">
        <div className="brand">Spin<span>road</span></div>
      </header>
      <main className="summary-main">
        <h1>Ride complete</h1>
        <p className="muted">{routeName}</p>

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

        <div className="summary-actions">
          {activityId ? (
            <button className="primary-button big" onClick={() => void bridge?.openStravaActivity(activityId)}>View on Strava ↗</button>
          ) : (
            <button className="primary-button big" disabled={!hasData} onClick={() => setAskStrava(true)}>Upload to Strava</button>
          )}
          <Link className="secondary-button big" to="/route">Ride again</Link>
        </div>
        {!hasData && <p className="muted">The ride was too short to record any data.</p>}
      </main>
      {askStrava && hasData && (
        <StravaUploadDialog
          routeName={routeName}
          onClose={() => setAskStrava(false)}
          onUploaded={(id) => setActivityId(id)}
        />
      )}
    </div>
  )
}

function Stat({ label, value, unit, sub }: { label: string; value: string; unit?: string; sub?: string }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}{unit && <small> {unit}</small>}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  )
}
