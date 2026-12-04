import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { PickerStore, bluetoothAvailable, chooseDevice } from '../ble/BLEManager'
import { BLESensorSource } from '../sensors/BLESensorSource'
import { DeviceStore, type DeviceType } from '../sensors/DeviceStore'
import { MockSensorSource, type MockBehaviour } from '../sensors/MockSensorSource'
import { getActiveSource, setActiveSource } from '../sensors/activeSource'

// One BLE source for the app's lifetime, so paired devices survive navigating around.
const bleSource = new BLESensorSource()

const CARDS: { type: DeviceType; title: string; hint: string; optional?: boolean }[] = [
  { type: 'trainer', title: 'Smart trainer', hint: 'FTMS (e.g. KICKR Core): power, cadence + resistance control' },
  { type: 'power', title: 'Power meter', hint: 'Cycling Power service; overrides trainer power' },
  { type: 'cadence', title: 'Cadence sensor', hint: 'Speed & Cadence service', optional: true },
  { type: 'heartrate', title: 'Heart rate', hint: 'Chest strap or watch broadcast', optional: true },
]

export default function PairingScreen() {
  const navigate = useNavigate()
  const [mode, setMode] = useState<'demo' | 'connect'>(getActiveSource()?.mode === 'ble' ? 'connect' : 'demo')
  const [behaviour, setBehaviour] = useState<MockBehaviour>('scripted')
  const devices = DeviceStore((s) => s.devices)
  const power = DeviceStore((s) => s.power)
  const cadence = DeviceStore((s) => s.cadence)
  const heartRate = DeviceStore((s) => s.heartRate)

  useEffect(() => {
    if (mode === 'connect') void setActiveSource(bleSource)
  }, [mode])

  const canStartBle = devices.power.status === 'connected' || devices.trainer.status === 'connected'

  const start = async () => {
    if (mode === 'demo') await setActiveSource(new MockSensorSource(behaviour))
    navigate('/route')
  }

  return (
    <div className="screen pairing">
      <header className="screen-header">
        <div className="brand">Spin<span>road</span></div>
        <Link className="ghost-button" to="/settings">Settings</Link>
      </header>

      <main className="pairing-main">
        <h1>How are you riding today?</h1>
        <div className="mode-toggle" role="tablist">
          <button role="tab" aria-selected={mode === 'demo'} className={mode === 'demo' ? 'active' : ''} onClick={() => setMode('demo')}>
            Demo mode
            <small>No hardware needed</small>
          </button>
          <button role="tab" aria-selected={mode === 'connect'} className={mode === 'connect' ? 'active' : ''} onClick={() => setMode('connect')}>
            Connect devices
            <small>Bluetooth trainer &amp; sensors</small>
          </button>
        </div>

        {mode === 'demo' ? (
          <section className="demo-options">
            {(['scripted', 'interactive'] as const).map((b) => (
              <label key={b} className={`option-card ${behaviour === b ? 'selected' : ''}`}>
                <input type="radio" name="behaviour" checked={behaviour === b} onChange={() => setBehaviour(b)} />
                <strong>{b === 'scripted' ? 'Scripted intervals' : 'Interactive'}</strong>
                <span>
                  {b === 'scripted'
                    ? 'Replays a 20-minute interval session (warm-up, 4 × 2 min hard, cool-down). Reproducible every time.'
                    : 'You set the power: ↑ / ↓ change it by 10 W, hold Shift for 50 W.'}
                </span>
              </label>
            ))}
          </section>
        ) : !bluetoothAvailable() ? (
          <p className="notice">Web Bluetooth is not available here. Run the desktop app (npm run dev) to pair devices.</p>
        ) : (
          <section className="device-grid">
            {CARDS.map(({ type, title, hint, optional }) => {
              const d = devices[type]
              const live =
                d.status !== 'connected' ? null
                : type === 'heartrate' ? `${heartRate} bpm`
                : type === 'cadence' ? `${cadence} rpm`
                : `${power} W`
              return (
                <div key={type} className={`device-card status-${d.status}`}>
                  <div className="device-title">
                    {title} {optional && <em>optional</em>}
                  </div>
                  <div className="device-hint">{hint}</div>
                  <div className="device-status">
                    <span className="dot" />
                    {d.status === 'connected' ? d.name : d.status === 'connecting' ? 'Connecting…' : d.status === 'reconnecting' ? 'Reconnecting…' : 'Disconnected'}
                    {live && <span className="device-live">{live}</span>}
                  </div>
                  <button className="secondary-button" disabled={d.status === 'connecting'} onClick={() => void bleSource.scanAndPair(type)}>
                    {d.status === 'connected' ? 'Re-pair' : 'Pair'}
                  </button>
                </div>
              )
            })}
          </section>
        )}

        <button className="primary-button big" disabled={mode === 'connect' && !canStartBle} onClick={() => void start()}>
          Choose a route →
        </button>
        {mode === 'connect' && !canStartBle && <p className="muted">Pair a trainer or a power meter to continue.</p>}
      </main>
      <DevicePicker />
    </div>
  )
}

/** Our own chooser: Electron has none, the main process streams the scan results here. */
function DevicePicker() {
  const { open, devices } = PickerStore()
  if (!open) return null
  return (
    <div className="modal-backdrop">
      <div className="modal">
        <h2>Choose a device</h2>
        <p className="muted">Scanning… wake your sensor by pedalling or putting on the strap.</p>
        <ul className="picker-list">
          {devices.map((d) => (
            <li key={d.id}>
              <button onClick={() => chooseDevice(d.id)}>{d.name}</button>
            </li>
          ))}
          {!devices.length && <li className="muted">No devices found yet</li>}
        </ul>
        <button className="ghost-button" onClick={() => chooseDevice('')}>Cancel</button>
      </div>
    </div>
  )
}
