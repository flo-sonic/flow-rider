import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { PhoneRide, PhoneRoute, PhoneSnapshot } from '../../src/companion/model'
import { loadSeriesFromStress } from '../../src/ride/load'
import { weeklyProgress } from '../../src/ride/weeklyGoal'
import { fmtDuration } from '../../src/settings/format'
import HistoryContent from '../../src/ui/HistoryContent'
import HistoryRideRow from '../../src/ui/HistoryRideRow'
import TrainingResultTable, { trainingStatus } from '../../src/ui/TrainingResultTable'
import { WeeklyGoalProgress } from '../../src/ui/WeeklyGoalProgress'
import type { Workout } from '../../src/workout/workouts'
import './styles.css'
import './history.css'

type Route = PhoneRoute & {
  photo?: { src: string; srcSet: string }
  hairpins?: number
  checkpoints?: { label: string; distanceM: number }[]
}
type Catalogue = { routes: Route[]; workouts: Workout[] }
type HistoryData = { snapshot: PhoneSnapshot | null; syncedAt: number | null }
type Units = PhoneSnapshot['units']

const DEMO = 'https://flo-sonic.github.io/flow-rider/'
const TABS = ['routes', 'training', 'history'] as const
const TABS_LABELS = { routes: 'Routes', training: 'Training', history: 'History' }
const EMPTY: Catalogue = { routes: [], workouts: [] }
function readLocation() {
  const [screen, id = ''] = location.hash.slice(1).split('?')[0].split('/')
  try { return [screen, decodeURIComponent(id)] }
  catch { return [screen, ''] }
}
const distance = (m: number, units: Units, digits = 1) =>
  `${(m / (units === 'imperial' ? 1609.344 : 1000)).toFixed(digits)} ${units === 'imperial' ? 'mi' : 'km'}`
const elevation = (m: number, units: Units) => units === 'imperial' ? `${Math.round(m / 0.3048)} ft` : `${Math.round(m)} m`
const duration = (s: number) => {
  const t = Math.max(0, Math.round(s))
  const hours = Math.floor(t / 3600)
  const minutes = Math.floor((t % 3600) / 60)
  return `${hours ? hours + ':' + String(minutes).padStart(2, '0') : minutes}:${String(t % 60).padStart(2, '0')}`
}
const minutes = (workout: Workout) => Math.round(workout.steps.reduce((sum, step) => sum + step.durationS, 0) / 60)
const localDate = (seconds: number) => new Date(seconds * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const optional = (n: number | null, format: (n: number) => string) => n === null ? '—' : format(n)
const watts = (n: number) => `${Math.round(n)} W`
const matches = (query: string, ...words: string[]) =>
  words.join(' ').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().includes(query.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim())

class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...options, signal: AbortSignal.timeout(10_000) })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new ApiError(response.status, body?.error ?? 'Switchback could not load this page. Try again.')
  }
  return response.status === 204 ? undefined as T : response.json()
}

// Carry the pairing code in the URL fragment so normal link requests and previews have no code.
const initialCode = new URLSearchParams(location.hash.split('?')[1]).get('code') ?? ''
if (initialCode) history.replaceState(null, '', '#history')

