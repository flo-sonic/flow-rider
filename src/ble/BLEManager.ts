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

/** A background scan for remembered devices: answers the device list itself, no picker. */
interface AutoScan { want: (d: BleDeviceInfo) => boolean; seen: boolean; cancelled: boolean; chosen: BleDeviceInfo | null }
let autoScan: AutoScan | null = null
let autoScanDone: Promise<unknown> = Promise.resolve()
let manualPending = false
let lastChosen: BleDeviceInfo | null = null

bridge?.onBleDevices((devices) => {
  const scan = autoScan
  if (!scan) return PickerStore.setState({ open: true, devices })
  scan.seen = true
  if (scan.chosen) return
  if (scan.cancelled) return bridge?.selectBleDevice('')
  const hit = devices.find(scan.want)
  if (hit) {
    scan.chosen = hit
    bridge?.selectBleDevice(hit.id)
  }
})

/** The rider's pick in our picker; `null` cancels (requestDevice rejects with NotFoundError). */
export function chooseDevice(device: BleDeviceInfo | null): void {
  PickerStore.setState({ open: false, devices: [] })
  lastChosen = device
  bridge?.selectBleDevice(device?.id ?? '')
}

export function bluetoothAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator
}

/** Manual pairing via our picker. `info` is what the rider chose (null outside Electron). */
export async function requestDevice(type: DeviceType): Promise<{ device: BluetoothDevice; info: BleDeviceInfo | null }> {
  if (!bluetoothAvailable()) throw new Error('Web Bluetooth is not available in this environment')
  const { service } = SERVICES[type]
  manualPending = true
  try {
    if (autoScan) {
      const scan = autoScan
      cancelAutoScan()
      // Electron only takes a cancel once it has reported devices; otherwise the new
      // request below replaces the background one.
      if (scan.seen) await autoScanDone
      autoScan = null // device lists from now on belong to this request
    }
    lastChosen = null
    if (bridge) PickerStore.setState({ open: true, devices: [] })
    const device = await navigator.bluetooth.requestDevice({ filters: [{ services: [service] }] })
    return { device, info: lastChosen }
  } finally {
    manualPending = false
    PickerStore.setState({ open: false, devices: [] })
  }
}

// requestDevice() needs a user gesture. For background scans the main process runs the
// pending scan through executeJavaScript(…, userGesture = true).
let gestureTask: (() => void) | null = null
if (typeof window !== 'undefined') {
  ;(window as unknown as { __spinroadGesture?: () => void }).__spinroadGesture = () => {
    const task = gestureTask
    gestureTask = null
    task?.()
  }
}

/**
 * Scans in the background for any device that `want` accepts and selects it without
 * showing the picker. Resolves null when nothing matched within `timeoutMs`, when the
 * rider started a manual pairing, or outside Electron.
 */
export async function scanForKnown(
  services: number[],
  want: (d: BleDeviceInfo) => boolean,
  timeoutMs = 30_000,
): Promise<{ device: BluetoothDevice; info: BleDeviceInfo } | null> {
  if (!bridge || !bluetoothAvailable() || manualPending || autoScan) return null
  const scan: AutoScan = { want, seen: false, cancelled: false, chosen: null }
  autoScan = scan
  const timer = setTimeout(() => cancelAutoScan(scan), timeoutMs)
  const request = new Promise<BluetoothDevice>((resolve, reject) => {
    gestureTask = () => {
      navigator.bluetooth.requestDevice({ filters: services.map((s) => ({ services: [s] })) }).then(resolve, reject)
    }
    bridge!.bleUserGesture().catch(reject)
  })
  autoScanDone = request.catch(() => undefined)
  try {
    const device = await request
    return scan.chosen ? { device, info: scan.chosen } : null
  } catch {
    return null // cancelled, timed out, or replaced by a manual pairing
  } finally {
    clearTimeout(timer)
    if (autoScan === scan) autoScan = null
  }
}

export function cancelAutoScan(scan = autoScan): void {
  if (!scan || scan.cancelled) return
  scan.cancelled = true
  if (scan.seen && !scan.chosen) bridge?.selectBleDevice('')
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

export function disconnect(device: BluetoothDevice): void {
  if (device.gatt?.connected) device.gatt.disconnect()
}
