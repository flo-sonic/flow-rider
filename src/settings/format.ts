import type { Settings } from './SettingsStore'

// Display helpers
export const fmtSpeed = (ms: number, u: Settings['units']) => (u === 'metric' ? ms * 3.6 : ms * 2.236936)
export const speedUnit = (u: Settings['units']) => (u === 'metric' ? 'km/h' : 'mph')
export const fmtDistance = (m: number, u: Settings['units']) => (u === 'metric' ? m / 1000 : m / 1609.344)
export const distanceUnit = (u: Settings['units']) => (u === 'metric' ? 'km' : 'mi')
export const fmtElevation = (m: number, u: Settings['units']) => (u === 'metric' ? m : m * 3.28084)
export const elevationUnit = (u: Settings['units']) => (u === 'metric' ? 'm' : 'ft')

export function fmtDuration(totalS: number): string {
  const s = Math.floor(totalS)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`
}