function App() {
  const [[screen, id], setLocation] = useState(readLocation)
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null)
  const [catalogueError, setCatalogueError] = useState('')
  const [phone, setPhone] = useState<HistoryData | null>(null)
  const [phoneState, setPhoneState] = useState<'loading' | 'guest' | 'paired' | 'error'>('loading')
  const [phoneError, setPhoneError] = useState('')
  const [code, setCode] = useState(initialCode)
  const [busy, setBusy] = useState(false)
  const phoneRequest = useRef(0)
  const tab = TABS.find((item) => item === screen) ?? 'routes'
  const units = phone?.snapshot?.units ?? 'metric'
  const catalog = catalogue ?? EMPTY
  const routes = [...catalog.routes, ...(phone?.snapshot?.routes ?? [])]

  const loadCatalogue = async () => {
    setCatalogueError('')
    try { setCatalogue(await request<Catalogue>('/catalogue.json')) }
    catch { setCatalogueError('Could not load the catalogue. Check your connection and try again.') }
  }

  const loadPhone = async () => {
    const requestId = ++phoneRequest.current
    try {
      const data = await request<HistoryData>('/v1/phone/history', { cache: 'no-store' })
      if (requestId !== phoneRequest.current) return
      setPhone(data)
      setPhoneState('paired')
    } catch (e) {
      if (requestId !== phoneRequest.current) return
      setPhone(null)
      setPhoneState(e instanceof ApiError && e.status === 401 ? 'guest' : 'error')
    }
  }

  useEffect(() => {
    void loadCatalogue()
    void loadPhone()
    const navigate = () => {
      setLocation(readLocation())
      window.scrollTo(0, 0)
    }
    const resume = () => { if (document.visibilityState === 'visible') void loadPhone() }
    window.addEventListener('hashchange', navigate)
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.removeEventListener('hashchange', navigate)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [])

  const pairPhone = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setPhoneError('')
    try {
      await request<void>('/v1/phone/pair', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: code.trim() }),
      })
      setCode('')
      await loadPhone()
    } catch (error) {
      setPhoneError((error as Error).message)
    } finally { setBusy(false) }
  }

  const signOut = async () => {
    if (busy) return
    setBusy(true)
    setPhoneError('')
    try {
      await request<void>('/v1/phone/session', { method: 'DELETE' })
      setPhone(null)
      phoneRequest.current++
      setPhoneState('guest')
    } catch (error) { setPhoneError((error as Error).message) }
    finally { setBusy(false) }
  }

  return (
    <div className={tab === 'history' ? 'phone-history-view' : undefined}
      data-theme={tab === 'history' ? phone?.snapshot?.theme ?? 'dark' : undefined}>
      <header className="top">
        <div className="shell top-inner">
          <a className="brand" href="#routes">
            <img src="/assets/switchback.svg" alt="" width="34" height="34" />
            <span>switch<span>back</span><small>Companion</small></span>
          </a>
          <a className="demo-link" href={DEMO}>Try 3D demo <span aria-hidden="true">↗</span></a>
        </div>
        <nav className="shell tabs" aria-label="Companion">
          {TABS.map((item) => <a key={item} href={`#${item}`} aria-current={tab === item ? 'page' : undefined}>
            {TABS_LABELS[item]}
          </a>)}
        </nav>
      </header>

      <main className="shell">
        {tab !== 'history' && !catalogue ? (
          <section className="notice" role="status">
            {catalogueError || 'Loading the Switchback catalogue…'}
            {catalogueError && <button className="button secondary" onClick={() => void loadCatalogue()}>Retry</button>}
          </section>
        ) : tab === 'routes' ? (
          id ? <RouteDetail route={routes.find((route) => route.id === id)} units={units}
            pending={phoneState === 'loading'} imported={!catalog.routes.some((route) => route.id === id)} />
            : <Routes routes={routes} units={units} />
        ) : tab === 'training' ? (
          id ? <WorkoutDetail workout={catalog.workouts.find((workout) => workout.id === id)} />
            : <Training workouts={catalog.workouts} />
        ) : phoneState === 'paired' && !code ? (
          <RideHistory data={phone!} units={units} id={id} busy={busy} error={phoneError}
            refresh={() => void loadPhone()} signOut={() => void signOut()} />
        ) : (
          <section className="pair-panel" aria-labelledby="history">
            <PageTitle id="history" title="Ride history">Your rides, workouts and checkpoint times from the Mac.</PageTitle>
            {phoneState === 'loading' && !code ? <p role="status">Checking your connection…</p> : (
              <form className="card pair-form" onSubmit={(e) => void pairPhone(e)}>
                <h2>Pair your phone</h2>
                <p>On your Mac, open Switchback → Settings → Phone companion. Create a pairing code and enter it here.</p>
                <label>Pairing code
                  <input value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="none" autoCorrect="off"
                    autoComplete="off" spellCheck={false} maxLength={24} placeholder="Code from your Mac" />
                </label>
                {phoneState === 'error' && <p className="error">Could not reach your history. <button type="button" className="text-button" onClick={() => void loadPhone()}>Retry</button></p>}
                {phoneError && <p className="error" role="alert">{phoneError}</p>}
                <button className="button" disabled={busy || !code.trim()}>{busy ? 'Pairing…' : 'Pair phone'}</button>
              </form>
            )}
          </section>
        )}
      </main>
      <footer className="shell footer"><a href={DEMO}>Switchback browser demo ↗</a></footer>
    </div>
  )
}

