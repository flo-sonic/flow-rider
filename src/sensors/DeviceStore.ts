import { create } from 'zustand'
import type { Reading } from './SensorSource'

export type DeviceType = 'power' | 'cadence' | 'heartrate' | 'trainer'
export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting'

export interface DeviceState {
  sourceMode: 'ble' | 'mock'
  power: number // watts, 0 if no data
  cadence: number // rpm
  heartRate: number // bpm
  trainerConnected: boolean
  lastDataAtMs: number // for stale-data detection
  cadenceAtMs: number // last reading that carried cadence: other devices keep lastDataAtMs fresh
  devices: Record<DeviceType, { status: ConnectionStatus; name?: string }>
  setReading: (r: Partial<Reading>) => void
  setSourceMode: (m: 'ble' | 'mock') => void
  setDevice: (type: DeviceType, status: ConnectionStatus, name?: string) => void
}

const noDevices = (): DeviceState['devices'] => ({
  power: { status: 'disconnected' },
  cadence: { status: 'disconnected' },
  heartrate: { status: 'disconnected' },
  trainer: { status: 'disconnected' },
})

export const DeviceStore = create<DeviceState>((set) => ({
  sourceMode: 'mock',
  power: 0,
  cadence: 0,
  heartRate: 0,
  trainerConnected: false,
  lastDataAtMs: 0,
  cadenceAtMs: 0,
  devices: noDevices(),
  setReading: (r) => {
    const now = Date.now()
    set(r.cadence !== undefined ? { ...r, lastDataAtMs: now, cadenceAtMs: now } : { ...r, lastDataAtMs: now })
  },
  setSourceMode: (sourceMode) =>
    set({ sourceMode, power: 0, cadence: 0, heartRate: 0, lastDataAtMs: 0, cadenceAtMs: 0, trainerConnected: false, devices: noDevices() }),
  setDevice: (type, status, name) =>
    set((s) => ({
      devices: { ...s.devices, [type]: { status, name: name ?? s.devices[type].name } },
      trainerConnected: type === 'trainer' ? status === 'connected' : s.trainerConnected,
    })),
}))
