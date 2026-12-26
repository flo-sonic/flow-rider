import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { PacerStore, pacerDistanceAt, pacerTimeAt, type Pacer } from '../ride/PacerStore'
import { planPowerAt } from '../ride/pacing'
import { RideStore } from '../ride/RideStore'
import { bearingDeg, headwindMs } from '../physics/wind'
import { WeatherStore } from '../weather/WeatherStore'
import { SegmentTimer, type SegmentResult } from '../ride/segmentTimer'
import { cumulativeGain, gainAt } from '../route/RouteBuilder'
import { RouteStore } from '../route/RouteStore'
import { MockSensorSource } from '../sensors/MockSensorSource'
import { getActiveSource } from '../sensors/activeSource'
import {
  SettingsStore, distanceUnit, elevationUnit, fmtDistance, fmtDuration, fmtElevation, fmtSpeed, speedUnit,
} from '../settings/SettingsStore'
import type { HudField } from '../settings/hudFields'
import { metricsBuffer } from '../ride/MetricsBuffer'
import { caloriesFromWork } from '../ride/summary'
import { zoneSplit } from '../ride/weeklyGoal'
import { hrZone } from '../ride/zones'
import { WorkoutStore } from '../workout/WorkoutStore'
import { effortFit, effortKey, trainingResult } from '../workout/result'
import { POWER_ZONE_NAMES, positionAt, powerZone, stepStartS, totalDurationS, watts, type Step, type Workout } from '../workout/workouts'
import ElevationProfile from './ElevationProfile'
import { EffortBars } from './TrainingResultTable'

// Every value is its own Zustand subscription with a rounded selector, so a component
// only re-renders when its displayed number changes.

/** Whether the rider wants to see a part of the HUD (Settings, Ride display). */
function useShown(): (field: HudField) => boolean {
  const hidden = SettingsStore((s) => s.hudHidden)
  return (field) => !hidden.includes(field)
}

export function ElapsedTime() {
  const practice = RouteStore((state) => !!state.meta.practice)
  const s = RideStore((st) => Math.floor(practice ? (st.practiceStartS === null ? 0 : st.elapsedS - st.practiceStartS) : st.elapsedS))
  return <div className="hud-top-item"><span className="hud-label">{practice ? 'Section time' : 'Time'}</span><span className="hud-value">{fmtDuration(s)}</span></div>
}

export function RouteProgress() {
  const name = RouteStore((s) => s.name)
  const lap = RouteStore((s) => s.lap)
  const practice = RouteStore((s) => s.meta.practice)
  const outing = RouteStore((s) => s.meta.outing)
  const inRunIn = RouteStore((s) => !!s.meta.practice && s.currentDistanceM < s.meta.practice.startM)
  const units = SettingsStore((s) => s.units)
  const remaining = RouteStore((s) => {
    const end = s.meta.practice
      ? (s.currentDistanceM < s.meta.practice.startM ? s.meta.practice.startM : s.meta.practice.endM)
      : s.meta.outing?.endM ?? s.points.at(-1)?.distanceFromStartM ?? 0
    return Math.max(0, fmtDistance(end - s.currentDistanceM, units))
  })
  const pct = RouteStore((s) => (s.points.length ? Math.floor((s.currentDistanceM / s.points[s.points.length - 1].distanceFromStartM) * 100) : 0))
  return (
    <div className="hud-top-item center">
      <span className="hud-label">{practice ? `${name} · Section practice` : lap > 0 ? `${name} · Lap ${lap + 1}` : name}</span>
      <span className="hud-value">{remaining.toFixed(2)} <small>{distanceUnit(units)} {practice ? (inRunIn ? 'to timed start' : 'to section finish') : outing ? (outing.bend ? `to Bend ${outing.bend}` : 'to planned finish') : 'to the top'}</small></span>
      {(practice || outing?.powerW !== undefined) ? <span className="hud-sub">Calm conditions</span> : <span className="hud-sub">{pct} % of the distance done</span>}
    </div>
  )
}

const MIN_ROUTE_CLIMB_M = 10 // flatter routes show no climbing share

