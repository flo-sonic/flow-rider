import { create } from 'zustand'
import { bridge } from '../bridge'
import { linkStrava, parseRides, removeRide, upsertRide, type RideRecord } from './history'

const LOCAL_KEY = 'spinroad.rides'

interface HistoryState {
  rides: RideRecord[]
  loaded: boolean
  load: () => Promise<void>
  save: (record: RideRecord) => Promise<void>
  remove: (id: string) => Promise<void>
  linkStrava: (id: string, activityId: string) => Promise<void>
}

let loading: Promise<void> | null = null
let writes: Promise<unknown> = Promise.resolve()

async function readStored(): Promise<unknown> {
  if (bridge) return bridge.loadRides() // userData/rides.json
  try {
    return JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '[]')
  } catch {
    return []
  }
}

async function writeStored(rides: RideRecord[]): Promise<void> {
  if (bridge) await bridge.saveRides(rides)
  else localStorage.setItem(LOCAL_KEY, JSON.stringify(rides))
}

export const HistoryStore = create<HistoryState>((set, get) => {
  /**
   * Applies `change` to the stored list. Always loads first (saving before the history is
   * loaded would overwrite it) and runs one write at a time.
   */
  const mutate = (change: (rides: RideRecord[]) => RideRecord[]) => {
    const run = async () => {
      await get().load()
      const rides = change(get().rides)
      set({ rides })
      await writeStored(rides)
    }
    const p = writes.then(run, run)
    writes = p.catch(() => undefined)
    return p
  }

  return {
    rides: [],
    loaded: false,
    load: () => {
      loading ??= readStored().then(
        (raw) => set({ rides: parseRides(raw), loaded: true }),
        (e) => {
          loading = null // allow a retry; never save over a history we could not read
          throw e
        },
      )
      return loading
    },
    save: (record) => mutate((rides) => upsertRide(rides, record)),
    remove: (id) => mutate((rides) => removeRide(rides, id)),
    linkStrava: (id, activityId) => mutate((rides) => linkStrava(rides, id, activityId)),
  }
})
