import { useEffect } from 'react'
import { create } from 'zustand'
import { PickerStore, bluetoothAvailable, chooseDevice } from '../ble/BLEManager'
import { DeviceStore, type DeviceType } from '../sensors/DeviceStore'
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
  const value = DeviceStore((s) => (type === 'heartrate' ? s.heartRate : type === 'cadence' ? s.cadence : s.power))
  if (status !== 'connected') return null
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
            <p className="muted">Devices you pair are remembered and reconnect on their own when you open Spinroad.</p>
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
