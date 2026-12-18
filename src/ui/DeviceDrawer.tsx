import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { PickerStore, bluetoothAvailable, chooseDevice } from '../ble/BLEManager'
import { CalibrationStore, calibrating } from '../sensors/CalibrationStore'
import { DeviceStore, freshReading, type DeviceType } from '../sensors/DeviceStore'
import { SettingsStore, fmtSpeed, speedUnit } from '../settings/SettingsStore'
import { RememberedDevices } from '../sensors/RememberedDevices'
import { bleSource } from '../sensors/bleSource'

export const DEVICE_LABEL: Record<DeviceType, string> = {
  trainer: 'Trainer',
  power: 'Power meter',
  cadence: 'Cadence',
  heartrate: 'Heart rate',
}

export const DEVICE_CARDS: { type: DeviceType; title: string; hint: string; optional?: boolean }[] = [
  { type: 'trainer', title: 'Smart trainer', hint: 'FTMS (e.g. KICKR Core): power, cadence + resistance control' },
  { type: 'power', title: 'Power meter', hint: 'Cycling Power service; overrides trainer power', optional: true },
  { type: 'cadence', title: 'Cadence sensor', hint: 'Speed & Cadence service', optional: true },
  { type: 'heartrate', title: 'Heart rate', hint: 'Chest strap or watch broadcast', optional: true },
]

/** Whether the devices side panel is open. It can be opened from any screen's header. */
export const DrawerStore = create<{ open: boolean }>(() => ({ open: false }))
export const openDevices = () => DrawerStore.setState({ open: true })

/** Live value shown next to a connected device. */
function useLiveValue(type: DeviceType): string | null {
  const status = DeviceStore((s) => s.devices[type].status)
  const metric = type === 'heartrate' ? 'heartRate' : type === 'cadence' ? 'cadence' : 'power'
  const reading = DeviceStore((s) => s.readings[type]?.[metric])
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (status !== 'connected' || !reading) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [status, !!reading])
  const value = freshReading(reading, now)?.value
  if (status !== 'connected' || value === undefined) return null
  return type === 'heartrate' ? `${value} bpm` : type === 'cadence' ? `${value} rpm` : `${value} W`
}

export function statusText(status: string, name?: string): string {
  if (status === 'connected') return name ?? 'Connected'
  if (status === 'connecting') return 'Connecting…'
  if (status === 'reconnecting') return `Looking for ${name ?? 'device'}…`
  return 'Not connected'
}

/** One device type: status, live value, Pair / Re-pair and Forget. */
export function DeviceCard({ type }: { type: DeviceType }) {
  const card = DEVICE_CARDS.find((c) => c.type === type)!
  const d = DeviceStore((s) => s.devices[type])
  const remembered = RememberedDevices((s) => s.devices[type])
  const live = useLiveValue(type)
  return (
    <div className={`device-card status-${d.status}`}>
      <div className="device-title">
        {card.title} {card.optional && <em>optional</em>}
      </div>
      <div className="device-hint">{card.hint}</div>
      <div className="device-status">
        <span className="dot" />
        {statusText(d.status, d.name ?? remembered?.name)}
        {live && <span className="device-live">{live}</span>}
      </div>
      <div className="device-actions">
        <button className="secondary-button" disabled={d.status === 'connecting'} onClick={() => void bleSource.scanAndPair(type)}>
          {d.status === 'connected' ? 'Pair a different one' : 'Pair'}
        </button>
        {remembered && (
          <button className="ghost-button" disabled={d.status === 'connecting'} onClick={() => bleSource.forget(type)}>
            Forget
          </button>
        )}
      </div>
      {type === 'trainer' && d.status === 'connected' && <SpinDownEntry />}
    </div>
  )
}

/** Trainer calibration: a short note and the button that opens the spin-down dialog. */
function SpinDownEntry() {
  const supported = CalibrationStore((s) => s.supported)
  const [open, setOpen] = useState(false)
  if (supported === false) {
    return <p className="device-hint">This trainer doesn't offer a spin-down over Bluetooth. Direct-drive trainers usually calibrate themselves.</p>
  }
  return (
    <>
      <div className="device-actions">
        <button className="ghost-button" onClick={() => setOpen(true)}>Calibrate (spin-down)</button>
      </div>
      {open && <SpinDownDialog onClose={() => setOpen(false)} />}
    </>
  )
}

