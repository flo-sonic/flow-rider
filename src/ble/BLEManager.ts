import { create } from 'zustand'
import { bridge, type BleDeviceInfo } from '../bridge'
import type { DeviceType } from '../sensors/DeviceStore'

export const SERVICES: Record<DeviceType, { service: number; measurement: number }> = {
  power: { service: 0x1818, measurement: 0x2a63 }, // Cycling Power
  cadence: { service: 0x1816, measurement: 0x2a5b }, // Cycling Speed and Cadence
  heartrate: { service: 0x180d, measurement: 0x2a37 }, // Heart Rate
  trainer: { service: 0x1826, measurement: 0x2ad2 }, // FTMS Indoor Bike Data
}
export const FTMS_CONTROL_POINT = 0x2ad9

/**
 * Device list for our own picker. In Electron the main process forwards every
 * `select-bluetooth-device` update here; in a plain Chrome tab the browser shows its
 * own chooser and this stays closed.
 */
interface PickerState { open: boolean; devices: BleDeviceInfo[] }
export const PickerStore = create<PickerState>(() => ({ open: false, devices: [] }))

bridge?.onBleDevices((devices) => PickerStore.setState({ open: true, devices }))

export function chooseDevice(deviceId: string): void {
  PickerStore.setState({ open: false, devices: [] })
  bridge?.selectBleDevice(deviceId) // '' cancels: requestDevice rejects with NotFoundError
}

export function bluetoothAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator
}

export async function requestDevice(type: DeviceType): Promise<BluetoothDevice> {
  if (!bluetoothAvailable()) throw new Error('Web Bluetooth is not available in this environment')
  const { service } = SERVICES[type]
  if (bridge) PickerStore.setState({ open: true, devices: [] })
  try {
    return await navigator.bluetooth.requestDevice({ filters: [{ services: [service] }] })
  } finally {
    PickerStore.setState({ open: false, devices: [] })
  }
}

/** Connects and subscribes to `characteristic` notifications on `service`. */
export async function subscribe(
  server: BluetoothRemoteGATTServer,
  service: number,
  characteristic: number,
  onValue: (dv: DataView) => void,
): Promise<BluetoothRemoteGATTCharacteristic> {
  const svc = await server.getPrimaryService(service)
  const ch = await svc.getCharacteristic(characteristic)
  ch.addEventListener('characteristicvaluechanged', () => {
    if (ch.value) onValue(ch.value)
  })
  await ch.startNotifications()
  return ch
}

/** Retry `gatt.connect()` every 2 s for up to `windowMs`. */
export async function reconnect(device: BluetoothDevice, windowMs = 30_000): Promise<BluetoothRemoteGATTServer> {
  const deadline = Date.now() + windowMs
  for (;;) {
    try {
      return await device.gatt!.connect()
    } catch (e) {
      if (Date.now() + 2000 > deadline) throw e
      await new Promise((r) => setTimeout(r, 2000))
    }
  }
}

export function disconnect(device: BluetoothDevice): void {
  if (device.gatt?.connected) device.gatt.disconnect()
}