function PageTitle({ title, children, id }: { title: string; children?: ReactNode; id?: string }) {
  return <div className="page-title"><h1 id={id}>{title}</h1>{children && <p>{children}</p>}</div>
}

function ElevationChart({ values, large = false }: { values: number[]; large?: boolean }) {
  if (values.length < 2) return null
  const floor = Math.min(...values)
  const span = Math.max(15, Math.max(...values) - floor)
  const coordinates = values.map((value, i) => `${i * 320 / (values.length - 1)},${75 - (value - floor) * 65 / span}`).join(' ')
  return (
    <svg className={`profile ${large ? 'large' : ''}`} viewBox="0 0 320 82" preserveAspectRatio="none" role="img" aria-label="Elevation profile">
      <path d="M0 26H320 M0 50H320 M0 75H320" className="chart-grid" />
      <polygon points={`0,82 ${coordinates} 320,82`} className="profile-fill" />
      <polyline points={coordinates} className="profile-line" />
    </svg>
  )
}

function RouteStats({ route, units }: { route: Route; units: Units }) {
  return <div className="route-stats"><span>{distance(route.distanceM, units)}</span><span>{elevation(route.elevationGainM, units)} climbing</span></div>
}

function Routes({ routes, units }: { routes: Route[]; units: Units }) {
  const [query, setQuery] = useState('')
  const featured = routes.find((route) => route.id === 'alpe-dhuez')
  const found = routes.filter((route) => matches(query, route.name, route.subtitle))
  return (
    <>
      {featured && !query.trim() ? (
        <a className="hero" href="#routes/alpe-dhuez">
          {featured.photo && <img src={featured.photo.src} srcSet={featured.photo.srcSet}
            sizes="(max-width: 1032px) 92vw, 960px" alt="" width="1920" height="1080" fetchPriority="high" />}
          <div className="hero-body">
            <span className="eyebrow">Featured climb</span>
            <h1>{featured.name}</h1>
            <RouteStats route={featured} units={units} />
            <span className="hero-action">View the climb <span aria-hidden="true">↗</span></span>
          </div>
        </a>
      ) : <PageTitle title="Routes" />}
      <div className="list-heading">
        <h2>{query ? 'Matching routes' : 'All routes'}</h2>
        <label className="search"><span className="sr-only">Search routes</span>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search routes" />
        </label>
      </div>
      {found.length ? <div className="cards">
        {found.map((route) => <a className="card route-card" key={route.id} href={`#routes/${encodeURIComponent(route.id)}`}>
          {route.photo ? <img className="route-photo" src={route.photo.src} srcSet={route.photo.srcSet}
            sizes="(max-width: 530px) 92vw, (max-width: 830px) 44vw, 315px" alt="" width="1920" height="1080" loading="lazy" />
            : <ElevationChart values={route.profile} />}
          <div className="card-body">
            <h3>{route.name}</h3>
            <p>{route.subtitle}</p>
            <RouteStats route={route} units={units} />
          </div>
        </a>)}
      </div> : <p className="notice">No routes match your search.</p>}
    </>
  )
}

