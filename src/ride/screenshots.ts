import { create } from 'zustand'

// Screenshots of the ride screen (3D world and HUD), for the athlete to add to the Strava
// activity themselves: Strava's API takes activity files only, no photos. Like Zwift, a few
// are taken automatically during the ride; the rider can take more with a key.

export const FIRST_AUTO_SHOT_S = 2 * 60
export const AUTO_SHOT_EVERY_S = 10 * 60
export const MAX_AUTO_SHOTS = 6
export const MAX_SHOTS = 20 // automatic and manual together, so memory stays bounded

/** Moving time of the next automatic screenshot, or null once enough have been taken. */
export function nextAutoShotS(autoTaken: number): number | null {
  return autoTaken < MAX_AUTO_SHOTS ? FIRST_AUTO_SHOT_S + autoTaken * AUTO_SHOT_EVERY_S : null
}

export interface Screenshot {
  id: number
  atS: number // moving time when it was taken
  auto: boolean
  jpeg: Uint8Array
  url: string // object URL, for thumbnails
}

interface ScreenshotState {
  shots: Screenshot[]
  add: (jpeg: Uint8Array, atS: number, auto: boolean) => void
  clear: () => void
}

let nextId = 1

export const ScreenshotStore = create<ScreenshotState>((set, get) => ({
  shots: [],
  add: (jpeg, atS, auto) => {
    if (get().shots.length >= MAX_SHOTS) return
    const url = URL.createObjectURL(new Blob([jpeg as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }))
    set((s) => ({ shots: [...s.shots, { id: nextId++, atS, auto, jpeg, url }] }))
  },
  clear: () => {
    for (const s of get().shots) URL.revokeObjectURL(s.url)
    set({ shots: [] })
  },
}))