export function ElevationGain() {
  const units = SettingsStore((s) => s.units)
  const gain = RideStore((s) => Math.round(fmtElevation(s.elevationGainM, units)))
  const points = RouteStore((s) => s.points)
  const atM = RouteStore((s) => Math.round(s.currentDistanceM / 10) * 10)
  const cumGain = useMemo(() => cumulativeGain(points), [points])
  const routeGainM = cumGain[cumGain.length - 1] ?? 0
  const pct = routeGainM >= MIN_ROUTE_CLIMB_M ? Math.floor((gainAt(points, cumGain, atM) / routeGainM) * 100) : null
  return (
    <div className="hud-top-item right">
      <span className="hud-label">Climbed</span>
      <span className="hud-value">{gain} <small>{elevationUnit(units)}</small></span>
      {pct !== null && <span className="hud-sub">{pct} % of the route's {Math.round(fmtElevation(routeGainM, units))} {elevationUnit(units)}</span>}
    </div>
  )
}

function PowerPanel() {
  const shown = useShown()
  const powerMissing = RideStore((s) => s.powerMissing)
  const powerSource = RideStore((s) => s.powerSource)
  const trainerControl = RideStore((s) => s.trainerControl)
  const power1s = RideStore((s) => Math.round(s.power1s))
  const power3s = RideStore((s) => Math.round(s.power3s))
  const cadence = RideStore((s) => Math.round(s.cadence))
  const hr = RideStore((s) => Math.round(s.heartRate))
  const avgPower = RideStore((s) => (s.elapsedS > 0 ? Math.round(s.powerSum / s.elapsedS) : 0))
  const kcal = RideStore((s) => caloriesFromWork(s.powerSum))
  const massKg = SettingsStore((s) => s.riderMassKg)
  const maxHr = SettingsStore((s) => s.maxHrBpm)
  const ftpW = SettingsStore((s) => s.ftpW)
  const zone = hrZone(hr, maxHr)
  const pz = power3s > 0 && ftpW > 0 ? powerZone(power3s / ftpW) : null
  const src = getActiveSource()
  const interactive = src instanceof MockSensorSource && src.behaviour === 'interactive'
  return (
    <div className="hud-panel left">
      <div className="hud-power-head">
        <div className="hud-big">{powerMissing ? '—' : power1s}<small>W</small></div>
        <div className="hud-power-status">
          <span>{powerSource === 'power' ? 'Power meter' : powerSource === 'trainer' ? 'Trainer power' : powerSource === 'mock' ? 'Demo power' : 'Waiting for power'}</span>
          {trainerControl !== 'idle' && powerSource !== 'mock' && <span>
            {{ road: 'Road control', erg: 'ERG control', flat: 'Flat control', unavailable: 'No trainer control' }[trainerControl]}
          </span>}
        </div>
      </div>
      {shown('powerZone') && <div className="hud-row">
        <span className="hud-label">Zone</span>
        <b className={pz ? `zone-text z${pz}` : 'na'} title={`Power zone from your 3 s power and FTP (${ftpW} W)`}>
          {pz ? `Z${pz} ${POWER_ZONE_NAMES[pz - 1]}` : '--'}
        </b>
      </div>}
      {shown('zoneTime') && <ZoneTimeBar current={pz} />}
      {shown('power3s') && <div className="hud-row"><span className="hud-label">3s avg</span><b>{power3s} W</b></div>}
      {shown('powerAvg') && <div className="hud-row"><span className="hud-label">Ride avg</span><b>{avgPower} W</b></div>}
      {shown('wattsPerKg') && <div className="hud-row"><span className="hud-label">W/kg</span><b>{(power3s / massKg).toFixed(1)}</b></div>}
      {shown('cadence') && <div className="hud-row"><span className="hud-label">Cadence</span><b className={cadence ? '' : 'na'}>{cadence} rpm</b></div>}
      {shown('heartRate') && <div className="hud-row">
        <span className="hud-label">Heart rate</span>
        <b className={hr ? 'hr' : 'na'}>
          {hr ? `${hr} bpm` : '-- bpm'}
          {zone && <span className={`hr-zone hz${zone}`}>Z{zone}</span>}
        </b>
      </div>}
      {shown('calories') && <div className="hud-row"><span className="hud-label">Calories</span><b>{kcal} kcal</b></div>}
      {interactive && <div className="hud-hint">↑ / ↓ power · Shift ×5</div>}
    </div>
  )
}

const ZONE_LABEL_MIN_SHARE = 0.18 // narrower segments are too small for their "Z3"

/**
 * Time in each power zone so far, as one bar: each zone's segment grows with the seconds ridden
 * in it, so the bar re-balances as the ride goes on. Recomputed from the per-second log once a second.
 */
function ZoneTimeBar({ current }: { current: number | null }) {
  const ftpW = SettingsStore((s) => s.ftpW)
  const logged = RideStore((s) => Math.floor(s.elapsedS))
  const timeS = useMemo(() => zoneSplit(metricsBuffer.samples, ftpW).timeS, [ftpW, logged])
  const total = timeS.reduce((a, b) => a + b, 0)
  if (!total) return null
  return (
    <div className="zone-bar" role="img" aria-label="Time in each power zone">
      {timeS.map((s, i) => s > 0 && (
        <span
          key={i} className={`seg z${i + 1} ${current === i + 1 ? 'current' : ''}`} style={{ width: `${(s / total) * 100}%` }}
          title={`Z${i + 1} ${POWER_ZONE_NAMES[i]}: ${fmtDuration(s)} (${Math.round((s / total) * 100)} %)`}
        >
          {s / total >= ZONE_LABEL_MIN_SHARE ? `Z${i + 1}` : ''}
        </span>
      ))}
    </div>
  )
}

function SpeedPanel() {
  const shown = useShown()
  const units = SettingsStore((s) => s.units)
  const speed = RideStore((s) => Math.round(fmtSpeed(s.speedMs, units) * 10) / 10)
  const gradient = RideStore((s) => Math.round(s.gradient * 10) / 10)
  const distance = RideStore((s) => Math.round(fmtDistance(s.distanceM, units) * 100) / 100)
  const climbing = gradient > 0.4
  const descending = gradient < -0.4
  return (
    <div className="hud-panel right">
      <div className="hud-big">{speed.toFixed(1)}<small>{speedUnit(units)}</small></div>
      {shown('gradient') && <div className="hud-row">
        <span className="hud-label">Gradient</span>
        <b className={climbing ? 'climb' : descending ? 'descent' : ''}>
          {climbing ? '▲' : descending ? '▼' : '▶'} {gradient.toFixed(1)} %
        </b>
      </div>}
      {shown('distance') && <div className="hud-row"><span className="hud-label">Distance</span><b>{distance.toFixed(2)} {distanceUnit(units)}</b></div>}
      {shown('wind') && <WindRow />}
    </div>
  )
}

/** Live weather: the wind along the road at rider height. */
function WindRow() {
  const weather = WeatherStore((s) => s.weather)
  const index = RouteStore((s) => s.currentIndex)
  const units = SettingsStore((s) => s.units)
  if (!weather) return null
  const hw = headwindMs(weather.windSpeedMs, weather.windFromDeg, bearingDeg(RouteStore.getState().points, index))
  const label = Math.abs(hw) < 0.5 ? 'calm' : hw > 0 ? 'head' : 'tail'
  return (
    <div className="hud-row">
      <span className="hud-label">Wind</span>
      <b className={label === 'head' ? 'climb' : label === 'tail' ? 'descent' : ''}>
        {label === 'calm' ? 'Calm' : `${Math.round(fmtSpeed(Math.abs(hw), units))} ${speedUnit(units)} ${label}`}
      </b>
    </div>
  )
}

/** Next 10 km of the route. Re-rendered every 5 s, not every frame. */
function MiniProfile() {
  const points = RouteStore((s) => s.points)
  const segments = SegmentTimer((s) => s.segments)
  const [at, setAt] = useState(() => RouteStore.getState().currentDistanceM)
  useEffect(() => {
    const id = setInterval(() => setAt(RouteStore.getState().currentDistanceM), 1000)
    return () => clearInterval(id)
  }, [])
  if (points.length < 2) return null
  // The whole route (lap), so the marker's position is the share of the distance done.
  return (
    <div className="hud-profile">
      <ElevationProfile points={points} markerM={at} segments={segments} width={520} height={70} />
    </div>
  )
}

const SEGMENT_AHEAD_M = 1000
const RESULT_SHOWN_S = 20

/** "+0:23" / "−0:23": a time difference against a reference. */
const fmtDelta = (s: number) => `${s > 0 ? '+' : '−'}${fmtDuration(Math.abs(s))}`

/** Strava segments: the next one coming up, the ones being ridden, and the latest result. */
function SegmentPanel() {
  const segments = SegmentTimer((s) => s.segments)
  const active = SegmentTimer((s) => s.active)
  const results = SegmentTimer((s) => s.results)
  const nowS = RideStore((s) => Math.floor(s.elapsedS))
  const atM = RouteStore((s) => Math.round(s.currentDistanceM / 10) * 10)
  const units = SettingsStore((s) => s.units)
  if (!segments.length) return null

  const last = results[results.length - 1]
  const showResult = last && nowS - last.finishedAtS < RESULT_SHOWN_S
  // The ones finishing soonest first; at most two, overlapping segments are common.
  const riding = [...active].sort((a, b) => a.segment.endM - b.segment.endM).slice(0, 2)
  const next = !riding.length && segments.find((s) => s.startM >= atM && s.startM - atM <= SEGMENT_AHEAD_M)
  if (!showResult && !riding.length && !next) return null

  return (
    <div className="hud-segments">
      {showResult && <SegmentFinish result={last} />}
      {riding.map(({ segment, startS }) => {
        const timeS = nowS - startS
        const span = segment.endM - segment.startM
        const done = Math.min(1, Math.max(0, (atM - segment.startM) / span))
        // Where the KOM would be at this point, at an even pace.
        const vsKom = segment.komS !== null ? timeS - segment.komS * done : null
        return (
          <div key={segment.id} className="seg-live">
            <div className="seg-head">
              <span className="hud-label">Segment</span>
              <span className="seg-time">{fmtDuration(timeS)}</span>
            </div>
            <div className="seg-name">{segment.name}</div>
            <div className="seg-bar"><span style={{ width: `${done * 100}%` }} /></div>
            <div className="seg-foot">
              <span>{fmtDistance(Math.max(0, segment.endM - atM), units).toFixed(2)} {distanceUnit(units)} to go</span>
              {vsKom !== null && <span className={vsKom > 0 ? 'behind' : 'ahead'}>{fmtDelta(vsKom)} vs KOM pace</span>}
            </div>
          </div>
        )
      })}
      {next && (
        <div className="seg-next">
          <span className="hud-label">Segment ahead</span>
          <div className="seg-name">{next.name}</div>
          <span className="seg-foot">Starts in {Math.round(fmtDistance(next.startM - atM, units) * 100) / 100} {distanceUnit(units)}</span>
        </div>
      )}
    </div>
  )
}

function SegmentFinish({ result }: { result: SegmentResult }) {
  const { segment, timeS } = result
  const refs: [string, number | null][] = [['KOM', segment.komS], ['QOM', segment.qomS], ['Your Strava PR', segment.prS]]
  return (
    <div className="seg-result">
      <span className="hud-label">Segment done</span>
      <div className="seg-name">{segment.name}</div>
      <div className="seg-time big">{fmtDuration(timeS)}</div>
      {refs.filter(([, s]) => s !== null).map(([label, s]) => (
        <div key={label} className="seg-foot">
          <span>{label} {fmtDuration(s!)}</span>
          <span className={timeS > s! ? 'behind' : 'ahead'}>{fmtDelta(timeS - s!)}</span>
        </div>
      ))}
    </div>
  )
}

/** "+0:12 behind" / "−0:08 ahead" / "level": the rider's time against the pace partner. */
function GapText({ gapS, against }: { gapS: number; against: string }) {
  if (Math.abs(gapS) < 1) return <span className="pacer-gap">Level with {against}</span>
  return <span className={`pacer-gap ${gapS > 0 ? 'behind' : 'ahead'}`}>{fmtDelta(gapS)} {gapS > 0 ? 'behind' : 'ahead of'} {against}</span>
}

/** The rider's time and distance gap to the pace partner; null where a ghost's ride is over. */
function pacerGaps(pacer: Pacer) {
  const { elapsedS, distanceM } = RideStore.getState()
  const pacerT = pacerTimeAt(pacer, distanceM)
  const pacerM = pacerDistanceAt(pacer, elapsedS)
  return { gapS: pacerT === null ? null : elapsedS - pacerT, gapM: pacerM === null ? null : pacerM - distanceM }
}

/** "120 m ahead of you" / "1.25 km behind you": where the pace partner is. */
function GapDistance({ gapM, units }: { gapM: number; units: 'metric' | 'imperial' }) {
  return (
    <span>
      {fmtDistance(Math.abs(gapM), units) < 1
        ? `${Math.round(units === 'metric' ? Math.abs(gapM) : Math.abs(gapM) * 1.09361)} ${units === 'metric' ? 'm' : 'yd'}`
        : `${fmtDistance(Math.abs(gapM), units).toFixed(2)} ${distanceUnit(units)}`}{' '}
      {gapM > 0 ? 'ahead of you' : 'behind you'}
    </span>
  )
}

/** Free ride against a pacing plan: the power to ride here and the time gap to the plan. */
function PacerPanel() {
  const pacer = PacerStore((s) => s.pacer)
  RideStore((s) => Math.floor(s.elapsedS)) // re-render once a second
  const power3s = RideStore((s) => Math.round(s.power3s))
  const routeM = RouteStore((s) => Math.round(s.currentDistanceM))
  const units = SettingsStore((s) => s.units)
  const lap = RouteStore((s) => s.lap)
  if (pacer?.kind !== 'plan' || lap > 0) return null
  const { gapS, gapM } = pacerGaps(pacer)

  return (
    <div className="hud-workout hud-pacer">
      <div className="wk-head">
        <span className="hud-label">Pacing · {fmtDuration(pacer.plan.totalS)} estimate</span>
      </div>
      <PlanTarget pacer={pacer} routeM={routeM} power3s={power3s} />
      <div className="wk-foot">
        {gapS !== null && <GapText gapS={gapS} against="the plan" />}
        {gapM !== null && Math.abs(gapM) >= 1 && <span className="wk-next"><GapDistance gapM={gapM} units={units} /></span>}
      </div>
    </div>
  )
}

/**
 * Free ride against a ghost (a past ride): a small card in the side column, above the Strava
 * segments, so the gap is there at a glance without taking the middle of the screen.
 */
function GhostPanel() {
  const pacer = PacerStore((s) => s.pacer)
  RideStore((s) => Math.floor(s.elapsedS)) // re-render once a second
  const units = SettingsStore((s) => s.units)
  if (pacer?.kind !== 'ghost') return null
  const { gapS, gapM } = pacerGaps(pacer)

  return (
    <div className="seg-next ghost-card">
      <div className="seg-head">
        <span className="hud-label">Ghost</span>
        <span className="ghost-name">{pacer.label}</span>
      </div>
      <div className="seg-foot">
        {gapS === null
          ? <span className="ahead">Past the ghost's finish</span>
          : Math.abs(gapS) < 1
            ? <span className="level">Level</span>
            : <span className={gapS > 0 ? 'behind' : 'ahead'}>{fmtDelta(gapS)} {gapS > 0 ? 'behind' : 'ahead'}</span>}
        {gapM !== null && Math.abs(gapM) >= 1 && <GapDistance gapM={gapM} units={units} />}
        {gapM === null && gapS !== null && <span>{pacer.startS !== undefined ? 'Its lap is done' : 'Its ride is over'}</span>}
      </div>
    </div>
  )
}

function PlanTarget({ pacer, routeM, power3s }: { pacer: Extract<Pacer, { kind: 'plan' }>; routeM: number; power3s: number }) {
  const target = planPowerAt(pacer.plan, pacer.points, routeM)
  const ratio = target ? power3s / target : 1
  const fit = ratio < 0.95 ? 'low' : ratio > 1.05 ? 'high' : 'ok'
  return (
    <div className="wk-target">
      <b>{target}</b><small>W target here</small>
      <span className={`wk-actual ${fit}`}>{power3s} W</span>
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
  const ergReleased = WorkoutStore((s) => s.ergReleased)
  if (!workout) return null
  const pos = positionAt(workout, elapsed)
  if (!pos) {
    return (
      <div className="wk-stack">
        <div className="hud-workout done">
          <span className="hud-label">{workout.name}</span>
          <strong>Training complete</strong>
          <span className="wk-next">Ride on freely, or end the ride.</span>
          <IntervalResults workout={workout} current={null} />
        </div>
      </div>
    )
  }
  const target = watts(pos.target * intensity, ftpW)
  const ratio = target ? power3s / target : 1
  const fit = ratio < 0.95 ? 'low' : ratio > 1.05 ? 'high' : 'ok'
  const zone = powerZone(pos.target)
  const stepDone = 1 - pos.remainingS / pos.step.durationS
  // A 5 s countdown into and out of every effort.
  const intoWork = pos.next?.kind === 'work'
  const countdown = pos.remainingS <= COUNTDOWN_S && (pos.step.kind === 'work' || intoWork) ? Math.ceil(pos.remainingS) : null
  const countdownLabel = intoWork ? `${pos.next!.label}${pos.step.kind === 'work' ? '' : ' starts'} in` : `${pos.step.label} ends in`
  // The interval stats show for a while after each effort, then the panel shrinks back.
  let lastWork = pos.index - 1
  while (lastWork >= 0 && workout.steps[lastWork].kind !== 'work') lastWork--
  const showResults = pos.step.kind !== 'work' && lastWork >= 0 && elapsed - stepStartS(workout, lastWork + 1) < RESULTS_S
  return (
    // Stacked so the countdown sits below the panel, however tall the panel is.
    <div className="wk-stack">
      {/* The step's power zone colours the panel: its progress bar, zone tag and target. */}
      <div className={`hud-workout ${pos.remainingS <= 5 ? 'ending' : ''}`} style={{ '--zc': `var(--z${zone})` } as CSSProperties}>
        <div className="wk-progress" role="progressbar" aria-label="Step progress" aria-valuenow={Math.round(stepDone * 100)}>
          <span style={{ width: `${stepDone * 100}%` }} />
        </div>
        <div className="wk-head">
          <span className="wk-step">{pos.step.label}</span>
          <span className="wk-zone">Z{zone} {POWER_ZONE_NAMES[zone - 1]}</span>
          {intensity !== 1 && <span className="wk-intensity" title="All targets are scaled by this (− / + to change)">{Math.round(intensity * 100)} %</span>}
          <span
            className={`wk-mode ${erg ? 'erg' : ''}`}
            title={erg ? 'The trainer holds the target power' : ergReleased ? 'You stopped or slowed right down, so the trainer eased off. Pedal to bring ERG back.' : 'Riding the road gradient'}
          >
            {erg ? 'ERG' : ergReleased ? 'ERG paused' : 'Road'}
          </span>
        </div>
        {workout.test && pos.step.kind !== 'cooldown' && <span className="wk-next">Hold the target as long as you can. When you can't, press End test (N).</span>}
        {ergReleased && <span className="wk-next">ERG eased off while you slowed down. Pedal steadily for a few seconds and it takes over again.</span>}
        <div className="wk-main">
          <div className="wk-stat">
            <span className="hud-label">Target</span>
            <b className="wk-val wk-target-w">{target}<small>W</small></b>
          </div>
          <div className="wk-stat">
            <span className="hud-label">You · 3 s</span>
            <b className={`wk-val wk-you ${fit}`}>{power3s}<small>W</small></b>
          </div>
          <div className="wk-stat right">
            <span className="hud-label">Step left</span>
            <b className="wk-val wk-time">{fmtDuration(Math.ceil(pos.remainingS))}</b>
          </div>
        </div>
        <PowerGauge ratio={ratio} fit={fit} diffW={power3s - target} />
        {showResults && <IntervalResults workout={workout} current={pos.step} />}
      </div>
      {countdown !== null && (
        <div className="wk-countdown" key={countdown}>
          <span className="hud-label">{countdownLabel}</span>
          <b>{countdown}</b>
        </div>
      )}
    </div>
  )
}

const STEPS_AHEAD = 3

/**
 * The training's steps down the left side, out of the way of the road ahead: the current one
 * with its progress, then the next few. Its time left is only in the training panel.
 */
function StepList() {
  const workout = WorkoutStore((s) => s.workout)
  const intensity = WorkoutStore((s) => s.intensity)
  const ftpW = SettingsStore((s) => s.ftpW)
  const elapsed = RideStore((s) => Math.floor(s.elapsedS)) + Math.floor(WorkoutStore((s) => s.skippedS))
  if (!workout) return null
  const pos = positionAt(workout, elapsed)
  if (!pos) return null
  const ahead = workout.steps.slice(pos.index + 1, pos.index + 1 + STEPS_AHEAD)
  const more = workout.steps.length - (pos.index + 1) - ahead.length
  const power = (s: Step) => {
    const from = watts(s.from * intensity, ftpW)
    const to = watts(s.to * intensity, ftpW)
    return from === to ? `${from} W` : `${from} → ${to} W`
  }
  const totalLeft = `${fmtDuration(Math.max(0, totalDurationS(workout) - elapsed))} left in total`
  return (
    <div className="hud-steps">
      <ol aria-label="Training steps">
        <li className="step-now" style={{ '--zc': `var(--z${powerZone(pos.target)})` } as CSSProperties}>
          <span className="step-fill" style={{ width: `${(1 - pos.remainingS / pos.step.durationS) * 100}%` }} />
          <span className="step-name">{pos.step.label}</span>
          <span className="step-power">{power(pos.step)}</span>
        </li>
        {ahead.map((s, i) => (
          <li
            key={pos.index + 1 + i} className={`step-ahead ${more > 0 && i === ahead.length - 1 ? 'fade' : ''}`}
            style={{ '--zc': `var(--z${powerZone(Math.max(s.from, s.to))})` } as CSSProperties}
          >
            <span className="step-name">{s.label}</span>
            <span className="step-dur">{fmtDuration(s.durationS)}</span>
            <span className="step-power">{power(s)}</span>
          </li>
        ))}
      </ol>
      <div className="steps-more">
        {!ahead.length
          ? <b>Last step</b>
          : more > 0
            ? <><b>+ {more} more {more === 1 ? 'step' : 'steps'}</b><span>{totalLeft}</span></>
            : <span>{totalLeft}</span>}
      </div>
    </div>
  )
}

const GAUGE_SPAN = 0.25 // the gauge runs from 25 % under the target to 25 % over

/** How close the 3 s power is to the target: a marker on a bar, the ±5 % band around the target in the middle. */
function PowerGauge({ ratio, fit, diffW }: { ratio: number; fit: 'low' | 'ok' | 'high'; diffW: number }) {
  const at = Math.min(1, Math.max(0, (ratio - 1 + GAUGE_SPAN) / (2 * GAUGE_SPAN)))
  return (
    <div className="wk-gauge">
      <div className="wk-gauge-track">
        <span className="wk-gauge-band" />
        <span className={`wk-gauge-marker ${fit}`} style={{ left: `${at * 100}%` }} />
      </div>
      <span className={`wk-gauge-text ${fit}`}>
        {fit === 'ok' ? 'On target' : fit === 'low' ? `${-diffW} W under` : `${diffW} W over`}
      </span>
    </div>
  )
}

const COUNTDOWN_S = 5
const RESULTS_S = 30

/**
 * The efforts ridden so far: the last one's average power while recovering from it, and a bar
 * for each once there are several. Recomputed from the per-second log once a second.
 */
function IntervalResults({ workout, current }: { workout: Workout; current: Step | null }) {
  const ftpW = SettingsStore((s) => s.ftpW)
  const adjustments = WorkoutStore((s) => s.adjustments)
  const logged = RideStore((s) => Math.floor(s.elapsedS))
  const result = useMemo(
    () => (workout.test ? null : trainingResult(workout, metricsBuffer.samples, ftpW, adjustments)),
    [workout, ftpW, adjustments, logged],
  )
  if (!result) return null
  const riding = current?.kind === 'work' ? effortKey(current.label) : null
  const done = result.efforts.filter((e) => e.label !== riding)
  if (!done.length) return null
  const last = done[done.length - 1]
  return (
    <div className="wk-efforts">
      {current && current.kind !== 'work' && (
        <div className="wk-last">
          <span className="hud-label">{last.label} done</span>
          <span><b className={`fit-${effortFit(last)}`}>{last.avgPower} W</b> avg · target {last.targetW} W</span>
        </div>
      )}
      {done.length > 1 && <EffortBars efforts={done} compact />}
    </div>
  )
}

/**
 * The HUD. `children` (the ride's banners and finish card) go in the middle column below the
 * training or pacing panel, so they never cover it. `controls` (the ride controls button) goes
 * top left beside the clock, where no panel can grow into it.
 */
export default function HUD({ children, controls }: { children?: ReactNode; controls?: ReactNode }) {
  const shown = useShown()
  return (
    <div className="hud">
      <div className="hud-top">
        <div className="hud-top-left">
          {shown('clock') && <ElapsedTime />}
          {controls}
        </div>
        {shown('routeProgress') && <RouteProgress />}
        {shown('climbed') && <ElevationGain />}
      </div>
      <div className="hud-center">
        <WorkoutPanel />
        <PacerPanel />
        {children}
      </div>
      <StepList />
      <div className="hud-side">
        {shown('ghost') && <GhostPanel />}
        {shown('segments') && <SegmentPanel />}
      </div>
      <PowerPanel />
      {shown('profile') && <MiniProfile />}
      <SpeedPanel />
    </div>
  )
}
