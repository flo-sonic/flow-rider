import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { bridge, bridgeError, type LeaderboardEntry, type SharedGhost } from '../bridge'
import { FriendsStore } from '../friends/FriendsStore'
import type { Pacer } from '../ride/PacerStore'
import { isGhostTrace, routeKey } from '../ride/ghost'
import type { RideRecord } from '../ride/history'
import type { RoutePoint } from '../route/RouteBuilder'
import { fmtDuration } from '../settings/SettingsStore'

/** Rides already offered to the server in this session (it keeps only each rider's fastest lap). */
const offered = new Set<string>()

/** A leaderboard row as the app needs it: the server is chosen by the rider, so its answers are checked. */
const isEntry = (e: unknown): e is LeaderboardEntry => {
  const x = e as LeaderboardEntry
  return !!x && typeof x.riderId === 'string' && typeof x.name === 'string' && Number.isFinite(x.lapS) &&
    Number.isFinite(x.startedAt) && typeof x.me === 'boolean'
}

/**
 * The friends leaderboard for a route, and the ghost of the chosen rider to race. Before
 * loading it, offers the rider's own fastest local lap, so rides from before joining count too.
 */
export function useFriendsLeaderboard(
  route: { name: string; points: RoutePoint[] }, myBest: RideRecord | null, active: boolean,
): { pacer: Pacer | null; element: JSX.Element } {
  const status = FriendsStore((s) => s.status)
  const key = useMemo(() => routeKey(route.points), [route.points])
  const [entries, setEntries] = useState<LeaderboardEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [riderId, setRiderId] = useState<string | null>(null)
  const [ghost, setGhost] = useState<(SharedGhost & { riderId: string }) | null>(null)
  const joined = !!status?.joined

  useEffect(() => { void FriendsStore.getState().load() }, [])
  useEffect(() => {
    setEntries(null)
    setRiderId(null)
    setGhost(null)
    setError(null)
    if (!active || !joined || !bridge) return
    let cancelled = false
    void (async () => {
      if (myBest?.ghost && !offered.has(`${key}/${myBest.id}`)) {
        await bridge.friendsSubmit(key, { routeName: route.name, startedAt: myBest.startedAt, trace: myBest.ghost }).catch(() => {})
        offered.add(`${key}/${myBest.id}`)
      }
      const list = await bridge.friendsLeaderboard(key)
      if (!Array.isArray(list)) throw new Error('The friends server sent a leaderboard the app can\'t read')
      if (!cancelled) setEntries(list.filter(isEntry))
    })().catch((e) => { if (!cancelled) setError(bridgeError(e)) })
    return () => { cancelled = true }
  }, [active, joined, key, myBest?.id])

  const selected = entries?.find((e) => e.riderId === riderId) ?? entries?.[0] ?? null
  useEffect(() => {
    if (!selected || !bridge || ghost?.riderId === selected.riderId) return
    let cancelled = false
    bridge.friendsGhost(key, selected.riderId).then(
      (g) => {
        if (cancelled) return
        if (typeof g?.name === 'string' && isGhostTrace(g.trace)) setGhost({ ...g, riderId: selected.riderId })
        else setError('The friends server sent a ghost the app can\'t race')
      },
      (e) => { if (!cancelled) setError(bridgeError(e)) },
    )
    return () => { cancelled = true }
  }, [key, selected?.riderId])

  const pacer: Pacer | null = selected && ghost?.riderId === selected.riderId
    ? { kind: 'ghost', label: selected.me ? 'your best' : ghost.name, trace: ghost.trace }
    : null

  const date = (unixS: number) => new Date(unixS * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
  let element: JSX.Element
  if (!status) element = <p className="preview-note">The friends leaderboard needs the desktop app.</p>
  else if (!joined) element = <p className="preview-note">Race your friends' fastest laps: <Link to="/settings">join a friends server in Settings</Link>.</p>
  else if (error) element = <p className="error-text">{error}</p>
  else if (!entries) element = <p className="preview-note">Loading the leaderboard…</p>
  else if (!entries.length) element = <p className="preview-note">Nobody has a full lap of {route.name} yet. Finish one and you top the board.</p>
  else {
    element = (
      <>
        <ol className="leaderboard" role="radiogroup" aria-label="Ghost to race">
          {entries.map((e, i) => (
            <li key={e.riderId}>
              <button role="radio" aria-checked={e === selected} className={`${e === selected ? 'active' : ''} ${e.me ? 'me' : ''}`}
                onClick={() => setRiderId(e.riderId)}>
                <span className="lb-rank">{i + 1}</span>
                <span className="lb-name">{e.me ? `${e.name} (you)` : e.name}</span>
                <span className="lb-date">{date(e.startedAt)}</span>
                <span className="lb-time">{fmtDuration(e.lapS)}</span>
              </button>
            </li>
          ))}
        </ol>
        <p className="preview-note">Fastest lap per rider. Pick one to race their ghost; your fastest lap is shared after each ride.</p>
      </>
    )
  }
  return { pacer, element }
}
