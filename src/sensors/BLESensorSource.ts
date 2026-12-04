import * as BLE from '../ble/BLEManager'
import { CadenceCalculator } from '../ble/parsers/cadence'
import { FTMSController, parseIndoorBikeData } from '../ble/parsers/ftms'
import { parseHeartRate } from '../ble/parsers/heartrate'
import { parseCyclingPower } from '../ble/parsers/power'
import { toast } from '../ui/toast'
import { DeviceStore, type DeviceType } from './DeviceStore'
import { RememberedDevices, isSameDevice } from './RememberedDevices'
import type { Reading, SensorSource } from './SensorSource'

const LABEL: Record<DeviceType, string> = {
  power: 'Power meter',
  cadence: 'Cadence sensor',
  heartrate: 'Heart-rate monitor',
  trainer: 'Trainer',
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Real sensors over Web Bluetooth. Source priority when several devices report the same
 * metric: a separately paired power meter / cadence sensor / HR strap wins over the
 * trainer's FTMS values (the rider paired it on purpose); otherwise FTMS is used.
 *
 * Paired devices are remembered (RememberedDevices). While the source runs it scans in the
 * background for remembered devices it doesn't hold yet, and a device that drops out is
 * reconnected for as long as it stays paired, so sensors that sleep come back on their own.
 */
export class BLESensorSource implements SensorSource {
  readonly mode = 'ble' as const
  private listeners: ((r: Partial<Reading>) => void)[] = []
  private devices = new Map<DeviceType, BluetoothDevice>()
  private watched = new WeakSet<BluetoothDevice>()
  private reconnecting = new Set<DeviceType>()
  private ftms: FTMSController | null = null
  private cadenceCalc = new CadenceCalculator()
  private run = 0 // bumped by start/stop so a stale auto-connect loop exits

  async start(): Promise<void> {
    const run = ++this.run
    const store = DeviceStore.getState()
    for (const [type, d] of Object.entries(RememberedDevices.getState().devices)) {
      if (!this.devices.has(type as DeviceType)) store.setDevice(type as DeviceType, 'reconnecting', d.name)
    }
    void this.autoConnect(run)
  }

  stop(): void {
    this.run++
    BLE.cancelAutoScan()
    for (const d of this.devices.values()) BLE.disconnect(d)
    this.devices.clear()
    this.ftms = null
  }

  onReading(cb: (r: Partial<Reading>) => void): void {
    this.listeners.push(cb)
  }

  async setGrade(gradientPercent: number): Promise<void> {
    await (await this.control())?.setGrade(gradientPercent)
  }

  async setTargetPower(watts: number): Promise<boolean> {
    const ftms = await this.control()
    if (!ftms || ftms.ergUnsupported) return false
    const ok = await ftms.setTargetPower(watts)
    if (!ok) toast("This trainer doesn't support ERG mode. Riding on the road's gradient instead.", 'error')
    return ok
  }

  /** The trainer's controller with its session started; the first command of a ride takes control. */
  private async control(): Promise<FTMSController | null> {
    const ftms = this.ftms
    if (!ftms) return null
    try {
      await ftms.startSession()
      return ftms
    } catch (e) {
      // Readings still work without control; the ride continues on a flat feel.
      if (this.ftms === ftms) this.ftms = null
      toast(`Trainer control unavailable: ${(e as Error).message}`, 'error')
      return null
    }
  }

  pairedDevices(): Record<string, string> {
    return Object.fromEntries([...this.devices].map(([type, d]) => [type, d.name ?? 'Unknown']))
  }

  async scanAndPair(type: DeviceType): Promise<void> {
    const store = DeviceStore.getState()
    store.setDevice(type, 'connecting')
    try {
      const { device, info } = await BLE.requestDevice(type)
      await this.attach(type, device)
      if (info) RememberedDevices.getState().remember(type, info)
    } catch (e) {
      const known = RememberedDevices.getState().devices[type]
      store.setDevice(type, this.devices.has(type) ? 'connected' : known ? 'reconnecting' : 'disconnected', known?.name)
      const err = e as Error
      // Chromium uses NotFoundError both for a cancelled picker and for "Bluetooth adapter
      // not available" (Bluetooth off, or permission denied in macOS Privacy settings).
      const cancelled = err.name === 'NotFoundError' && /cancel/i.test(err.message)
      if (!cancelled) {
        const hint = /adapter|permission/i.test(err.message)
          ? ' Check that Bluetooth is on and allowed for this app in System Settings → Privacy & Security → Bluetooth.'
          : ''
        toast(`${LABEL[type]}: ${err.message}.${hint}`, 'error')
      }
    }
  }

  /** Disconnects the device and stops looking for it. */
  forget(type: DeviceType): void {
    RememberedDevices.getState().forget(type)
    const device = this.devices.get(type)
    this.devices.delete(type)
    if (device && ![...this.devices.values()].includes(device)) BLE.disconnect(device)
    if (type === 'trainer') this.ftms = null
    DeviceStore.getState().setDevice(type, 'disconnected')
  }

  /** Connects `device` as `type` and subscribes; on failure the type is left without a device. */
  private async attach(type: DeviceType, device: BluetoothDevice) {
    const old = this.devices.get(type)
    if (old && old !== device && ![...this.devices].some(([t, d]) => t !== type && d === old)) BLE.disconnect(old)
    this.devices.set(type, device)
    if (!this.watched.has(device)) {
      this.watched.add(device)
      device.addEventListener('gattserverdisconnected', () => {
        for (const [t, d] of this.devices) if (d === device) void this.reconnect(t, device)
      })
    }
    try {
      await this.setUp(type, await device.gatt!.connect())
    } catch (e) {
      if (this.devices.get(type) === device) this.devices.delete(type)
      throw e
    }
    DeviceStore.getState().setDevice(type, 'connected', device.name ?? 'Unknown')
  }

  /** Finds remembered devices that aren't connected yet (e.g. after an app restart or a sensor waking up). */
  private async autoConnect(run: number) {
    while (run === this.run) {
      const remembered = RememberedDevices.getState().devices
      const missing = (Object.keys(remembered) as DeviceType[]).filter((t) => !this.devices.has(t))
      if (missing.length) {
        const found = await BLE.scanForKnown(
          [...new Set(missing.map((t) => BLE.SERVICES[t].service))],
          (d) => missing.some((t) => isSameDevice(remembered[t]!, d)),
        )
        if (found && run === this.run) {
          for (const t of missing) {
            if (this.devices.has(t) || !isSameDevice(remembered[t]!, found.info)) continue
            try {
              await this.attach(t, found.device)
              toast(`${LABEL[t]} connected`)
            } catch (e) {
              console.warn(`Auto-connect of ${t} failed; will retry:`, e)
            }
          }
          continue
        }
      }
      await sleep(5000)
    }
  }

  private async setUp(type: DeviceType, server: BluetoothRemoteGATTServer) {
    const { service, measurement } = BLE.SERVICES[type]
    const emit = (r: Partial<Reading>) => this.listeners.forEach((cb) => cb(r))
    const has = (t: DeviceType) => this.devices.has(t)

    if (type === 'power') {
      await BLE.subscribe(server, service, measurement, (dv) => emit(parseCyclingPower(dv)))
    } else if (type === 'cadence') {
      await BLE.subscribe(server, service, measurement, (dv) => {
        const cadence = this.cadenceCalc.update(dv, Date.now())
        if (cadence !== null) emit({ cadence: Math.round(cadence) })
      })
    } else if (type === 'heartrate') {
      await BLE.subscribe(server, service, measurement, (dv) => emit(parseHeartRate(dv)))
    } else {
      await BLE.subscribe(server, service, measurement, (dv) => {
        const d = parseIndoorBikeData(dv)
        const r: Partial<Reading> = {}
        if (d.power !== undefined && !has('power')) r.power = d.power
        if (d.cadence !== undefined && !has('cadence')) r.cadence = Math.round(d.cadence)
        if (d.heartRate !== undefined && !has('heartrate')) r.heartRate = d.heartRate
        if (Object.keys(r).length) emit(r)
      })
      // Only look up the Control Point here. Taking control and starting the trainer's
      // session waits for the ride (see setGrade), so pairing leaves the trainer idle.
      try {
        const svc = await server.getPrimaryService(service)
        this.ftms = new FTMSController(await svc.getCharacteristic(BLE.FTMS_CONTROL_POINT))
      } catch (e) {
        this.ftms = null
        console.warn('FTMS Control Point not available; trainer is read-only:', e)
      }
    }
  }

  /**
   * Keeps retrying until the device is back, re-paired, forgotten or the source stops.
   * Sensors sleep when idle and come back when used, so there is no give-up deadline.
   */
  private async reconnect(type: DeviceType, device: BluetoothDevice) {
    if (this.devices.get(type) !== device || this.reconnecting.has(type)) return
    this.reconnecting.add(type)
    const store = DeviceStore.getState()
    store.setDevice(type, 'reconnecting')
    if (type === 'trainer') this.ftms = null
    toast(`${LABEL[type]} disconnected, reconnecting…`, 'error')
    try {
      for (let delay = 1000; this.devices.get(type) === device; delay = Math.min(delay * 2, 10_000)) {
        try {
          const server = await device.gatt!.connect()
          if (this.devices.get(type) !== device) return
          await this.setUp(type, server)
          store.setDevice(type, 'connected')
          toast(`${LABEL[type]} reconnected`)
          return
        } catch {
          await sleep(delay)
        }
      }
    } finally {
      this.reconnecting.delete(type)
    }
  }
}
