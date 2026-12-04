import { create } from 'zustand'
import type { BleDeviceInfo } from '../bridge'
import type { DeviceType } from './DeviceStore'

/**
 * Devices the rider paired before, by type. Kept in the renderer's localStorage (Electron
 * persists it in userData) so the app can find and connect them again on its own.
 * `id` is the Bluetooth id Electron reports in its device list, not BluetoothDevice.id.
 */
type Remembered = Partial<Record<DeviceType, BleDeviceInfo>>

const KEY = 'spinroad.devices'

function load(): Remembered {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

function save(devices: Remembered) {
  try {
    localStorage.setItem(KEY, JSON.stringify(devices))
  } catch {
    // Not persisted: the device is still remembered for this session.
  }
}

interface RememberedState {
  devices: Remembered
  remember: (type: DeviceType, device: BleDeviceInfo) => void
  forget: (type: DeviceType) => void
}

export const RememberedDevices = create<RememberedState>((set, get) => ({
  devices: load(),
  remember: (type, device) => {
    set({ devices: { ...get().devices, [type]: { id: device.id, name: device.name } } })
    save(get().devices)
  },
  forget: (type) => {
    const { [type]: _dropped, ...rest } = get().devices
    set({ devices: rest })
    save(rest)
  },
}))

/** Same device as one seen in a scan. The name is a fallback in case the id changed. */
export function isSameDevice(known: BleDeviceInfo, seen: BleDeviceInfo): boolean {
  return known.id === seen.id || (known.name !== 'Unknown device' && known.name === seen.name)
}
