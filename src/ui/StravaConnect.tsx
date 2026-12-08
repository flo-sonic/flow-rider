import { useEffect, useState } from 'react'
import { StravaStore } from '../strava/StravaStore'

/**
 * Connect / disconnect Strava. Switchback signs in with the athlete's own Strava API
 * application (client ID + secret from strava.com/settings/api) through Strava's OAuth
 * consent page in the browser.
 */
export default function StravaConnect() {
  const { status, connecting, error, load, connect, disconnect } = StravaStore()
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')

  useEffect(() => {
    void load()
  }, [load])
  useEffect(() => {
    if (status?.clientId) setClientId(status.clientId)
  }, [status?.clientId])

  if (!status) return <p className="muted">Strava needs the desktop app.</p>

  if (status.connected) {
    return (
      <div className="strava-connected">
        <span className="dot" />
        <span>Connected{status.athlete ? ` as ${status.athlete}` : ''}</span>
        <button className="ghost-button" onClick={() => void disconnect()}>Disconnect</button>
      </div>
    )
  }

  return (
    <form
      className="strava-form"
      onSubmit={(e) => {
        e.preventDefault()
        void connect(clientId, clientSecret)
      }}
    >
      <p className="muted">
        Create an API application at <code>strava.com/settings/api</code> (any name and website,
        callback domain <code>localhost</code>), then enter its Client ID and Client Secret. Strava
        asks you to approve uploads in your browser.
      </p>
      <div className="strava-fields">
        <label className="field">
          <span>Client ID</span>
          <input inputMode="numeric" autoComplete="off" value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="12345" />
        </label>
        <label className="field">
          <span>Client Secret</span>
          <input type="password" autoComplete="off" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)}
            placeholder={status.configured ? 'Saved' : ''} />
        </label>
      </div>
      {error && <p className="error-text">{error}</p>}
      <button className="primary-button" type="submit" disabled={connecting || !clientId || (!clientSecret && !status.configured)}>
        {connecting ? 'Waiting for Strava in your browser…' : 'Connect Strava'}
      </button>
    </form>
  )
}
