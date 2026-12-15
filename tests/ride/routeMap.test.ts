import { describe, expect, it } from 'vitest'
import { MAP_AHEAD_M, MAP_BEHIND_M, fitFrame, roadWindow, scaleBar } from '../../src/ride/routeMap'
import { PRESETS } from '../../src/route/presets'
import { sampleRoute } from '../../src/route/RouteBuilder'

const stelvio = PRESETS.find((p) => p.id === 'stelvio')!

describe('route map', () => {
  it('fits the points inside the padding, centred, north up and east right', () => {
    const pts = [{ x: 0, z: 0 }, { x: 1000, z: 0 }, { x: 1000, z: 500 }]
    const f = fitFrame(pts, 400, 40)
    expect(f.pxPerM).toBeCloseTo(320 / 1000)
    expect(f.project({ x: 0, z: 0 })).toEqual([40, 280])
    expect(f.project({ x: 1000, z: 500 })).toEqual([360, 120])
  })

  it('does not zoom in past the minimum span, nor divide by zero on one point', () => {
    expect(fitFrame([{ x: 0, z: 0 }, { x: 100, z: 0 }], 400, 40, 500).pxPerM).toBeCloseTo(320 / 500)
    expect(Number.isFinite(fitFrame([{ x: 5, z: 5 }], 400, 40).pxPerM)).toBe(true)
  })

  it('frames the road from a little behind the rider to a couple of km ahead', () => {
    const atM = 16_140
    const here = sampleRoute(stelvio.points, atM)
    const win = roadWindow(stelvio.points, atM, here)
    const ds = stelvio.points.filter((p) => win.includes(p)).map((p) => p.distanceFromStartM)
    expect(Math.min(...ds)).toBeGreaterThanOrEqual(atM - MAP_BEHIND_M)
    expect(Math.min(...ds)).toBeLessThan(atM - MAP_BEHIND_M + 50)
    expect(Math.max(...ds)).toBeLessThanOrEqual(atM + MAP_AHEAD_M)
    expect(Math.max(...ds)).toBeGreaterThan(atM + MAP_AHEAD_M - 50)
    expect(win.at(-1)).toBe(here)
  })

  it('zooms in on the Stelvio hairpins and out on the valley road below them', () => {
    const pxPerMAt = (atM: number) => fitFrame(roadWindow(stelvio.points, atM, sampleRoute(stelvio.points, atM)), 400, 44, 500).pxPerM
    const valley = scaleBar(pxPerMAt(2000), 120, 'metric')
    const hairpins = scaleBar(pxPerMAt(22_000), 120, 'metric')
    expect(valley.lengthM).toBeGreaterThan(hairpins.lengthM)
  })

  it('picks the longest round scale bar that fits, in the rider’s units', () => {
    expect(scaleBar(0.1, 120, 'metric')).toEqual({ lengthM: 1000, label: '1 km' })
    expect(scaleBar(0.5, 120, 'metric')).toEqual({ lengthM: 200, label: '200 m' })
    expect(scaleBar(10, 120, 'metric').label).toBe('100 m') // nothing fits: the shortest
    expect(scaleBar(0.1, 120, 'imperial').label).toBe('½ mi')
    expect(scaleBar(0.5, 120, 'imperial').label).toBe('200 yd')
  })
})
