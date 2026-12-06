import { beforeAll, describe, expect, it, vi } from 'vitest'

describe('ImportedRoutes', () => {
  const store = new Map<string, string>()
  beforeAll(() => {
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    })
  })

  it('renames a route and keeps the new name', async () => {
    const { ImportedRoutes } = await import('../../src/route/ImportedRoutes')
    const waypoints = [{ lat: 45, lon: 6, elevationM: 0 }, { lat: 45.01, lon: 6, elevationM: 10 }]
    ImportedRoutes.getState().add({ id: 'gpx-a', name: 'Mittagsradfahrt', subtitle: 'Imported from a.gpx', waypoints })

    ImportedRoutes.getState().rename('gpx-a', '  Home Round ')
    expect(ImportedRoutes.getState().routes[0].name).toBe('Home Round')
    expect(JSON.parse(store.get('spinroad.routes')!)[0].name).toBe('Home Round')

    ImportedRoutes.getState().rename('gpx-a', '   ')
    expect(ImportedRoutes.getState().routes[0].name).toBe('Home Round')
  })
})
