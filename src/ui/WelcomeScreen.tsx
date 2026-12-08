import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { bluetoothAvailable } from '../ble/BLEManager'
import { bridge } from '../bridge'
import { DeviceStore } from '../sensors/DeviceStore'
import { SettingsStore } from '../settings/SettingsStore'
import { DeviceCard } from './DeviceDrawer'
import StravaConnect from './StravaConnect'

const STEPS = ['You', 'Trainer', 'Strava'] as const

/** First launch only: rider weight and units, the trainer, and (optionally) Strava. Every step can be skipped. */
export default function WelcomeScreen() {
  const navigate = useNavigate()
  const s = SettingsStore()
  const [step, setStep] = useState(0)
  const trainerReady = DeviceStore((st) => st.devices.trainer.status === 'connected' || st.devices.power.status === 'connected')

  const finish = () => {
    s.update({ firstRunDone: true })
    navigate('/', { replace: true })
  }
  const next = () => (step < STEPS.length - 1 ? setStep(step + 1) : finish())
  const num = (v: string, fallback: number) => {
    const n = Number(v)
    return Number.isFinite(n) ? Math.max(30, Math.min(200, n)) : fallback
  }

  return (
    <div className="screen welcome">
      <header className="screen-header">
        <div className="brand">switch<span>back</span></div>
        <button className="ghost-button" onClick={finish}>Skip setup</button>
      </header>
      <main className="welcome-main">
        <ol className="steps" aria-label="Setup steps">
          {STEPS.map((label, i) => (
            <li key={label} className={i === step ? 'current' : i < step ? 'done' : ''}>{label}</li>
          ))}
        </ol>

        {step === 0 && (
          <section className="welcome-step">
            <h1>Welcome to Switchback</h1>
            <p>Climb real mountain roads on your smart trainer. Your weight sets how fast you climb, so let's get it right.</p>
            <label className="field">
              <span>Your weight (kg)</span>
              <input type="number" min={30} max={200} step={0.5} value={s.riderMassKg} autoFocus
                onChange={(e) => s.update({ riderMassKg: num(e.target.value, s.riderMassKg) })} />
            </label>
            <div className="field">
              <span>Units</span>
              <div className="segmented">
                <button className={s.units === 'metric' ? 'active' : ''} onClick={() => s.update({ units: 'metric' })}>km/h · km · m</button>
                <button className={s.units === 'imperial' ? 'active' : ''} onClick={() => s.update({ units: 'imperial' })}>mph · mi · ft</button>
              </div>
            </div>
            <p className="muted">Bike weight and riding position are in Settings.</p>
          </section>
        )}

        {step === 1 && (
          <section className="welcome-step">
            <h1>Connect your trainer</h1>
            <p>Wake it up by pedalling, then pair it. Switchback remembers it and reconnects on its own next time.</p>
            {bluetoothAvailable() ? (
              <div className="welcome-devices">
                <DeviceCard type="trainer" />
                <DeviceCard type="heartrate" />
              </div>
            ) : (
              <p className="notice">Bluetooth is not available here. Run the desktop app to pair a trainer.</p>
            )}
            {!trainerReady && <p className="muted">No trainer yet? You can ride a demo with simulated power and pair one later.</p>}
          </section>
        )}

        {step === 2 && (
          <section className="welcome-step">
            <h1>Upload rides to Strava</h1>
            <p>Optional. After each ride you can upload it to Strava with one click.</p>
            {bridge ? <StravaConnect /> : <p className="notice">Strava upload needs the desktop app.</p>}
          </section>
        )}

        <div className="welcome-actions">
          {step > 0 && <button className="ghost-button" onClick={() => setStep(step - 1)}>Back</button>}
          <button className="primary-button big" onClick={next}>
            {step === 1 && !trainerReady ? 'Skip for now' : step === STEPS.length - 1 ? 'Start riding' : 'Continue'}
          </button>
        </div>
      </main>
    </div>
  )
}
