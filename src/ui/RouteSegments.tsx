import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { bridge } from '../bridge'
import type { RoutePoint } from '../route/RouteBuilder'
import { SegmentStore } from '../strava/SegmentStore'
import { StravaStore } from '../strava/StravaStore'
import { SettingsStore, distanceUnit, fmtDistance, fmtDuration } from '../settings/SettingsStore'

const CATEGORY = ['', 'Cat 4', 'Cat 3', 'Cat 2', 'Cat 1', 'HC']

/** Strava segments on the selected route: look them up, list them, refresh them. */
export default function RouteSegments({ routeId, points }: { routeId: string; points: RoutePoint[] }) {
  const entry = SegmentStore((s) => s.byRoute[routeId])
  const status = StravaStore((s) => s.status)
  const connecting = StravaStore((s) => s.connecting)
  const connectError = StravaStore((s) => s.error)
  const units = SettingsStore((s) => s.units)

  useEffect(() => {
    if (!StravaStore.getState().status) void StravaStore.getState().load()
  }, [])

  if (!bridge || !status) return null
  const find = () => void SegmentStore.getState().find(routeId, points)

  let body: React.ReactNode
  if (!status.connected) {
    body = <p className="muted"><Link to="/settings">Connect Strava</Link> to time yourself on its segments along this route.</p>
  } else if (!status.segments && !entry) {
    body = (
      <>
        <p className="muted">Your Strava connection only allows uploads. Reconnect to also let Switchback read public segments.</p>
        {connectError && <p className="error-text">{connectError}</p>}
        <button className="secondary-button" disabled={connecting} onClick={() => void StravaStore.getState().connect(status.clientId, '')}>
          {connecting ? 'Waiting for Strava in your browser…' : 'Reconnect Strava'}
        </button>
      </>
    )
  } else if (!entry) {
    body = <button className="secondary-button" onClick={find}>Find Strava segments</button>
  } else {
    body = (
      <>
        {entry.status === 'loading' && <p className="muted">Looking up segments on Strava…</p>}
        {entry.status === 'error' && <p className="error-text">{entry.error}</p>}
        {entry.status !== 'loading' && entry.fetchedAt && !entry.segments.length && (
          <p className="muted">No matching Strava segments found. Star a segment that follows this route in Strava, then refresh.</p>
        )}
        {entry.segments.length > 0 && (
          <ul className="segment-list">
            {entry.segments.map((s) => (
              <li key={s.id}>
                <span className="segment-name">{s.name}</span>
                <span className="segment-meta">
                  {fmtDistance(s.distanceM, units).toFixed(1)} {distanceUnit(units)} · {s.avgGrade.toFixed(1)} %
                  {CATEGORY[s.climbCategory] ? ` · ${CATEGORY[s.climbCategory]}` : ''}
                  {s.komS !== null ? ` · KOM ${fmtDuration(s.komS)}` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
        {entry.status !== 'loading' && (
          <p className="segment-foot">
            {entry.fetchedAt ? `From Strava, ${new Date(entry.fetchedAt).toLocaleDateString()}. ` : ''}
            <button className="link-button" onClick={find}>{entry.fetchedAt ? 'Refresh' : 'Try again'}</button>
          </p>
        )}
      </>
    )
  }

  return (
    <div className="route-segments">
      <h3>Strava segments</h3>
      {body}
    </div>
  )
}
