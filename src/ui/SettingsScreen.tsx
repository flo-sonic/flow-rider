import { CDA_PRESETS, SettingsStore, type CdaPreset } from '../settings/SettingsStore'
import AppHeader from './AppHeader'
import StravaConnect from './StravaConnect'

const CDA_LABEL: Record<CdaPreset, string> = { upright: 'Upright', hoods: 'Hoods', drops: 'Drops', tt: 'Time trial' }

export default function SettingsScreen() {
  const s = SettingsStore()
  const num = (v: string, min: number, max: number, fallback: number) => {
    const n = Number(v)
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback
  }

  return (
    <div className="screen settings">
      <AppHeader />
      <main className="settings-main">
        <h1>Settings</h1>
        <p className="muted">Used by the speed model. Saved automatically.</p>
        <label className="field">
          <span>Rider weight (kg)</span>
          <input type="number" min={30} max={200} step={0.5} value={s.riderMassKg}
            onChange={(e) => s.update({ riderMassKg: num(e.target.value, 30, 200, s.riderMassKg) })} />
        </label>
        <label className="field">
          <span>Bike weight (kg)</span>
          <input type="number" min={4} max={30} step={0.1} value={s.bikeMassKg}
            onChange={(e) => s.update({ bikeMassKg: num(e.target.value, 4, 30, s.bikeMassKg) })} />
        </label>
        <label className="field">
          <span>FTP (W)</span>
          <input type="number" min={50} max={600} step={5} value={s.ftpW}
            onChange={(e) => s.update({ ftpW: num(e.target.value, 50, 600, s.ftpW) })} />
          <small className="muted">The power you can hold for about an hour. Training targets are a percentage of it.</small>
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
      </main>
    </div>
  )
}
