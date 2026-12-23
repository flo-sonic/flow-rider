import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { bridge, bridgeError, type SubmitResult } from '../bridge'
import { FriendsStore } from '../friends/FriendsStore'
import { canRenderFlyover, renderFlyover } from '../flyover/render'
import { HistoryStore } from '../ride/HistoryStore'
import PacingResultCard from './PacingResultCard'
import { saveFitFile } from '../ride/export'
import { metricsBuffer } from '../ride/MetricsBuffer'
import { buildGhostTrace, ghostLapTimeS, routeKey } from '../ride/ghost'
import { isHistoryRide, minimumRideDistance, rideId, toRecord } from '../ride/history'
import { progressFingerprint, type RouteProgressRecord } from '../ride/routeProgress'
import { clearRideSnapshot } from '../ride/recovery'
import { ScreenshotStore } from '../ride/screenshots'
import { SegmentTimer, type SegmentResult } from '../ride/segmentTimer'
import { summarize } from '../ride/summary'
import { trainingStress } from '../ride/load'
import { RouteStore } from '../route/RouteStore'
import {
  SettingsStore, distanceUnit, elevationUnit, fmtDistance, fmtDuration, fmtElevation, fmtSpeed, speedUnit,
} from '../settings/SettingsStore'
import { StravaStore } from '../strava/StravaStore'
import { WorkoutStore, finalIntensity } from '../workout/WorkoutStore'
import { ftpSuggestion, nextTime, type NextStep } from '../workout/progression'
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
  const isDemo = metricsBuffer.samples.some((sample) => sample.simulated)
  const [shared, setShared] = useState<SubmitResult | null>(null)

  const hasData = metricsBuffer.length > 0
  const practice = metricsBuffer.practice
  const outing = RouteStore((st) => st.meta.outing)
  const minDistanceM = minimumRideDistance(outing)
  const kept = !isDemo && isHistoryRide(metricsBuffer.samples, minDistanceM)
  const finishedOuting = outing && s.distanceM >= outing.endM - outing.startM
  const [savedProgress, setSavedProgress] = useState<RouteProgressRecord | null>(null)

  // Add the ride to the history (real rides only, not demo mode). Saving the same ride again
  // when this screen remounts replaces its record instead of adding a second one.
  useEffect(() => {
    if (isDemo || !hasData) return
    const route = RouteStore.getState()
    const lapM = route.points.length ? route.points[route.points.length - 1].distanceFromStartM : 0
    const ghost = metricsBuffer.bestLap ?? (route.meta.outing?.startM ? null : buildGhostTrace(metricsBuffer.samples, lapM))
    const record = toRecord(metricsBuffer.samples, route.name, training ?? undefined, rampTest ?? undefined, ghost, SettingsStore.getState().ftpW, minDistanceM)
    // The ride is safe in the history now (or too short to keep): drop its crash-recovery copy.
    if (record && metricsBuffer.pacing) record.pacing = metricsBuffer.pacing
    if (record) {
      if (practice) {
        record.practice = practice
        delete record.ghost
      }
      const routeId = route.meta.id
      const startM = outing?.startM ?? 0
      const distanceM = metricsBuffer.samples.at(-1)?.distanceM ?? 0
      const endM = finishedOuting ? outing.endM : Math.min(lapM, startM + distanceM)
      const save = async () => {
        if (routeId && !practice && !WorkoutStore.getState().workout && endM > startM) {
          try {
            const fingerprint = await progressFingerprint(route.points)
            record.routeProgress = { routeId, fingerprint, lengthM: lapM, startM, endM }
          } catch (error) {
            toast(`Could not save your position on the route: ${bridgeError(error)}`, 'error')
          }
        }
        await HistoryStore.getState().save(record)
        setSavedProgress(record.routeProgress ?? null)
        await clearRideSnapshot()
      }
      void save().catch((e) => toast(`Could not save the ride to your history: ${bridgeError(e)}`, 'error'))
    } else void clearRideSnapshot()
    // On a friends server, a full lap goes to the route's leaderboard (kept if it is your fastest).
    if (record?.ghost && ghostLapTimeS(record.ghost) !== null && bridge) {
      const trace = record.ghost
      void FriendsStore.getState().load()
        .then(() => FriendsStore.getState().status?.joined
          ? bridge!.friendsSubmit(routeKey(route.points), { routeName: route.name, startedAt: record.startedAt, trace }).then(setShared)
          : undefined)
        .catch((e) => toast(`Could not share the lap with your friends: ${bridgeError(e)}`, 'error'))
    }
  }, [])

  const onUploaded = (id: string) => {
    setActivityId(id)
    const ride = rideId(metricsBuffer.samples)
    if (ride) HistoryStore.getState().linkStrava(ride, id).catch(() => {}) // no-op for demo rides (not in history)
  }
  const maxCurve = Math.max(1, ...s.powerCurve.map((p) => p.watts ?? 0))
  // The FTP the ride was ridden at: applying a new one below doesn't change this ride's numbers.
  const [rideFtpW] = useState(() => SettingsStore.getState().ftpW)
  const stress = trainingStress(s, rideFtpW)
  const ftpUp = useMemo(() => (rampTest === undefined ? ftpSuggestion(s, rideFtpW) : null), [])
  const next = useMemo(() => {
    const { workout, adjustments } = WorkoutStore.getState()
    return training && workout ? nextTime(training, workout, finalIntensity(adjustments), SettingsStore.getState().ergMode) : null
  }, [])

  return (
    <div className="screen summary">
      <AppHeader />
      <main className="summary-main">
        <h1>Ride complete</h1>
        <p className="muted">
          {training ? `${training.name} on ${routeName}` : routeName}
          {isDemo && hasData ? ' · Demo ride, not saved to your history' : ''}
          {!isDemo && hasData && !kept ? ` · Shorter than ${Math.ceil(minDistanceM)} m, a test ride: not saved to your history` : ''}
        </p>

        {outing && (
          <section className="summary-card">
            <div>
              <h3>{finishedOuting ? (outing.bend ? `Reached Bend ${outing.bend}` : 'Reached your planned finish') : 'Ended before the planned finish'}</h3>
              <p>{fmtDistance(outing.startM, u).toFixed(2)}–{fmtDistance(savedProgress?.endM ?? Math.min(outing.endM, outing.startM + s.distanceM), u).toFixed(2)} {distanceUnit(u)}</p>
            </div>
          </section>
        )}
        {savedProgress && savedProgress.endM < savedProgress.lengthM && (
          <section className="summary-card">
            <div>
              <h3>Continue this route later</h3>
              <p>Saved at {fmtDistance(savedProgress.endM, u).toFixed(2)} {distanceUnit(u)}.</p>
            </div>
            <Link className="secondary-button" to={`/?route=${encodeURIComponent(savedProgress.routeId)}`}>View route</Link>
          </section>
        )}
        {practice && (
          <section className="summary-card">
            <div>
              <h3>Section practice</h3>
              <p>{fmtDistance(practice.section.startM, u).toFixed(2)}–{fmtDistance(practice.section.endM, u).toFixed(2)} {distanceUnit(u)}
                {' · '}{practice.timeS === null ? 'Ended before the finish' : fmtDuration(practice.timeS)}
                {practice.entrySpeedMs !== null && ` · Entry ${fmtSpeed(practice.entrySpeedMs, u).toFixed(1)} ${speedUnit(u)}`}
              </p>
            </div>
            <button className="secondary-button" onClick={() => navigate('/ride', { replace: true })}>Ride this section again</button>
          </section>
        )}
        <div className="stat-grid">
          <Stat label="Moving time" value={fmtDuration(s.movingTimeS)} />
          <Stat label="Distance" value={fmtDistance(s.distanceM, u).toFixed(2)} unit={distanceUnit(u)} />
          <Stat label="Elevation gain" value={Math.round(fmtElevation(s.elevationGainM, u)).toString()} unit={elevationUnit(u)} />
          <Stat label="Avg speed" value={fmtSpeed(s.avgSpeedKmh / 3.6, u).toFixed(1)} unit={speedUnit(u)} />
          <Stat label="Avg power" value={String(s.avgPower)} unit="W" sub={`max ${s.maxPower} W`} />
          <Stat label="Normalized power" value={String(s.normalizedPower)} unit="W" />
          {stress && <Stat label="Training stress" value={String(stress.tss)} unit="TSS" sub={`IF ${stress.intensityFactor.toFixed(2)} at FTP ${rideFtpW} W`} />}
          <Stat label="Heart rate" value={s.avgHeartRate ? String(s.avgHeartRate) : '--'} unit="bpm" sub={s.maxHeartRate ? `max ${s.maxHeartRate}` : 'no sensor'} />
          <Stat label="Cadence" value={s.avgCadence ? String(s.avgCadence) : '--'} unit="rpm" sub={s.maxCadence ? `max ${s.maxCadence}` : undefined} />
          <Stat label="Calories" value={String(s.calories ?? 0)} unit="kcal" sub="estimated from your power" />
        </div>

        {shared && (
          <section className="summary-card">
            <div>
              <h3>Friends leaderboard: {ordinal(shared.rank)} of {shared.of}</h3>
              <p className="muted">
                {shared.kept
                  ? `Your lap of ${fmtDuration(shared.lapS)} is now your ghost on ${routeName} for your friends to race.`
                  : `Lap ${fmtDuration(shared.lapS)}. Your best on ${routeName} stays ${fmtDuration(shared.bestS)}.`}
              </p>
            </div>
          </section>
        )}

        {rampTest && <FtpResult bestMinuteW={rampTest.bestMinuteW} ftpW={rampTest.ftpW} isDemo={isDemo} />}
        {rampTest === null && hasData && (
          <section className="summary-card">
            <div>
              <h3>No FTP from this test</h3>
              <p className="muted">The test needs at least a minute of riding to estimate your FTP. Ride the ramp until you can't hold the target.</p>
            </div>
          </section>
        )}

        {ftpUp && !isDemo && <FtpSuggestionCard best20W={ftpUp.best20W} ftpW={ftpUp.ftpW} rideFtpW={rideFtpW} />}

        {training && (
          <section className="training-result">
            <h2>{training.name}</h2>
            <p className={`muted ${training.completed ? 'training-done' : ''}`}>{trainingStatus(training)}</p>
            <TrainingResultTable result={training} />
          </section>
        )}
        {training && next && !isDemo && <NextTimeCard trainingId={training.id} name={training.name} next={next} />}


        {segmentResults.length > 0 && <SegmentResults results={segmentResults} />}

        {settings.maxHrBpm > 0 && s.avgHeartRate > 0 && <HrZones samples={metricsBuffer.samples} maxHr={settings.maxHrBpm} />}

        {metricsBuffer.pacing && <PacingResultCard result={metricsBuffer.pacing} />}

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

        {hasData && isDemo && (
          <section className="summary-card">
            <div><h3>Demo export</h3><p className="muted">FIT file with simulated ride data.</p></div>
            <button className="secondary-button" onClick={() => void saveFitFile(`demo-${routeName}`, settings.riderMassKg)}>Save demo FIT file</button>
          </section>
        )}
        {hasData && !isDemo && (
          <StravaCard
            activityId={activityId}
            onUpload={() => setAskStrava(true)}
            onSaveFit={() => void saveFitFile(routeName, settings.riderMassKg)}
          />
        )}
        {hasData && canRenderFlyover() && <FlyoverCard routeName={routeName} activityId={activityId} />}
        {hasData && <ScreenshotsCard routeName={routeName} activityId={activityId} />}

        <div className="summary-actions">
          <button className="primary-button big" onClick={() => navigate('/')}>Done</button>
          {kept && <Link className="secondary-button big" to="/history">View in history</Link>}
        </div>
        {!hasData && <p className="muted">The ride ended before you started pedalling, so there is nothing to show.</p>}
      </main>
      {askStrava && hasData && !isDemo && (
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
      <p className="muted">Timed in Switchback on moving time. Strava doesn't match segments on indoor rides, so these times stay in Switchback.</p>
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

type FlyoverState =
  | { step: 'idle' }
  | { step: 'rendering'; done: number }
  | { step: 'ready'; bytes: Uint8Array; savedPath: string | null }
  | { step: 'failed'; message: string }

/**
 * The 15 s portrait flyover video, made only when asked (it takes a minute of GPU time).
 * Strava's API takes activity files only, so the athlete adds the video to the activity in Strava.
 */
function FlyoverCard({ routeName, activityId }: { routeName: string; activityId: string | null }) {
  const [state, setState] = useState<FlyoverState>({ step: 'idle' })
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])

  const save = async (bytes: Uint8Array) => {
    const stamp = new Date(metricsBuffer.samples[0].timestampS * 1000).toISOString().slice(0, 10)
    const name = `switchback-${routeName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${stamp}.mp4`
    if (bridge) {
      try {
        const savedPath = await bridge.saveVideo(bytes, name)
        setState({ step: 'ready', bytes, savedPath })
      } catch (e) {
        toast(`Could not save the video: ${bridgeError(e)}`, 'error')
        setState({ step: 'ready', bytes, savedPath: null })
      }
    } else {
      const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'video/mp4' }))
      Object.assign(document.createElement('a'), { href: url, download: name }).click()
      URL.revokeObjectURL(url)
      setState({ step: 'ready', bytes, savedPath: name })
    }
  }

  const create = async () => {
    const ctl = new AbortController()
    abort.current = ctl
    setState({ step: 'rendering', done: 0 })
    try {
      const route = RouteStore.getState()
      const bytes = await renderFlyover(
        {
          samples: metricsBuffer.samples,
          route: { name: route.name, points: route.points, meta: route.meta },
          units: SettingsStore.getState().units,
          liveWorld: SettingsStore.getState().liveWorld,
        },
        (done) => setState({ step: 'rendering', done }),
        ctl.signal,
      )
      await save(bytes)
    } catch (e) {
      if (ctl.signal.aborted) setState({ step: 'idle' })
      else setState({ step: 'failed', message: (e as Error).message ?? String(e) })
    } finally {
      abort.current = null
    }
  }

  return (
    <section className="summary-card">
      <div className="flyover-text">
        <h3>Flyover video</h3>
        {state.step === 'idle' && <p className="muted">A 15 second portrait video flying along your ride, with your numbers. Made on this computer in under a minute.</p>}
        {state.step === 'rendering' && (
          <>
            <p className="muted">Rendering frame by frame… {Math.round(state.done * 100)} %</p>
            <div className="progress flyover-progress"><span style={{ width: `${state.done * 100}%` }} /></div>
          </>
        )}
        {state.step === 'ready' && (
          <p className="muted">
            {state.savedPath ? `Saved to ${state.savedPath}. ` : 'Not saved yet. '}
            Strava doesn't take videos through its API, so add it yourself: open the activity in the Strava app, edit it and add the video.
          </p>
        )}
        {state.step === 'failed' && <p className="muted">Could not make the video: {state.message}</p>}
      </div>
      <div className="summary-card-actions">
        {(state.step === 'idle' || state.step === 'failed') && (
          <button className="primary-button" onClick={() => void create()}>{state.step === 'failed' ? 'Try again' : 'Create video'}</button>
        )}
        {state.step === 'rendering' && <button className="ghost-button" onClick={() => abort.current?.abort()}>Cancel</button>}
        {state.step === 'ready' && (
          <>
            {!state.savedPath && <button className="primary-button" onClick={() => void save(state.bytes)}>Save video</button>}
            {state.savedPath && bridge && <button className="ghost-button" onClick={() => void bridge!.revealFile(state.savedPath!)}>Show in Finder</button>}
            {activityId && bridge && <button className="primary-button" onClick={() => void bridge!.openStravaActivity(activityId)}>Open on Strava ↗</button>}
          </>
        )}
      </div>
    </section>
  )
}

