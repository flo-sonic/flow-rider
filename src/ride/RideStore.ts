import type { ReadingSource } from '../sensors/DeviceStore'
import { create } from 'zustand'
import { startClimb, stepClimb, type Climb } from '../route/climbing'

// waiting: started, but the rider hasn't pedalled yet; autopaused: stopped riding (see autoPause.ts)
export type RideStatus = 'idle' | 'waiting' | 'riding' | 'paused' | 'autopaused' | 'finished'

export interface TickSample {
  dtS: number
  power: number
  speedMs: number
  cadence: number
  heartRate: number
  gradient: number
  distanceM: number
  elevationM: number
}

export interface RideState {
  status: RideStatus
  powerMissing: boolean
  powerSource: ReadingSource | null
  trainerControl: 'idle' | 'road' | 'erg' | 'flat' | 'unavailable'
  startedAtMs: number
  practiceStartS: number | null
  elapsedS: number // moving time (excludes pauses)
  distanceM: number
  speedMs: number
  power: number
  power1s: number // the HUD's big number: steady through a gear change, still quick to a sprint
  power3s: number
  cadence: number
  heartRate: number
  gradient: number
  elevationM: number
  elevationGainM: number
  powerSum: number // power x seconds, for the running average
  maxPower: number
  finishesS: number[] // moving time at each crossing of the finish line (the end of the route)
  addSample: (s: TickSample) => void
  setStatus: (s: RideStatus) => void
  crossFinish: (atS: number) => void
  reset: () => void
}

// Recent per-tick power for the 1 s and 3 s averages (kept outside the store: changes every frame).
let recent: { t: number; p: number }[] = []
// Climbing so far, counted as in climbing.ts (also outside the store).
let climb: Climb | null = null

const initial = {
  status: 'idle' as RideStatus,
  powerMissing: false,
  powerSource: null,
  trainerControl: 'idle' as const,
  startedAtMs: 0,
  practiceStartS: null,
  elapsedS: 0,
  distanceM: 0,
  speedMs: 0,
  power: 0,
  power1s: 0,
  power3s: 0,
  cadence: 0,
  heartRate: 0,
  gradient: 0,
  elevationM: 0,
  elevationGainM: 0,
  powerSum: 0,
  maxPower: 0,
  finishesS: [] as number[],
}

export const RideStore = create<RideState>((set, get) => ({
  ...initial,
  addSample: (s) => {
    const prev = get()
    const elapsedS = prev.elapsedS + s.dtS
    recent.push({ t: elapsedS, p: s.power })
    while (recent.length && recent[0].t < elapsedS - 3) recent.shift()
    const lastSecond = recent.filter((r) => r.t >= elapsedS - 1)
    climb = climb ? stepClimb(climb, s.elevationM) : startClimb(s.elevationM)
    set({
      elapsedS,
      distanceM: s.distanceM,
      speedMs: s.speedMs,
      power: s.power,
      power1s: lastSecond.reduce((a, r) => a + r.p, 0) / lastSecond.length,
      power3s: recent.reduce((a, r) => a + r.p, 0) / recent.length,
      cadence: s.cadence,
      heartRate: s.heartRate,
      gradient: s.gradient,
      elevationM: s.elevationM,
      elevationGainM: climb.gainM,
      powerSum: prev.powerSum + s.power * s.dtS,
      maxPower: Math.max(prev.maxPower, s.power),
    })
  },
  setStatus: (status) => set(status === 'riding' && !get().startedAtMs ? { status, startedAtMs: Date.now() } : { status }),
  crossFinish: (atS) => set({ finishesS: [...get().finishesS, atS] }),
  reset: () => {
    recent = []
    climb = null
    set(initial)
  },
}))
