export type Precipitation = 'none' | 'rain' | 'snow'

export interface Weather {
  cloudCover: number // 0..1
  precipitation: Precipitation
  precipitationMmH: number
  fog: boolean
  windUnavailable?: true
  windSpeedMs: number // 10 m above ground
  windFromDeg: number // where the wind comes from, clockwise from north
}

// Open-Meteo: free, no API key. Coordinates are rounded to ~1 km before they leave the app.
const URL_BASE = 'https://api.open-meteo.com/v1/forecast'
const FIELDS = 'precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m'
const TIMEOUT_MS = 8000

export const weatherUrl = (lat: number, lon: number) =>
  `${URL_BASE}?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&current=${FIELDS}&wind_speed_unit=ms`

/** WMO weather code → what falls from the sky. */
function precipitationOf(code: number): Precipitation {
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow'
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) return 'rain'
  return 'none'
}

/** The current conditions from an Open-Meteo forecast response, or null if it has none. */
export function parseOpenMeteo(json: unknown): Weather | null {
  const c = (json as { current?: Record<string, unknown> } | null)?.current
  if (!c) return null
  const num = (k: string) => (typeof c[k] === 'number' && Number.isFinite(c[k]) ? (c[k] as number) : null)
  const code = num('weather_code')
  if (code === null) return null
  const speed = num('wind_speed_10m')
  const direction = num('wind_direction_10m')
  const windUnavailable = speed === null || speed < 0 || (speed > 0 && (direction === null || direction < 0 || direction > 360))
  return {
    ...(windUnavailable ? { windUnavailable: true as const } : {}),
    cloudCover: Math.max(0, Math.min(1, (num('cloud_cover') ?? 0) / 100)),
    precipitation: precipitationOf(code),
    precipitationMmH: Math.max(0, num('precipitation') ?? 0),
    fog: code === 45 || code === 48,
    windSpeedMs: windUnavailable ? 0 : speed ?? 0,
    windFromDeg: windUnavailable ? 0 : direction ?? 0,
  }
}

export async function fetchWeather(lat: number, lon: number, signal?: AbortSignal): Promise<Weather> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS)
  const res = await fetch(weatherUrl(lat, lon), { signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
  if (!res.ok) throw new Error(`Weather service answered ${res.status}`)
  const weather = parseOpenMeteo(await res.json())
  if (!weather) throw new Error('The weather service sent no current conditions')
  return weather
}
