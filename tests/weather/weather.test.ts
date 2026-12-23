import { describe, expect, it } from 'vitest'
import { parseOpenMeteo, weatherUrl } from '../../src/weather/weather'
import { computeLighting } from '../../src/world/lighting'
import { sunPosition } from '../../src/world/sun'

describe('sun position', () => {
  it('summer solstice in Paris: ~64.6° at solar noon, due south', () => {
    // Solar noon in Paris (2.35° E) on 21 June is about 11:51 UTC.
    const s = sunPosition(new Date('2024-06-21T11:51:00Z'), 48.85, 2.35)
    expect(s.elevationDeg).toBeCloseTo(64.6, 0)
    expect(Math.abs(s.azimuthDeg - 180)).toBeLessThan(3)
  })

  it('below the horizon at midnight, rising in the east in the morning', () => {
    expect(sunPosition(new Date('2024-06-21T23:51:00Z'), 48.85, 2.35).elevationDeg).toBeLessThan(-10)
    const morning = sunPosition(new Date('2024-03-20T07:00:00Z'), 48.85, 2.35)
    expect(morning.elevationDeg).toBeGreaterThan(0)
    expect(morning.azimuthDeg).toBeGreaterThan(80)
    expect(morning.azimuthDeg).toBeLessThan(120)
  })
})

describe('Open-Meteo weather', () => {
  const response = (current: Record<string, unknown>) => ({ current })

  it('reads the current conditions', () => {
    expect(parseOpenMeteo(response({
      precipitation: 1.2, weather_code: 63, cloud_cover: 90, wind_speed_10m: 6.5, wind_direction_10m: 250,
    }))).toEqual({ cloudCover: 0.9, precipitation: 'rain', precipitationMmH: 1.2, fog: false, windSpeedMs: 6.5, windFromDeg: 250 })
  })

  it('tells snow and fog from the weather code', () => {
    expect(parseOpenMeteo(response({ weather_code: 73 }))?.precipitation).toBe('snow')
    expect(parseOpenMeteo(response({ weather_code: 45 }))).toMatchObject({ fog: true, precipitation: 'none' })
    expect(parseOpenMeteo(response({ weather_code: 0, wind_speed_10m: 6 })))
      .toMatchObject({ windUnavailable: true, windSpeedMs: 0 })
    expect(parseOpenMeteo(response({ weather_code: 0 }))).toMatchObject({ precipitation: 'none', cloudCover: 0, windSpeedMs: 0 })
  })

  it('rejects a response without current conditions', () => {
    expect(parseOpenMeteo({})).toBeNull()
    expect(parseOpenMeteo(null)).toBeNull()
    expect(parseOpenMeteo(response({ cloud_cover: 20 }))).toBeNull()
  })

  it('sends the location rounded to about 1 km', () => {
    expect(weatherUrl(45.123456, 6.987654)).toContain('latitude=45.12&longitude=6.99')
  })
})

describe('lighting', () => {
  it('day is brighter than dusk, dusk brighter than night, and night is still rideable', () => {
    const day = computeLighting(45, 180, null)
    const dusk = computeLighting(2, 270, null)
    const night = computeLighting(-30, 0, null)
    expect(day.lightIntensity).toBeGreaterThan(dusk.lightIntensity)
    expect(day.skyTop.getHSL({ h: 0, s: 0, l: 0 }).l).toBeGreaterThan(night.skyTop.getHSL({ h: 0, s: 0, l: 0 }).l)
    expect(night.hemiIntensity).toBeGreaterThan(0.5)
    expect(night.sunGlow).toBe(0)
    expect(night.lightDir.y).toBeGreaterThan(0) // the moon, above the horizon
  })

  it('clouds dim the sun and grey the sky; fog thickens the haze', () => {
    const clear = computeLighting(40, 180, null)
    const weather = { cloudCover: 1, precipitation: 'none' as const, precipitationMmH: 0, fog: false, windSpeedMs: 0, windFromDeg: 0 }
    const overcast = computeLighting(40, 180, weather)
    const s = (c: typeof clear.skyTop) => c.getHSL({ h: 0, s: 0, l: 0 }).s
    expect(overcast.lightIntensity).toBeLessThan(clear.lightIntensity / 2)
    expect(s(overcast.skyTop)).toBeLessThan(s(clear.skyTop))
    expect(computeLighting(40, 180, { ...weather, fog: true }).fogDensity).toBeGreaterThan(overcast.fogDensity)
    // Only fog brings ground mist: rain and cloud keep the far view.
    expect(computeLighting(40, 180, { ...weather, fog: true }).mist).toBe(1)
    expect(computeLighting(40, 180, { ...weather, precipitation: 'rain', precipitationMmH: 4 }).mist).toBe(0)
    expect(clear.mist).toBe(0)
  })

  it('the sun keeps a minimum height for shadows but its glow follows the true position', () => {
    const l = computeLighting(1, 90, null)
    expect(l.lightDir.y).toBeGreaterThan(Math.sin((5 * Math.PI) / 180))
    expect(l.skyDir.y).toBeLessThan(0.05)
    expect(l.skyDir.x).toBeGreaterThan(0.9) // azimuth 90° = east = +x
  })
})
