import * as BLE from '../ble/BLEManager'
import { CadenceCalculator } from '../ble/parsers/cadence'
import { FTMSController, parseIndoorBikeData } from '../ble/parsers/ftms'
import { parseHeartRate } from '../ble/parsers/heartrate'
import { parseCyclingPower } from '../ble/parsers/power'
import { toast } from '../ui/toast'
import { DeviceStore, type DeviceType } from './DeviceStore'
import type { Reading, SensorSource } from './SensorSource'

const LABEL: Record<DeviceType, string> = {
  power: 'Power meter',
  cadence: 'Cadence sensor',
  heartrate: 'Heart-rate monitor',
  trainer: 'Trainer',
}

/**
 * Real sensors over Web Bluetooth. Source priority when several devices report the same
 * metric: a separately paired power meter / cadence sensor / HR strap wins over the
 * trainer's FTMS values (the rider paired it on purpose); otherwise FTMS is used.
 */
export class BLESensorSource implements SensorSource {
  readonly mode = 'ble' as const
  private listeners: ((r: Partial<Reading>) => void)[] = []
  private devices = new Map<DeviceType, BluetoothDevice>()
  private ftms: FTMSController | null = null
  private cadenceCalc = new CadenceCalculator()

  async start(): Promise<void> {}

  stop(): void {
    for (const d of this.devices.values()) BLE.disconnect(d)
    this.devices.clear()
    this.ftms = null
  }

  onReading(cb: (r: Partial<Reading>) => void): void {
    this.listeners.push(cb)
  }

  async setGrade(gradientPercent: number): Promise<void> {
    await this.ftms?.setGrade(gradientPercent)
  }

  pairedDevices(): Record<string, string> {
    return Object.fromEntries([...this.devices].map(([type, d]) => [type, d.name ?? 'Unknown']))
  }

  async scanAndPair(type: DeviceType): Promise<void> {
    const store = DeviceStore.getState()
    store.setDevice(type, 'connecting')
    try {
      const device = await BLE.requestDevice(type)
      const old = this.devices.get(type)
      if (old && old !== device) BLE.disconnect(old)
      this.devices.set(type, device)
      device.addEventListener('gattserverdisconnected', () => this.onDisconnected(type, device))
      await this.setUp(type, await device.gatt!.connect())
      store.setDevice(type, 'connected', device.name ?? 'Unknown')
    } catch (e) {
      store.setDevice(type, 'disconnected')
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
      const svc = await server.getPrimaryService(service)
      this.ftms = new FTMSController(await svc.getCharacteristic(BLE.FTMS_CONTROL_POINT))
      try {
        await this.ftms.init()
      } catch (e) {
        // Readings still work without control; the ride continues on a flat feel.
        this.ftms = null
        toast(`Trainer control unavailable: ${(e as Error).message}`, 'error')
      }
    }
  }

  private async onDisconnected(type: DeviceType, device: BluetoothDevice) {
    if (this.devices.get(type) !== device) return // replaced or stopped on purpose
    const store = DeviceStore.getState()
    store.setDevice(type, 'reconnecting')
    if (type === 'trainer') this.ftms = null
    toast(`${LABEL[type]} disconnected, reconnecting…`, 'error')
    try {
      const server = await BLE.reconnect(device)
      if (this.devices.get(type) !== device) return
      await this.setUp(type, server)
      store.setDevice(type, 'connected')
      toast(`${LABEL[type]} reconnected`)
    } catch {
      store.setDevice(type, 'disconnected')
      toast(`${LABEL[type]} lost. Pair it again from the pairing screen.`, 'error')
    }
  }
}
