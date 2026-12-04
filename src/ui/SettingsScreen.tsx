import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CDA_PRESETS, SettingsStore, type CdaPreset } from '../settings/SettingsStore'
import { diagnosticsReport } from '../support/diagnostics'
import AppHeader from './AppHeader'
import StravaConnect from './StravaConnect'
import { toast } from './toast'

const CDA_LABEL: Record<CdaPreset, string> = { upright: 'Upright', hoods: 'Hoods', drops: 'Drops', tt: 'Time trial' }

// Free-text numeric input: typing is unrestricted; the value is parsed and
// clamped on blur/Enter. Invalid input reverts to the last saved value.
// With `optional`, 0 means "not set": shown empty, and clearing the field commits 0.
function NumberInput({ value, min, max, onCommit, optional, placeholder }: {
  value: number; min: number; max: number; onCommit: (n: number) => void; optional?: boolean; placeholder?: string
}) {
  const shown = (v: number) => (optional && v === 0 ? '' : String(v))
  const [draft, setDraft] = useState(shown(value))
  useEffect(() => setDraft(shown(value)), [value])
  const commit = () => {
    const n = Number(draft.trim().replace(',', '.'))
    if (optional && draft.trim() === '') return value !== 0 && onCommit(0)
    if (draft.trim() === '' || !Number.isFinite(n)) return setDraft(shown(value))
    const clamped = Math.max(min, Math.min(max, n))
    setDraft(String(clamped))
    if (clamped !== value) onCommit(clamped)
  }
  return (
    <input type="text" inputMode="decimal" value={draft} placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
  )
}

export default function SettingsScreen() {
  const s = SettingsStore()

  return (
    <div className="screen settings">
      <AppHeader />
      <main className="settings-main">
        <h1>Settings</h1>
        <p className="muted">Used by the speed model. Saved automatically.</p>
        <label className="field">
          <span>Rider weight (kg)</span>
          <NumberInput value={s.riderMassKg} min={30} max={200} onCommit={(n) => s.update({ riderMassKg: n })} />
        </label>
        <label className="field">
          <span>Bike weight (kg)</span>
          <NumberInput value={s.bikeMassKg} min={4} max={30} onCommit={(n) => s.update({ bikeMassKg: n })} />
        </label>
        <label className="field">
          <span>FTP (W)</span>
          <NumberInput value={s.ftpW} min={50} max={600} onCommit={(n) => s.update({ ftpW: Math.round(n) })} />
          <small className="muted">
            The power you can hold for about an hour. Training targets are a percentage of it.{' '}
            <Link to="/?training=ramp-test">Don't know it? Take the ramp test</Link>
          </small>
        </label>
        <label className="field">
          <span>Max heart rate (bpm)</span>
          <NumberInput value={s.maxHrBpm} min={100} max={230} optional placeholder="Not set"
            onCommit={(n) => s.update({ maxHrBpm: Math.round(n) })} />
          <small className="muted">The highest heart rate you reach in an all-out effort. Sets your heart-rate zones; leave empty to hide them.</small>
        </label>
        <div className="field">
          <span>Riding position (CdA)</span>
          <div className="segmented">
            {(Object.keys(CDA_PRESETS) as CdaPreset[]).map((k) => (
              <button key={k} className={s.cdaPreset === k ? 'active' : ''} onClick={() => s.update({ cdaPreset: k })}>
                {CDA_LABEL[k]} <small>{CDA_PRESETS[k]}</small>
              </button>
            ))}
          </div>
        </div>
        <label className="erg-toggle">
          <input type="checkbox" checked={s.liveWorld} onChange={(e) => s.update({ liveWorld: e.target.checked })} />
          <span>
            <b>Live time and weather</b>
            <small>
              The ride's sky follows the real time of day at the route, and its current weather from Open-Meteo: clouds,
              rain, snow, fog, and wind that slows you down or pushes you along. Sends the route's approximate location
              (rounded to about 1 km) to open-meteo.com. Off: a clear morning, no wind.
            </small>
          </span>
        </label>
        <div className="field">
          <span>Units</span>
          <div className="segmented">
            <button className={s.units === 'metric' ? 'active' : ''} onClick={() => s.update({ units: 'metric' })}>km/h · km · m</button>
            <button className={s.units === 'imperial' ? 'active' : ''} onClick={() => s.update({ units: 'imperial' })}>mph · mi · ft</button>
          </div>
        </div>
        <section className="settings-section">
          <h2>Strava</h2>
          <p className="muted">After each ride, Spinroad offers to upload it to your Strava account.</p>
          <StravaConnect />
        </section>
        <section className="settings-section">
          <h2>Help and legal</h2>
          <p className="muted">
            Trouble with a trainer or sensor? Copy the diagnostics report and paste it into your bug report. It contains
            app and device information and recent events, no ride data.
          </p>
          <div className="settings-actions">
            <button className="secondary-button" onClick={() => void copyDiagnostics()}>Copy diagnostics</button>
            <Link className="ghost-button" to="/about">About, privacy and licences</Link>
          </div>
        </section>
      </main>
    </div>
  )
}

async function copyDiagnostics() {
  try {
    await navigator.clipboard.writeText(diagnosticsReport())
    toast('Diagnostics copied to the clipboard')
  } catch (e) {
    toast(`Could not copy: ${(e as Error).message}`, 'error')
  }
}
