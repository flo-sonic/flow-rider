import * as THREE from 'three'
import type { Weather } from '../weather/weather'

// World convention: three.x = east, three.y = up, three.z = -north.

export interface Lighting {
  skyTop: THREE.Color
  skyHorizon: THREE.Color
  skyBottom: THREE.Color
  cloudCover: number // fractional sky cover, interpolated with the light
  sunGlow: number // 0..1: how visible the sun disc and halo are
  skyDir: THREE.Vector3 // true sun direction (may be below the horizon)
  lightDir: THREE.Vector3 // direction to the shadow-casting light: the sun by day, the moon by night
  lightColor: THREE.Color
  lightIntensity: number
  hemiSky: THREE.Color
  hemiGround: THREE.Color
  hemiIntensity: number
  ambient: number
  fogDensity: number
  mist: number // 0..1: ground fog, beyond the haze of cloud and rain
  exposure: number
}

interface Key {
  el: number // sun elevation, degrees
  top: number; horizon: number; bottom: number
  light: number; lightI: number
  hemiSky: number; hemiGround: number; hemiI: number
  ambient: number; exposure: number
}

// Night keeps enough light to ride by: a bright moon rather than darkness.
const KEYS: Key[] = [
  { el: -12, top: 0x0b1633, horizon: 0x24345a, bottom: 0x161e30, light: 0xa9bcff, lightI: 0.55, hemiSky: 0x5a6fa8, hemiGround: 0x1c2418, hemiI: 0.9, ambient: 0.22, exposure: 1.25 },
  { el: -5, top: 0x22386a, horizon: 0xd08a72, bottom: 0x3a4460, light: 0xffa877, lightI: 0.5, hemiSky: 0x8f96c4, hemiGround: 0x2e3624, hemiI: 0.85, ambient: 0.2, exposure: 1.2 },
  { el: 5, top: 0x4677b8, horizon: 0xf0c296, bottom: 0x9a9fa6, light: 0xffc184, lightI: 1.8, hemiSky: 0xd9d6ee, hemiGround: 0x4a5a32, hemiI: 0.95, ambient: 0.2, exposure: 1.1 },
  { el: 22, top: 0x3d7cc9, horizon: 0xc9dcea, bottom: 0x9fb3c2, light: 0xfff1dc, lightI: 2.6, hemiSky: 0xcfe3ff, hemiGround: 0x4a5a32, hemiI: 1.1, ambient: 0.2, exposure: 1.05 },
]

const BASE_FOG = 0.0021
const MIN_LIGHT_ELEVATION_DEG = 6 // a sun lower than this would stretch shadows across the whole map
const MOON_ELEVATION_DEG = 35

/** Unit vector (three.js coords) towards a point in the sky. */
export function skyVector(elevationDeg: number, azimuthDeg: number, out = new THREE.Vector3()): THREE.Vector3 {
  const el = (elevationDeg * Math.PI) / 180
  const az = (azimuthDeg * Math.PI) / 180
  return out.set(Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az))
}

const lerpHex = (a: number, b: number, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Greys a colour towards an overcast sky: less saturation, a little darker. */
function overcast(c: THREE.Color, amount: number): THREE.Color {
  const hsl = { h: 0, s: 0, l: 0 }
  c.getHSL(hsl)
  return c.setHSL(hsl.h, hsl.s * (1 - 0.8 * amount), hsl.l * (1 - 0.15 * amount))
}

/** Sky, light and fog for a sun position and (optionally) the current weather. */
export function computeLighting(sunElevationDeg: number, sunAzimuthDeg: number, weather: Weather | null): Lighting {
  const el = Math.max(KEYS[0].el, Math.min(KEYS[KEYS.length - 1].el, sunElevationDeg))
  let i = 0
  while (i < KEYS.length - 2 && el > KEYS[i + 1].el) i++
  const a = KEYS[i]
  const b = KEYS[i + 1]
  const t = (el - a.el) / (b.el - a.el)

  const cloud = THREE.MathUtils.clamp(weather?.cloudCover ?? 0, 0, 1)
  const wet = weather && weather.precipitation !== 'none' ? Math.min(1, 0.5 + weather.precipitationMmH / 4) : 0
  const grey = Math.min(1, cloud + 0.3 * wet)

  // By day the light is the sun; once it is well below the horizon, the moon opposite it.
  const sunUp = sunElevationDeg > -4
  const lightDir = sunUp
    ? skyVector(Math.max(MIN_LIGHT_ELEVATION_DEG, sunElevationDeg), sunAzimuthDeg)
    : skyVector(MOON_ELEVATION_DEG, sunAzimuthDeg + 180)

  let fog = BASE_FOG * (1 + 0.8 * grey)
  if (weather?.precipitation === 'rain') fog *= 1 + wet
  if (weather?.precipitation === 'snow') fog *= 1 + 1.5 * wet
  if (weather?.fog) fog *= 4

  return {
    skyTop: overcast(lerpHex(a.top, b.top, t), grey),
    skyHorizon: overcast(lerpHex(a.horizon, b.horizon, t), grey),
    skyBottom: overcast(lerpHex(a.bottom, b.bottom, t), grey),
    cloudCover: cloud,
    sunGlow: smoothstep(-4, 2, sunElevationDeg) * (1 - 0.9 * grey),
    skyDir: skyVector(sunElevationDeg, sunAzimuthDeg),
    lightDir,
    lightColor: lerpHex(a.light, b.light, t),
    lightIntensity: lerp(a.lightI, b.lightI, t) * (1 - 0.75 * grey),
    hemiSky: overcast(lerpHex(a.hemiSky, b.hemiSky, t), grey),
    hemiGround: lerpHex(a.hemiGround, b.hemiGround, t),
    hemiIntensity: lerp(a.hemiI, b.hemiI, t) * (1 - 0.15 * grey),
    ambient: lerp(a.ambient, b.ambient, t) + 0.12 * grey,
    fogDensity: Math.min(fog, 0.02),
    mist: weather?.fog ? 1 : 0,
    exposure: lerp(a.exposure, b.exposure, t),
  }
}
