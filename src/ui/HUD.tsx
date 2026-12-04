import { useEffect, useState } from 'react'
import { RideStore } from '../ride/RideStore'
import { RouteStore } from '../route/RouteStore'
import { MockSensorSource } from '../sensors/MockSensorSource'
import { getActiveSource } from '../sensors/activeSource'
import {
  SettingsStore, distanceUnit, elevationUnit, fmtDistance, fmtDuration, fmtElevation, fmtSpeed, speedUnit,
} from '../settings/SettingsStore'
import { hrZone } from '../ride/zones'
import { WorkoutStore } from '../workout/WorkoutStore'
import { positionAt, powerZone, totalDurationS, watts } from '../workout/workouts'
import ElevationProfile from './ElevationProfile'
import WorkoutChart from './WorkoutChart'

// Every value is its own Zustand subscription with a rounded selector, so a component
// only re-renders when its displayed number changes.

function ElapsedTime() {
  const s = RideStore((st) => Math.floor(st.elapsedS))
  return <div className="hud-top-item"><span className="hud-label">Time</span><span className="hud-value">{fmtDuration(s)}</span></div>
}

function RouteProgress() {
  const name = RouteStore((s) => s.name)
  const lap = RouteStore((s) => s.lap)
  const units = SettingsStore((s) => s.units)
  const remaining = RouteStore((s) =>
    s.points.length ? Math.round(fmtDistance(s.points[s.points.length - 1].distanceFromStartM - s.currentDistanceM, units) * 100) / 100 : 0,
  )
  return (
    <div className="hud-top-item center">
      <span className="hud-label">{lap > 0 ? `${name} · Lap ${lap + 1}` : name}</span>
      <span className="hud-value">{remaining.toFixed(2)} <small>{distanceUnit(units)} to the top</small></span>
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
  const massKg = SettingsStore((s) => s.riderMassKg)
  const maxHr = SettingsStore((s) => s.maxHrBpm)
  const zone = hrZone(hr, maxHr)
  const src = getActiveSource()
  const interactive = src instanceof MockSensorSource && src.behaviour === 'interactive'
  return (
    <div className="hud-panel left">
      <div className="hud-big">{power}<small>W</small></div>
      <div className="hud-row"><span className="hud-label">3s avg</span><b>{power3s} W</b></div>
      <div className="hud-row"><span className="hud-label">W/kg</span><b>{(power3s / massKg).toFixed(1)}</b></div>
      <div className="hud-row"><span className="hud-label">Cadence</span><b className={cadence ? '' : 'na'}>{cadence} rpm</b></div>
      <div className="hud-row">
        <span className="hud-label">Heart rate</span>
        <b className={hr ? 'hr' : 'na'}>
          {hr ? `${hr} bpm` : '-- bpm'}
          {zone && <span className={`hr-zone hz${zone}`}>Z{zone}</span>}
        </b>
      </div>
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

/** Current training step: target, countdown, how close the rider is, what comes next. */
function WorkoutPanel() {
  const workout = WorkoutStore((s) => s.workout)
  const intensity = WorkoutStore((s) => s.intensity)
  const ftpW = SettingsStore((s) => s.ftpW)
  // The training's clock: moving time plus skipped steps.
  const elapsed = RideStore((s) => Math.floor(s.elapsedS)) + Math.floor(WorkoutStore((s) => s.skippedS))
  const power3s = RideStore((s) => Math.round(s.power3s))
  const erg = WorkoutStore((s) => s.ergActive)
  if (!workout) return null
  const pos = positionAt(workout, elapsed)
  if (!pos) {
    return (
      <div className="hud-workout done">
        <span className="hud-label">{workout.name}</span>
        <strong>Training complete</strong>
        <span className="wk-next">Ride on freely, or end the ride.</span>
      </div>
    )
  }
  const target = watts(pos.target * intensity, ftpW)
  const ratio = target ? power3s / target : 1
  const fit = ratio < 0.95 ? 'low' : ratio > 1.05 ? 'high' : 'ok'
  return (
    <div className={`hud-workout ${pos.remainingS <= 5 ? 'ending' : ''}`}>
      <div className="wk-head">
        <span className="hud-label">{pos.step.label}</span>
        <span className={`wk-mode ${erg ? 'erg' : ''}`} title={erg ? 'The trainer holds the target power' : 'Riding the road gradient'}>
          {erg ? 'ERG' : 'Road'}
        </span>
        {intensity !== 1 && <span className="wk-intensity" title="All targets are scaled by this (− / + to change)">{Math.round(intensity * 100)} %</span>}
        <span className="wk-time">{fmtDuration(Math.ceil(pos.remainingS))}</span>
      </div>
      {workout.test && pos.step.kind !== 'cooldown' && <span className="wk-next">Hold the target as long as you can. When you can't, press End test (N).</span>}
      <div className="wk-target">
        <b className={`zone-text z${powerZone(pos.target)}`}>{target}</b><small>W target</small>
        <span className={`wk-actual ${fit}`}>{power3s} W</span>
      </div>
      <WorkoutChart workout={workout} width={420} height={40} atS={elapsed} className="wk-chart" />
      <div className="wk-foot">
        <span className="wk-next">
          {pos.next ? `Next: ${pos.next.label} · ${fmtDuration(pos.next.durationS)} @ ${watts(pos.next.from * intensity, ftpW)} W` : 'Last step'}
        </span>
        <span className="wk-next">{fmtDuration(Math.max(0, totalDurationS(workout) - elapsed))} left</span>
      </div>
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
      <WorkoutPanel />
      <PowerPanel />
      <MiniProfile />
      <SpeedPanel />
    </div>
  )
}
