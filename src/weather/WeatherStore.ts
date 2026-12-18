import { create } from 'zustand'
import { fetchWeather, type Weather } from './weather'

interface WeatherState {
  weather: Weather | null // null: off, loading or unavailable; the world rides in clear air
  status: 'off' | 'loading' | 'live' | 'unavailable'
  /** Looks up the current weather at the route; a failure leaves clear weather. */
  load: (lat: number, lon: number) => Promise<void>
  useSnapshot: (weather: Weather | null) => void
  clear: () => void
}

let request = 0

export const WeatherStore = create<WeatherState>((set) => ({
  weather: null,
  status: 'off',
  load: async (lat, lon) => {
    const id = ++request
    set({ weather: null, status: 'loading' })
    try {
      const weather = await fetchWeather(lat, lon)
      if (id === request) set({ weather, status: 'live' })
    } catch (e) {
      console.warn('Weather lookup failed:', e)
      if (id === request) set({ weather: null, status: 'unavailable' })
    }
  },
  useSnapshot: (weather) => {
    request++
    set({ weather, status: weather ? 'live' : 'unavailable' })
  },
  clear: () => {
    request++
    set({ weather: null, status: 'off' })
  },
}))
