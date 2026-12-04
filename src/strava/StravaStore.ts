import { create } from 'zustand'
import { bridge, bridgeError, type StravaStatus } from '../bridge'

interface StravaState {
  /** null until loaded, or when running outside the desktop app */
  status: StravaStatus | null
  connecting: boolean
  error: string | null
  load: () => Promise<void>
  connect: (clientId: string, clientSecret: string) => Promise<boolean>
  disconnect: () => Promise<void>
}

/** Strava connection status. Credentials and tokens stay in the main process. */
export const StravaStore = create<StravaState>((set) => ({
  status: null,
  connecting: false,
  error: null,

  load: async () => {
    if (bridge) set({ status: await bridge.stravaStatus() })
  },

  connect: async (clientId, clientSecret) => {
    if (!bridge) return false
    set({ connecting: true, error: null })
    try {
      set({ status: await bridge.stravaConnect(clientId, clientSecret) })
      return true
    } catch (e) {
      set({ error: bridgeError(e) })
      return false
    } finally {
      set({ connecting: false })
    }
  },

  disconnect: async () => {
    if (bridge) set({ status: await bridge.stravaDisconnect(), error: null })
  },
}))
