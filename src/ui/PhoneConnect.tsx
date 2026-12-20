import { useState } from 'react'
import { PhoneStore } from '../companion/PhoneStore'
import { FriendsStore } from '../friends/FriendsStore'

export default function PhoneConnect() {
  const account = FriendsStore((s) => s.status)
  const { enabled, pair, includeRoutes, syncedAt, busy, syncing, error, makePair, setIncludeRoutes, disable, sync } = PhoneStore()
  const [copied, setCopied] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [pairNotice, setPairNotice] = useState('')
  if (!account?.joined) return <p className="muted">Join the friends server above to connect your phone.</p>
  const link = pair ? `${pair.server}/#history?code=${encodeURIComponent(pair.code)}` : ''

  const copy = async (kind: 'link' | 'code', value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(kind)
    } catch {
      setPairNotice('Select the code to copy it, then enter it on your phone.')
    }
  }

  return (
    <div className="phone-connect">
      <p className="muted">Sync route names, ride summaries and workout results to your private phone history. To pair, open the link on your phone or enter the one-time code on its History tab.</p>
      <div className="summary-card-actions">
        <button className="primary-button" disabled={busy} onClick={() => { setCopied(''); setPairNotice(''); setConfirm(false); void makePair() }}>
          {enabled ? 'Create a new pairing code' : 'Enable sync and pair phone'}
        </button>
        {enabled && <button className="secondary-button" disabled={busy || syncing} onClick={sync}>Sync now</button>}
      </div>
      {pair && (
        <div className="phone-pair">
          <label className="field">
            <span>Pairing code · expires at {new Date(pair.expiresAt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
            <input readOnly value={pair.code} onFocus={(event) => event.currentTarget.select()} />
          </label>
          <div className="summary-card-actions">
            <button className="secondary-button" onClick={() => void copy('code', pair.code)}>{copied === 'code' ? 'Code copied' : 'Copy code'}</button>
            <button className="secondary-button" onClick={() => void copy('link', link)}>{copied === 'link' ? 'Link copied' : 'Copy pairing link'}</button>
          </div>
          <small className="muted">{pairNotice || `Open ${pair.server} on your phone. Pairing again signs out the previous phone.`}</small>
        </div>
      )}
      {enabled && (
        <>
          <label className="erg-toggle">
            <input type="checkbox" checked={includeRoutes} disabled={busy} onChange={(e) => void setIncludeRoutes(e.target.checked)} />
            <span>Include my imported routes <small>Shares route names, elevation profiles and distance with the paired phone.</small></span>
          </label>
          <p className="muted" role="status">{syncing ? 'Syncing history…' : syncedAt ? `Last synced ${new Date(syncedAt * 1000).toLocaleString()}` : 'Waiting for first sync'}</p>
          {confirm ? (
            <div className="summary-card-actions">
              <button className="ghost-button" onClick={() => setConfirm(false)} disabled={busy}>Cancel</button>
              <button className="secondary-button" disabled={busy} onClick={() => void disable()}>Stop sync and remove phone history</button>
            </div>
          ) : <button className="ghost-button" onClick={() => setConfirm(true)}>Stop syncing</button>}
        </>
      )}
      {error && <p className="error-text" role="alert">{error}</p>}
    </div>
  )
}
