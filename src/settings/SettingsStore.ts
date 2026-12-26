import { create } from 'zustand'
import { bridge } from '../bridge'
import type { PhysicsConfig } from '../physics/SpeedModel'
import type { WeeklyGoal } from '../ride/weeklyGoal'
import type { HudField } from './hudFields'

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
  firstRunDone: boolean // the welcome flow has been completed or skipped
  raceRadio: boolean // a team director's announcements during rides
  radioVoice: string // speech voice for the race radio; '' = the most natural one installed
  hudHidden: HudField[] // rides: the parts of the HUD the rider has switched off
  ridePlanPowerW: number | null
  weeklyGoal: WeeklyGoal | null
  trainingIntensity: Record<string, number> // per training id: the intensity the next one starts at (absent = 100 %)
}

const DEFAULTS: Settings = {
  riderMassKg: 75, bikeMassKg: 8, cdaPreset: 'hoods', units: 'metric', theme: 'dark', ftpW: 200, ergMode: true, maxHrBpm: 0, liveWorld: true, firstRunDone: false, raceRadio: true, radioVoice: '', hudHidden: [], ridePlanPowerW: null, weeklyGoal: null, trainingIntensity: {},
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
      if (saved && typeof saved === 'object') {
        // Until the ride display settings, only the clock could be hidden, with its own setting.
        const { hideClock, ...rest } = saved as Partial<Settings> & { hideClock?: boolean }
        set({ ...DEFAULTS, ...(hideClock && { hudHidden: ['clock'] }), ...rest })
      }
    } catch {
      // unreadable settings: start from the defaults
    }
    set({ loaded: true })
  },
}))

export function physicsConfig(s: Pick<Settings, 'riderMassKg' | 'bikeMassKg' | 'cdaPreset'> = SettingsStore.getState()): PhysicsConfig {
  return { riderMassKg: s.riderMassKg, bikeMassKg: s.bikeMassKg, CdA: CDA_PRESETS[s.cdaPreset], Crr: 0.004 }
}

export { fmtSpeed, speedUnit, fmtDistance, distanceUnit, fmtElevation, elevationUnit, fmtDuration } from './format'
