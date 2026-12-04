import { DeviceStore } from './DeviceStore'
import type { SensorSource } from './SensorSource'

// The one SensorSource the app is currently using. Readings are piped into DeviceStore.
let active: SensorSource | null = null

export function getActiveSource(): SensorSource | null {
  return active
}

export async function setActiveSource(source: SensorSource): Promise<void> {
  if (active === source) return
  active?.stop()
  active = source
  DeviceStore.getState().setSourceMode(source.mode)
  source.onReading((r) => {
    if (active === source) DeviceStore.getState().setReading(r)
  })
  await source.start()
}
