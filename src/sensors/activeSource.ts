import { DeviceStore } from './DeviceStore'
import type { SensorSource } from './SensorSource'

// The one SensorSource the app is currently using. Readings are piped into DeviceStore.
let active: SensorSource | null = null
const subscribed = new WeakSet<SensorSource>()

export function getActiveSource(): SensorSource | null {
  return active
}

export async function setActiveSource(source: SensorSource): Promise<void> {
  if (active === source) return
  active?.stop()
  active = source
  DeviceStore.getState().setSourceMode(source.mode)
  if (!subscribed.has(source)) {
    subscribed.add(source)
    source.onReading((r, origin) => {
      if (active === source) DeviceStore.getState().setReading(r, origin)
    })
  }
  await source.start()
}
