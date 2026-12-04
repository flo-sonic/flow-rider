import { create } from 'zustand'
import { bridge } from '../bridge'
import type { PhysicsConfig } from '../physics/SpeedModel'

export const CDA_PRESETS = { upright: 0.4, hoods: 0.32, drops: 0.28, tt: 0.23 } as const
export type CdaPreset = keyof typeof CDA_PRESETS

export interface Settings {
  riderMassKg: number
  bikeMassKg: number
  cdaPreset: CdaPreset
  units: 'metric' | 'imperial'
}

const DEFAULTS: Settings = { riderMassKg: 75, bikeMassKg: 8, cdaPreset: 'hoods', units: 'metric' }
const LOCAL_KEY = 'spinroad.settings'

interface SettingsState extends Settings {
  update: (patch: Partial<Settings>) => void
  load: () => Promise<void>
}

export const SettingsStore = create<SettingsState>((set, get) => ({
  ...DEFAULTS,
  update: (patch) => {
    set(patch)
    const { riderMassKg, bikeMassKg, cdaPreset, units } = get()
    const settings: Settings = { riderMassKg, bikeMassKg, cdaPreset, units }
    if (bridge) void bridge.saveSettings(settings) // userData/settings.json
    else localStorage.setItem(LOCAL_KEY, JSON.stringify(settings))
  },
  load: async () => {
    const saved = bridge ? await bridge.loadSettings() : JSON.parse(localStorage.getItem(LOCAL_KEY) ?? 'null')
    if (saved && typeof saved === 'object') set({ ...DEFAULTS, ...(saved as Partial<Settings>) })
  },
}))

export function physicsConfig(s: Settings = SettingsStore.getState()): PhysicsConfig {
  return { riderMassKg: s.riderMassKg, bikeMassKg: s.bikeMassKg, CdA: CDA_PRESETS[s.cdaPreset], Crr: 0.004 }
}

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