function RouteDetail({ route, units, imported, pending }: { route?: Route; units: Units; imported: boolean; pending: boolean }) {
  return (
    <article className="detail">
      <a className="back" href="#routes">← All routes</a>
      {!route ? <PageTitle title={pending ? 'Loading the route…' : 'Route unavailable'} /> : (
        <>
          <PageTitle title={route.name}>{route.subtitle}</PageTitle>
          {route.photo && <img className="detail-photo" src={route.photo.src} srcSet={route.photo.srcSet}
            sizes="(max-width: 825px) 92vw, 760px" alt="" width="1920" height="1080" />}
          <div className="card profile-card">
            <h2>Elevation profile</h2>
            <RouteStats route={route} units={units} />
            <ElevationChart values={route.profile} large />
            {route.hairpins && <p>{route.hairpins} numbered bends</p>}
          </div>
          {!!route.checkpoints?.length && <section className="card detail-card">
            <h2>Climb checkpoints</h2>
            <ul className="rows">{route.checkpoints.map((point) => <li key={point.distanceM}><span>{point.label}</span><b>{distance(point.distanceM, units, 2)}</b></li>)}</ul>
          </section>}
          {!imported && <a className="button" href={`${DEMO}#/?route=${encodeURIComponent(route.id)}`}>Try this route in the 3D demo ↗</a>}
        </>
      )}
    </article>
  )
}

function WorkoutChart({ workout }: { workout: Workout }) {
  const total = workout.steps.reduce((sum, step) => sum + step.durationS, 0)
  const peak = Math.min(1.8, Math.max(1, ...workout.steps.map((step) => Math.max(step.from, step.to))))
  let x = 0
  return (
    <svg className="workout-chart" viewBox="0 0 320 76" preserveAspectRatio="none" role="img" aria-label="Workout intensity by time">
      <path className="chart-grid" d="M0 25H320 M0 49H320 M0 74H320" />
      {workout.steps.map((step, i) => {
        const start = x
        x += 320 * step.durationS / total
        const height = (power: number) => 74 - Math.min(peak, power) * 66 / peak
        return <path className={`step step-${step.kind}`} key={i} d={`M${start},74 V${height(step.from)} L${x},${height(step.to)} V74 Z`} />
      })}
    </svg>
  )
}

function WorkoutDuration({ workout }: { workout: Workout }) {
  return <span>{workout.test ? '20–30 min · FTP test' : `${minutes(workout)} min`}</span>
}

function Training({ workouts }: { workouts: Workout[] }) {
  const [query, setQuery] = useState('')
  const [focus, setFocus] = useState('')
  const [length, setLength] = useState('')
  const goals = [...new Set(workouts.flatMap((w) => w.focus))].sort()
  const items = workouts.filter((w) => {
    const m = w.test ? 25 : minutes(w)
    return matches(query, w.name, ...w.focus) && (!focus || w.focus.includes(focus)) &&
      (!length || (length === 'short' ? m < 45 : length === 'medium' ? m >= 45 && m < 60 : m >= 60))
  })
  return (
    <>
      <PageTitle title="Training">Preview the intervals before you ride.</PageTitle>
      <div className="filters">
        <label>Search workouts<input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search workouts" /></label>
        <label>Goal<select value={focus} onChange={(e) => setFocus(e.target.value)}>
          <option value="">All goals</option>
          {goals.map((goal) => <option key={goal}>{goal}</option>)}
        </select></label>
        <label>Duration<select value={length} onChange={(e) => setLength(e.target.value)}>
          <option value="">Any duration</option><option value="short">Under 45 min</option>
          <option value="medium">45–59 min</option><option value="long">60 min or more</option>
        </select></label>
      </div>
      {items.length ? <div className="cards">
        {items.map((workout) => <a className="card workout-card" key={workout.id} href={`#training/${workout.id}`}>
          <WorkoutChart workout={workout} />
          <div className="card-body">
            <h2>{workout.name}</h2>
            <p>{workout.summary}</p>
            <div className="route-stats"><WorkoutDuration workout={workout} /><span>{workout.focus.join(' · ')}</span></div>
          </div>
        </a>)}
      </div> : <p className="notice">No workouts match these filters.</p>}
    </>
  )
}

