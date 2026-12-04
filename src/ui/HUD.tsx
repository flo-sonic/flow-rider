import { useEffect, useState } from 'react'
import { RideStore } from '../ride/RideStore'
import { RouteStore } from '../route/RouteStore'
import { MockSensorSource } from '../sensors/MockSensorSource'
import { getActiveSource } from '../sensors/activeSource'
import {
  SettingsStore, distanceUnit, elevationUnit, fmtDistance, fmtDuration, fmtElevation, fmtSpeed, speedUnit,
} from '../settings/SettingsStore'
import ElevationProfile from './ElevationProfile'

// Every value is its own Zustand subscription with a rounded selector, so a component
// only re-renders when its displayed number changes.

function ElapsedTime() {
  const s = RideStore((st) => Math.floor(st.elapsedS))
  return <div className="hud-top-item"><span className="hud-label">Time</span><span className="hud-value">{fmtDuration(s)}</span></div>
}

function RouteProgress() {
  const name = RouteStore((s) => s.name)
  const units = SettingsStore((s) => s.units)
  const remaining = RouteStore((s) =>
    s.points.length ? Math.round(fmtDistance(s.points[s.points.length - 1].distanceFromStartM - s.currentDistanceM, units) * 100) / 100 : 0,
  )
  return (
    <div className="hud-top-item center">
      <span className="hud-label">{name}</span>
      <span className="hud-value">{remaining.toFixed(2)} <small>{distanceUnit(units)} to go</small></span>
    </div>
  )
}

function ElevationGain() {
  const units = SettingsStore((s) => s.units)
  const gain = RideStore((s) => Math.round(fmtElevation(s.elevationGainM, units)))
  return <div className="hud-top-item right"><span className="hud-label">Climbed</span><span className="hud-value">{gain} <small>{elevationUnit(units)}</small></span></div>
}

function PowerPanel() {
  const power = RideStore((s) => Math.round(s.power))
  const power3s = RideStore((s) => Math.round(s.power3s))
  const cadence = RideStore((s) => Math.round(s.cadence))
  const hr = RideStore((s) => Math.round(s.heartRate))
  const src = getActiveSource()
  const interactive = src instanceof MockSensorSource && src.behaviour === 'interactive'
  return (
    <div className="hud-panel left">
      <div className="hud-big">{power}<small>W</small></div>
      <div className="hud-row"><span className="hud-label">3s avg</span><b>{power3s} W</b></div>
      <div className="hud-row"><span className="hud-label">Cadence</span><b className={cadence ? '' : 'na'}>{cadence} rpm</b></div>
      <div className="hud-row"><span className="hud-label">Heart rate</span><b className={hr ? 'hr' : 'na'}>{hr ? `${hr} bpm` : '-- bpm'}</b></div>
      {interactive && <div className="hud-hint">↑ / ↓ power · Shift ×5</div>}
    </div>
  )
}

function SpeedPanel() {
  const units = SettingsStore((s) => s.units)
  const speed = RideStore((s) => Math.round(fmtSpeed(s.speedMs, units) * 10) / 10)
  const gradient = RideStore((s) => Math.round(s.gradient * 10) / 10)
  const distance = RideStore((s) => Math.round(fmtDistance(s.distanceM, units) * 100) / 100)
  const climbing = gradient > 0.4
  const descending = gradient < -0.4
  return (
    <div className="hud-panel right">
      <div className="hud-big">{speed.toFixed(1)}<small>{speedUnit(units)}</small></div>
      <div className="hud-row">
        <span className="hud-label">Gradient</span>
        <b className={climbing ? 'climb' : descending ? 'descent' : ''}>
          {climbing ? '▲' : descending ? '▼' : '▶'} {gradient.toFixed(1)} %
        </b>
      </div>
      <div className="hud-row"><span className="hud-label">Distance</span><b>{distance.toFixed(2)} {distanceUnit(units)}</b></div>
    </div>
  )
}

/** Next 10 km of the route. Re-rendered every 5 s, not every frame. */
function MiniProfile() {
  const points = RouteStore((s) => s.points)
  const [at, setAt] = useState(() => RouteStore.getState().currentDistanceM)
  useEffect(() => {
    const id = setInterval(() => setAt(RouteStore.getState().currentDistanceM), 5000)
    return () => clearInterval(id)
  }, [])
  if (points.length < 2) return null
  const end = points[points.length - 1].distanceFromStartM
  const from = Math.max(0, Math.min(at - 300, end - 10_000))
  return (
    <div className="hud-profile">
      <ElevationProfile points={points} fromM={from} toM={from + 10_000} markerM={at} width={520} height={70} />
    </div>
  )
}

export default function HUD() {
  return (
    <div className="hud">
      <div className="hud-top">
        <ElapsedTime />
        <RouteProgress />
        <ElevationGain />
      </div>
      <PowerPanel />
      <MiniProfile />
      <SpeedPanel />
    </div>
  )
}