/**
 * The screenshots taken during the ride (see screenshots.ts). Strava's API takes no photos, so
 * the athlete saves them and adds them to the activity in Strava.
 */
function ScreenshotsCard({ routeName, activityId }: { routeName: string; activityId: string | null }) {
  const shots = ScreenshotStore((st) => st.shots)
  const [savedPath, setSavedPath] = useState<string | null>(null)
  if (!shots.length || !bridge) return null

  const save = async () => {
    const stamp = new Date(metricsBuffer.samples[0].timestampS * 1000).toISOString().slice(0, 10)
    const base = `switchback-${routeName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${stamp}`
    try {
      const first = await bridge!.saveScreenshots(shots.map((s) => s.jpeg), base)
      if (first) setSavedPath(first)
    } catch (e) {
      toast(`Could not save the screenshots: ${bridgeError(e)}`, 'error')
    }
  }

  return (
    <section className="summary-card stacked">
      <div className="flyover-text">
        <h3>Screenshots</h3>
        <div className="screenshot-strip">
          {shots.map((s) => <img key={s.id} src={s.url} alt={`Ride at ${fmtDuration(s.atS)}`} />)}
        </div>
        <p className="muted">
          {savedPath ? `Saved to ${savedPath.replace(/[/\\][^/\\]*$/, '')}. ` : `${shots.length} from your ride. `}
          Strava doesn't take photos through its API, so add them yourself: open the activity on Strava, edit it and add the photos.
        </p>
      </div>
      <div className="summary-card-actions">
        {savedPath
          ? <button className="ghost-button" onClick={() => void bridge!.revealFile(savedPath)}>Show in Finder</button>
          : <button className={activityId ? 'secondary-button' : 'primary-button'} onClick={() => void save()}>Save screenshots</button>}
        {activityId && <button className="primary-button" onClick={() => void bridge!.openStravaActivity(activityId)}>Open on Strava ↗</button>}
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
      {!isDemo && <div className="summary-card-actions"><ApplyFtpButton ftpW={ftpW} /></div>}
    </section>
  )
}

