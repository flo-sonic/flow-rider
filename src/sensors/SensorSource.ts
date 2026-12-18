import type { ReadingSource } from './DeviceStore'

export type Reading = { power: number; cadence: number; heartRate: number }

/**
 * Every sensor input goes through this interface. Downstream code (physics, ride, FIT)
 * only reads DeviceStore and never knows whether a trainer or the demo source is active.
 */
export interface SensorSource {
  readonly mode: 'ble' | 'mock'
  start(): Promise<void>
  stop(): void
  onReading(cb: (r: Partial<Reading>, source?: ReadingSource) => void): void // emits as data arrives
  setGrade(gradientPercent: number, current?: () => boolean): Promise<void> // no-op for mock, FTMS write for BLE
  /** ERG mode: the trainer holds this power. Resolves false when it can't (no trainer, no ERG support). */
  setTargetPower(watts: number, current?: () => boolean): Promise<boolean>
  pairedDevices(): Record<string, string> // deviceType -> name
}
