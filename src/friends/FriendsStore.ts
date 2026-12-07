import { create } from 'zustand'
import { bridge, bridgeError, type FriendsStatus } from '../bridge'

interface FriendsState {
  /** null until loaded, or when running outside the desktop app */
  status: FriendsStatus | null
  busy: boolean
  error: string | null
  load: () => Promise<void>
  join: (server: string, name: string, invite: string) => Promise<void>
  leave: () => Promise<void>
}

/** Membership of a friends server (shared ghosts, leaderboards). The token stays in the main process. */
export const FriendsStore = create<FriendsState>((set) => {
  const run = async (op: () => Promise<FriendsStatus>) => {
    set({ busy: true, error: null })
    try {
      set({ status: await op() })
    } catch (e) {
      set({ error: bridgeError(e) })
    } finally {
      set({ busy: false })
    }
  }
  return {
    status: null,
    busy: false,
    error: null,
    load: async () => {
      if (bridge) set({ status: await bridge.friendsStatus() })
    },
    join: (server, name, invite) => (bridge ? run(() => bridge!.friendsJoin(server, name, invite)) : Promise.resolve()),
    leave: () => (bridge ? run(() => bridge!.friendsLeave()) : Promise.resolve()),
  }
})