/** The ride's best 20 minutes point to a higher FTP than the one set. */
function FtpSuggestionCard({ best20W, ftpW, rideFtpW }: { best20W: number; ftpW: number; rideFtpW: number }) {
  return (
    <section className="summary-card ftp-result">
      <div>
        <h3>Your FTP looks low</h3>
        <p className="muted">
          You averaged {best20W} W for 20 minutes. 95 % of that, {ftpW} W, is above your FTP of {rideFtpW} W.
          Raising it makes training targets and zones fit you again.
        </p>
      </div>
      <div className="summary-card-actions">
        <ApplyFtpButton ftpW={ftpW} />
      </div>
    </section>
  )
}

const NEXT_LABEL: Record<NextStep, string> = { easier: 'Easier', same: 'Same', harder: 'Harder' }

/** How hard to make this training next time: a suggestion from the efforts, the rider's choice. */
function NextTimeCard({ trainingId, name, next }: { trainingId: string; name: string; next: NonNullable<ReturnType<typeof nextTime>> }) {
  const saved = SettingsStore((st) => st.trainingIntensity?.[trainingId])
  const [chosen, setChosen] = useState<NextStep | null>(null)
  const pct = (v: number) => `${Math.round(v * 100)} %`
  const choose = (step: NextStep) => {
    const v = next.options[step]
    const all = { ...SettingsStore.getState().trainingIntensity }
    if (v === 1) delete all[trainingId]
    else all[trainingId] = v
    SettingsStore.getState().update({ trainingIntensity: all })
    setChosen(step)
  }
  const held = `You held ${next.held} of ${next.counted} effort${next.counted === 1 ? '' : 's'} at or near the target.`
  const advice = next.suggest === 'harder' ? 'Ready for a step up?'
    : next.suggest === 'easier' ? 'A step down would let you finish every effort.'
    : SettingsStore.getState().ergMode && next.held === next.counted ? 'ERG held the targets for you, so only you know how hard it felt.'
    : 'Keep it here until every effort feels in control.'
  return (
    <section className="summary-card next-time">
      <div>
        <h3>Next time: {name}</h3>
        <p className="muted">
          {chosen
            ? `Your next ${name} starts at ${pct(saved ?? 1)} of its targets. The − and + keys still change it during the ride.`
            : `${held} ${advice}`}
        </p>
      </div>
      {!chosen && (
        <div className="summary-card-actions">
          {(['easier', 'same', 'harder'] as const).map((step) => (
            <button key={step} className={step === next.suggest ? 'primary-button' : 'ghost-button'} onClick={() => choose(step)}>
              {NEXT_LABEL[step]} · {pct(next.options[step])}
            </button>
          ))}
        </div>
      )}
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

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
