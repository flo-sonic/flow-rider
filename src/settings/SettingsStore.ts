import { create } from 'zustand'
import { bridge } from '../bridge'
import type { PhysicsConfig } from '../physics/SpeedModel'
import type { WeeklyGoal } from '../ride/weeklyGoal'

export const CDA_PRESETS = { upright: 0.4, hoods: 0.32, drops: 0.28, tt: 0.23 } as const
export type CdaPreset = keyof typeof CDA_PRESETS

export interface Settings {
  riderMassKg: number
  bikeMassKg: number
  cdaPreset: CdaPreset
  units: 'metric' | 'imperial'
  theme: 'dark' | 'light'
  ftpW: number // functional threshold power; training targets are % of it
  ergMode: boolean // trainings: the trainer holds the target power instead of simulating the road
  maxHrBpm: number // for heart-rate zones; 0 = not set
  liveWorld: boolean // the ride's sky follows the real time of day and weather (and wind) at the route
  legacyWorlds: string[]
  landscapePerformance: boolean
  firstRunDone: boolean // the welcome flow has been completed or skipped
  raceRadio: boolean // a team director's announcements during rides
  radioVoice: string // speech voice for the race radio; '' = the most natural one installed
  hideClock: boolean // rides: the HUD leaves out the time ridden (top left)
  weeklyGoal: WeeklyGoal | null
  trainingIntensity: Record<string, number> // per training id: the intensity the next one starts at (absent = 100 %)
}

const DEFAULTS: Settings = {
  riderMassKg: 75, bikeMassKg: 8, cdaPreset: 'hoods', units: 'metric', theme: 'dark', ftpW: 200, ergMode: true, maxHrBpm: 0, liveWorld: true, landscapePerformance: false, legacyWorlds: [], firstRunDone: false, raceRadio: true, radioVoice: '', hideClock: false, weeklyGoal: null, trainingIntensity: {},
}
const LOCAL_KEY = 'spinroad.settings'

interface SettingsState extends Settings {
  loaded: boolean
  update: (patch: Partial<Settings>) => void
  load: () => Promise<void>
}

export const SettingsStore = create<SettingsState>((set, get) => ({
  ...DEFAULTS,
  loaded: false,
  update: (patch) => {
    set(patch)
    const s = get()
    const settings = Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, s[k as keyof Settings]])) as unknown as Settings
    if (bridge) void bridge.saveSettings(settings) // userData/settings.json
    else {
      try {
        localStorage.setItem(LOCAL_KEY, JSON.stringify(settings))
      } catch {
        // storage blocked: settings last for this session only
      }
    }
  },
  load: async () => {
    try {
      const saved = bridge ? await bridge.loadSettings() : JSON.parse(localStorage.getItem(LOCAL_KEY) ?? 'null')
      if (saved && typeof saved === 'object') set({ ...DEFAULTS, ...(saved as Partial<Settings>) })
    } catch {
      // unreadable settings: start from the defaults
    }
    set({ loaded: true })
  },
}))

export function physicsConfig(s: Pick<Settings, 'riderMassKg' | 'bikeMassKg' | 'cdaPreset'> = SettingsStore.getState()): PhysicsConfig {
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
