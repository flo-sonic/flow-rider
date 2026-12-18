import { create } from 'zustand'
import type { Reading } from './SensorSource'

export type DeviceType = 'power' | 'cadence' | 'heartrate' | 'trainer'
export type ReadingSource = DeviceType | 'mock'
export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting'

const STALE_DATA_MS = 5000
const fields = ['power', 'cadence', 'heartRate'] as const
const preferredSource = { power: 'power', cadence: 'cadence', heartRate: 'heartrate' } as const
type TimedReading = { value: number; atMs: number; source: ReadingSource }
type Readings = Partial<Record<keyof Reading, TimedReading>>

interface DeviceState {
  sourceMode: 'ble' | 'mock'
  readings: Partial<Record<ReadingSource, Readings>>
  trainerConnected: boolean
  devices: Record<DeviceType, { status: ConnectionStatus; name?: string }>
  setReading: (r: Partial<Reading>, source?: ReadingSource) => void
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
  readings: {},
  trainerConnected: false,
  devices: noDevices(),
  setReading: (reading, source) => {
    const atMs = Date.now()
    set((s) => {
      const key = source ?? (s.sourceMode === 'mock' ? 'mock' : 'trainer')
      const updated = { ...s.readings[key] }
      for (const field of fields) {
        const value = reading[field]
        if (value !== undefined && Number.isFinite(value)) updated[field] = { value, atMs, source: key }
      }
      return { readings: { ...s.readings, [key]: updated } }
    })
  },
  setSourceMode: (sourceMode) => set({ sourceMode, readings: {}, trainerConnected: false, devices: noDevices() }),
  setDevice: (type, status, name) =>
    set((s) => ({
      devices: { ...s.devices, [type]: { status, name: name ?? s.devices[type].name } },
      trainerConnected: type === 'trainer' ? status === 'connected' : s.trainerConnected,
      readings: status !== 'connected' ? { ...s.readings, [type]: undefined } : s.readings,
    })),
}))

export function freshReading(reading: TimedReading | undefined, nowMs: number): TimedReading | undefined {
  return reading && nowMs - reading.atMs <= STALE_DATA_MS ? reading : undefined
}

/** Each metric has its own clock. A fresh dedicated sensor wins, with trainer data as fallback. */
export function resolveReading(field: keyof Reading, nowMs = Date.now(), state = DeviceStore.getState()): TimedReading | undefined {
  const { sourceMode, readings } = state
  if (sourceMode === 'mock') return readings.mock?.[field]
  return freshReading(readings[preferredSource[field]]?.[field], nowMs) ?? freshReading(readings.trainer?.[field], nowMs)
}