function SpinDownDialog({ onClose }: { onClose: () => void }) {
  const { phase, targetLowKmh, targetHighKmh, speedKmh, message } = CalibrationStore()
  const units = SettingsStore((s) => s.units)
  const speed = (kmh: number) => fmtSpeed(kmh / 3.6, units).toFixed(1)
  const close = () => {
    if (!calibrating()) CalibrationStore.setState({ phase: 'idle', message: '' })
    onClose()
  }
  const inRange = speedKmh >= targetLowKmh && (targetHighKmh <= targetLowKmh || speedKmh <= targetHighKmh)
  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal spin-down" role="dialog" aria-label="Spin-down calibration" onClick={(e) => e.stopPropagation()}>
        <h2>Spin-down calibration</h2>
        {phase === 'idle' && (
          <>
            <p className="muted">
              Calibrating makes the trainer's power readings accurate. Do it after about 10 minutes of riding, when the
              trainer has warmed up, and again whenever you change the tyre pressure on a wheel-on trainer.
            </p>
            <ol className="spin-steps">
              <li>Start, then pedal up to the speed the trainer asks for.</li>
              <li>When asked, stop pedalling and let the wheel coast to a stop.</li>
            </ol>
          </>
        )}
        {phase === 'starting' && <p className="muted">Contacting the trainer…</p>}
        {(phase === 'speedup' || phase === 'coast') && (
          <>
            <p className="spin-instruction">
              {phase === 'speedup'
                ? targetHighKmh > targetLowKmh
                  ? `Pedal up to ${speed(targetLowKmh)}–${speed(targetHighKmh)} ${speedUnit(units)}`
                  : 'Pedal up to speed'
                : 'Stop pedalling and let the wheel coast'}
            </p>
            <div className={`spin-speed ${phase === 'speedup' && inRange ? 'in-range' : ''}`}>
              {speed(speedKmh)} <small>{speedUnit(units)}</small>
            </div>
            <p className="muted">{phase === 'speedup' ? 'Hold it steady; the trainer tells you when to stop.' : 'Keep still until the trainer finishes measuring.'}</p>
          </>
        )}
        {phase === 'success' && <p className="spin-done">Calibration done. Your power readings are now calibrated.</p>}
        {phase === 'error' && <p className="error-text">{message}</p>}
        <div className="modal-actions">
          <button className="ghost-button" onClick={close}>{phase === 'success' ? 'Done' : 'Close'}</button>
          {(phase === 'idle' || phase === 'error') && (
            <button className="primary-button" onClick={() => void bleSource.calibrate()}>{phase === 'error' ? 'Try again' : 'Start'}</button>
          )}
        </div>
      </div>
    </div>
  )
}

/** Side panel with every device type. Remembered devices reconnect on their own. */
export function DeviceDrawer() {
  const open = DrawerStore((s) => s.open)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && DrawerStore.setState({ open: false })
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  if (!open) return null
  return (
    <div className="drawer-backdrop" onClick={() => DrawerStore.setState({ open: false })}>
      <aside className="drawer" role="dialog" aria-label="Devices" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <h2>Devices</h2>
          <button className="ghost-button" onClick={() => DrawerStore.setState({ open: false })}>Close</button>
        </div>
        {bluetoothAvailable() ? (
          <>
            <p className="muted">Devices you pair are remembered and reconnect on their own when you open Switchback.</p>
            {DEVICE_CARDS.map((c) => <DeviceCard key={c.type} type={c.type} />)}
          </>
        ) : (
          <p className="notice">Bluetooth is not available here. Run the desktop app (npm run dev) to pair devices.</p>
        )}
      </aside>
    </div>
  )
}

/** Compact device status for the header. Clicking a chip opens the devices panel. */
export function DeviceBar() {
  const devices = DeviceStore((s) => s.devices)
  const remembered = RememberedDevices((s) => s.devices)
  // The trainer always shows; other devices once they are paired or remembered.
  const shown = DEVICE_CARDS.map((c) => c.type).filter((t) => t === 'trainer' || devices[t].status !== 'disconnected' || remembered[t])
  return (
    <div className="device-bar">
      {shown.map((t) => <DeviceChip key={t} type={t} />)}
      <button className="ghost-button" onClick={openDevices}>Devices</button>
    </div>
  )
}

function DeviceChip({ type }: { type: DeviceType }) {
  const d = DeviceStore((s) => s.devices[type])
  const remembered = RememberedDevices((s) => s.devices[type])
  const live = useLiveValue(type)
  const text =
    d.status === 'connected' ? (d.name ?? DEVICE_LABEL[type])
    : d.status === 'disconnected' && type === 'trainer' && !remembered ? 'Connect a trainer'
    : `${DEVICE_LABEL[type]}: ${statusText(d.status, d.name ?? remembered?.name).toLowerCase()}`
  return (
    <button className={`device-chip status-${d.status}`} onClick={openDevices} title={DEVICE_LABEL[type]}>
      <span className="dot" />
      <span className="chip-name">{text}</span>
      {live && <b>{live}</b>}
    </button>
  )
}

/** Our own Bluetooth chooser: Electron has none, the main process streams the scan results here. */
export function DevicePicker() {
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
              <button onClick={() => chooseDevice(d)}>{d.name}</button>
            </li>
          ))}
          {!devices.length && <li className="muted">No devices found yet</li>}
        </ul>
        <button className="ghost-button" onClick={() => chooseDevice(null)}>Cancel</button>
      </div>
    </div>
  )
}
