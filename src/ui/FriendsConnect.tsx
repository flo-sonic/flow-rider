import { useEffect, useState } from 'react'
import { FriendsStore } from '../friends/FriendsStore'

/** Join or leave a friends server: shared ghosts and a leaderboard per route. */
export default function FriendsConnect() {
  const { status, busy, error, load, join, leave } = FriendsStore()
  const [server, setServer] = useState('')
  const [name, setName] = useState('')
  const [invite, setInvite] = useState('')

  useEffect(() => {
    void load()
  }, [load])
  useEffect(() => {
    if (status?.server) setServer(status.server)
  }, [status?.server])

  if (!status) return <p className="muted">The friends leaderboard needs the desktop app.</p>

  if (status.joined) {
    return (
      <>
        <div className="strava-connected">
          <span className="dot" />
          <span>Riding as {status.name} on {new URL(status.server).host}</span>
          <button className="ghost-button" disabled={busy} onClick={() => void leave()}>Leave</button>
        </div>
        <small className="muted">Leaving deletes your name, ghosts and synced phone history from the server.</small>
        {error && <p className="error-text">{error}</p>}
      </>
    )
  }

  return (
    <form className="strava-form" onSubmit={(e) => { e.preventDefault(); void join(server, name, invite) }}>
      <p className="muted">
        Ask the friend who runs the server for its address and invite code. Once you join, your fastest lap of each
        route is shared with everyone on that server: your name, the lap time, the date and your distance over time.
        No power, heart rate or location.
      </p>
      <div className="strava-fields">
        <label className="field">
          <span>Server</span>
          <input autoComplete="off" value={server} onChange={(e) => setServer(e.target.value)} placeholder="https://switchback.example.com" />
        </label>
        <label className="field">
          <span>Your name</span>
          <input autoComplete="off" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="Shown on the leaderboard" />
        </label>
        <label className="field">
          <span>Invite code</span>
          <input type="password" autoComplete="off" value={invite} onChange={(e) => setInvite(e.target.value)} />
        </label>
      </div>
      {error && <p className="error-text">{error}</p>}
      <button className="primary-button" type="submit" disabled={busy || !server || !name.trim() || !invite}>
        {busy ? 'Joining…' : 'Join'}
      </button>
    </form>
  )
}