function WorkoutDetail({ workout }: { workout?: Workout }) {
  const percent = (fraction: number) => Math.round(fraction * 100)
  return (
    <article className="detail">
      <a className="back" href="#training">← All training</a>
      {workout ? <>
        <PageTitle title={workout.name}>{workout.summary}</PageTitle>
        <div className="card detail-card">
          <h2>Workout profile</h2>
          <div className="route-stats"><WorkoutDuration workout={workout} /><span>{workout.focus.join(' · ')}</span></div>
          <WorkoutChart workout={workout} />
          <p>{workout.improves}</p>
        </div>
        <section className="card detail-card">
          <h2>Intervals</h2>
          <ul className="rows">{workout.steps.map((step, i) => <li key={i}>
            <span>{step.label}</span>
            <span>{duration(step.durationS)}</span>
            <b>{percent(step.from)}{step.from !== step.to && `–${percent(step.to)}`}% FTP</b>
          </li>)}</ul>
        </section>
        <a className="button" href={`${DEMO}#/?training=${encodeURIComponent(workout.id)}`}>Try this training in the 3D demo ↗</a>
      </> : <PageTitle title="Workout unavailable" />}
    </article>
  )
}

function Metric({ label, children }: { label: string; children: ReactNode }) {
  return <div className="metric"><span>{label}</span><strong>{children}</strong></div>
}

