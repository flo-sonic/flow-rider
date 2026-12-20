import { create } from 'zustand'
import { bridge, bridgeError, type PhonePair, type PhoneStatus } from '../bridge'
import { FriendsStore } from '../friends/FriendsStore'
import { HistoryStore } from '../ride/HistoryStore'
import { ImportedRoutes } from '../route/ImportedRoutes'
import { SettingsStore } from '../settings/SettingsStore'
import { phoneSnapshot } from './model'

interface PhoneState extends PhoneStatus {
  pair: PhonePair | null
  syncedAt: number | null
  busy: boolean
  syncing: boolean
  error: string | null
  load: () => Promise<void>
  makePair: () => Promise<void>
  setIncludeRoutes: (value: boolean) => Promise<void>
  disable: () => Promise<void>
  sync: () => void
}

let timer: ReturnType<typeof setTimeout> | undefined
let pending = false

/** The Mac is the source of truth. Send complete summaries so deletions sync too. */
async function upload() {
  const api = bridge
  const state = PhoneStore.getState()
  if (!api || !state.enabled || state.busy || state.syncing || !pending) return
  pending = false
  PhoneStore.setState({ syncing: true, error: null })
  try {
    await HistoryStore.getState().load()
    const { includeRoutes } = PhoneStore.getState()
    const snapshot = phoneSnapshot(
      HistoryStore.getState().rides,
      includeRoutes ? ImportedRoutes.getState().routes : [],
      SettingsStore.getState(),
    )
    const result = await api.phoneSync(snapshot)
    if (result && PhoneStore.getState().enabled) PhoneStore.setState({ syncedAt: result.syncedAt })
  } catch (e) {
    if (PhoneStore.getState().enabled) PhoneStore.setState({ error: bridgeError(e) })
  } finally {
    PhoneStore.setState({ syncing: false })
    if (pending) void upload()
  }
}

export const PhoneStore = create<PhoneState>((set, get) => {
  const change = async (action: () => Promise<void>) => {
    if (!bridge || get().busy) return
    set({ busy: true, error: null })
    try {
      await action()
    } catch (e) {
      set({ error: bridgeError(e) })
    } finally {
      set({ busy: false })
      if (pending) void upload()
    }
  }

  return {
    enabled: false, includeRoutes: false, pair: null, syncedAt: null, busy: false, syncing: false, error: null,
    load: async () => {
      if (!bridge) return
      const status = await bridge.phoneStatus()
      set(status)
      if (status.enabled) get().sync()
    },
    makePair: () => change(async () => {
      const pair = await bridge!.phonePair()
      set({ ...(await bridge!.phoneStatus()), pair })
      get().sync()
    }),
    setIncludeRoutes: (value) => change(async () => {
      set(await bridge!.phoneIncludeRoutes(value))
      get().sync()
    }),
    disable: () => change(async () => {
      set({ ...(await bridge!.phoneDisable()), pair: null, syncedAt: null })
      pending = false
    }),
    sync: () => {
      if (!get().enabled) return
      pending = true
      clearTimeout(timer)
      timer = setTimeout(() => void upload(), 300)
    },
  }
})

export function startPhoneSync() {
  if (!bridge) return
  const store = PhoneStore.getState()
  void store.load().catch(() => {})
  HistoryStore.subscribe((next, prev) => { if (next.rides !== prev.rides) store.sync() })
  ImportedRoutes.subscribe((next, prev) => {
    if (PhoneStore.getState().includeRoutes && next.routes !== prev.routes) store.sync()
  })
  SettingsStore.subscribe((next, prev) => {
    if (next.units !== prev.units || next.theme !== prev.theme || next.weeklyGoal !== prev.weeklyGoal || next.ftpW !== prev.ftpW) store.sync()
  })
  FriendsStore.subscribe((next, prev) => {
    if (prev.status?.joined && !next.status?.joined) {
      pending = false
      PhoneStore.setState({ enabled: false, includeRoutes: false, pair: null, syncedAt: null, error: null })
    }
  })
  window.addEventListener('online', store.sync)
}
