import { bridge } from '../bridge'
import { FITWriter } from '../fit/FITWriter'
import { toast } from '../ui/toast'
import { metricsBuffer } from './MetricsBuffer'

/** The finished ride as a FIT activity (virtual ride with GPS, power, HR, cadence, laps). */
export function encodeRide(weightKg: number): Uint8Array {
  return new Uint8Array(new FITWriter().encode(metricsBuffer, { weightKg }))
}

/** Fallback when Strava is unavailable: save the FIT file locally so the ride is not lost. */
export async function saveFitFile(routeName: string, weightKg: number): Promise<void> {
  try {
    const bytes = encodeRide(weightKg)
    const stamp = new Date(metricsBuffer.samples[0].timestampS * 1000).toISOString().slice(0, 16).replace(/[:T]/g, '-')
    const name = `switchback-${routeName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${stamp}.fit`
    if (bridge) {
      const path = await bridge.saveFit(bytes, name)
      if (path) toast(`Saved ${path}`)
    } else {
      const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' }))
      const a = Object.assign(document.createElement('a'), { href: url, download: name })
      a.click()
      URL.revokeObjectURL(url)
    }
  } catch (e) {
    toast(`Could not save the FIT file: ${(e as Error).message}`, 'error')
  }
}