function RideHistory({ data, units, id, busy, error, refresh, signOut }: {
  data: HistoryData; units: Units; id: string; busy: boolean; error: string; refresh: () => void; signOut: () => void
}) {
  const [query, setQuery] = useState('')
  const rides = data.snapshot?.rides ?? []
  if (id) return <RideDetail ride={rides.find((ride) => ride.id === id)} units={units} />
  const nowMs = Date.now()
  const goal = data.snapshot?.weeklyGoal ?? null
  const timeline = rides.map((ride) => ({
    ...ride,
    summary: {
      movingTimeS: ride.movingTimeS, distanceM: ride.distanceM, elevationGainM: ride.elevationGainM,
      avgPower: ride.avgPowerW, normalizedPower: ride.normalizedPowerW,
    },
    ftpTest: ride.ftpW === null ? undefined : { ftpW: ride.ftpW, bestMinuteW: ride.ftpBestMinuteW },
  }))
  const load = loadSeriesFromStress(rides.flatMap((ride) =>
    ride.stress ? [{ startedAt: ride.startedAt, tss: ride.stress.tss }] : []), nowMs)

  return (
    <div className="history-main">
      <h1>Ride history</h1>
      <div className="sync-status">
        <span>{data.syncedAt ? <>Synced {localDate(data.syncedAt)} · <time>{new Date(data.syncedAt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></> : 'Waiting for first sync'}</span>
        <button className="ghost-button" disabled={busy} onClick={refresh}>Refresh</button>
        <button className="ghost-button" disabled={busy} onClick={signOut}>Sign out</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {goal ? <WeeklyGoalProgress goal={goal} units={units} progress={weeklyProgress(timeline, goal, nowMs)} /> : (
        <section className="weekly-goal" aria-labelledby="weekly-goal-title">
          <h2 id="weekly-goal-title">Weekly goal</h2>
          <div className="weekly-goal-empty"><p className="muted">{data.snapshot?.weeklyGoal === null
            ? 'Set a weekly goal in History on your Mac.'
            : 'Your weekly goal appears here after syncing from your Mac.'}</p></div>
        </section>
      )}
      {timeline.length ? (
        <HistoryContent rides={timeline} units={units} goal={goal} load={load} nowMs={nowMs} compact
          listControls={
            <label className="history-search">
              <span className="sr-only">Search rides</span>
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search rides" />
            </label>
          }
          filterRide={query.trim() ? (ride) => matches(query, ride.routeName, ride.training?.name ?? '') : undefined}
          renderRide={(ride) => <HistoryRideRow key={ride.id} ride={ride} units={units} stress={ride.stress} showHeartRate={false}
            href={`#history/${encodeURIComponent(ride.id)}`} />}
        />
      ) : <p className="notice">Saved rides appear here after Switchback syncs on your Mac.</p>}
    </div>
  )
}

function RideDetail({ ride, units }: { ride?: PhoneRide; units: Units }) {
  const training = ride?.training
  const efforts = training?.efforts.flatMap((effort) =>
    effort.durationS === null || effort.targetW === null || effort.avgPowerW === null ? [] : [{
      label: effort.label, durationS: effort.durationS, targetW: effort.targetW, avgPower: effort.avgPowerW, avgHeartRate: 0,
    }]) ?? []
  return <article className="detail">
    <a className="back" href="#history">← Ride history</a>
    {ride ? <>
      <PageTitle title={ride.routeName || 'Unnamed route'}>{localDate(ride.startedAt)}</PageTitle>
      <div className="card detail-card">
        <div className="metrics">
          <Metric label="Moving time">{optional(ride.movingTimeS, fmtDuration)}</Metric>
          <Metric label="Distance">{optional(ride.distanceM, (m) => distance(m, units))}</Metric>
          <Metric label="Climbing">{optional(ride.elevationGainM, (m) => elevation(m, units))}</Metric>
          <Metric label="Average power">{optional(ride.avgPowerW, watts)}</Metric>
          <Metric label="Normalized power">{optional(ride.normalizedPowerW, watts)}</Metric>
          {ride.bestLapS !== null && <Metric label="Lap time">{fmtDuration(ride.bestLapS)}</Metric>}
          {ride.ftpW !== null && <Metric label="FTP test">{watts(ride.ftpW)}</Metric>}
        </div>
      </div>
      {ride.practice && <section className="card detail-card">
        <h2>Section practice</h2>
        <p>{optional(ride.practice.startM, (m) => distance(m, units, 2))} to {optional(ride.practice.endM, (m) => distance(m, units, 2))}</p>
        <p>{ride.practice.timeS === null ? 'Ended before the finish' : `Timed section · ${fmtDuration(ride.practice.timeS)}`}</p>
      </section>}
      {ride.splits.length > 0 && <section className="card detail-card">
        <h2>Climb chapters</h2>
        <div className="chapter-table">
          <table>
            <thead><tr><th scope="col">Checkpoint</th><th scope="col">Split</th><th scope="col">Elapsed</th></tr></thead>
            <tbody>{ride.splits.map((split, index) => {
              const previousTime = index === 0 ? 0 : ride.splits[index - 1].elapsedS
              const elapsed = split.elapsedS
              const splitTime = elapsed === null || previousTime === null ? null : elapsed - previousTime
              return <tr key={index}><th scope="row">{split.label}</th><td>{optional(splitTime, fmtDuration)}</td>
                <td>{optional(elapsed, fmtDuration)}</td></tr>
            })}</tbody>
          </table>
        </div>
      </section>}
      {training && <section className="card detail-card">
        <h2>{training.name}</h2>
        <p>{training.ftpW === undefined ? (training.completed ? 'Completed' : 'Ended early') : trainingStatus({
          id: training.id ?? '', ftpW: training.ftpW, name: training.name, completed: training.completed, efforts,
        })}</p>
        <div className="history-scroll">
          <TrainingResultTable result={{ efforts }} showHeartRate={false} />
        </div>
      </section>}
      {ride.pacing && <section className="card detail-card">
        <h2>Pacing plan</h2>
        <div className="metrics">
          <Metric label="Estimated first lap">{optional(ride.pacing.expectedS, fmtDuration)}</Metric>
          <Metric label="Actual first lap">{optional(ride.pacing.actualS, fmtDuration)}</Metric>
        </div>
      </section>}
    </> : <PageTitle title="Ride unavailable" />}
  </article>
}

createRoot(document.getElementById('app')!).render(<App />)
