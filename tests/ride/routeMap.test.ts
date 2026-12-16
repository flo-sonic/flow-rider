import { describe, expect, it } from 'vitest'
import { fitFrame, scaleBar } from '../../src/ride/routeMap'
import { PRESETS } from '../../src/route/presets'

describe('route map', () => {
  it('fits the points inside the padding, centred, north up and east right', () => {
    const pts = [{ x: 0, z: 0 }, { x: 1000, z: 0 }, { x: 1000, z: 500 }]
    const f = fitFrame(pts, 400, 40)
    expect(f.pxPerM).toBeCloseTo(320 / 1000)
    expect(f.project({ x: 0, z: 0 })).toEqual([40, 280])
    expect(f.project({ x: 1000, z: 500 })).toEqual([360, 120])
  })

  it('does not divide by zero on one point', () => {
    expect(Number.isFinite(fitFrame([{ x: 5, z: 5 }], 400, 40).pxPerM)).toBe(true)
  })

  // The map framed only the road just ahead, so most of the route was off it and the rider could
  // not see how far along it they were.
  it.each(PRESETS.map((p) => [p.id, p.points] as const))('shows the whole of %s inside the padding', (_, points) => {
    const f = fitFrame(points, 400, 44)
    for (const p of points) {
      const [x, y] = f.project(p)
      expect(Math.min(x, y)).toBeGreaterThanOrEqual(44 - 1e-6)
      expect(Math.max(x, y)).toBeLessThanOrEqual(356 + 1e-6)
    }
  })

  it('picks the longest round scale bar that fits, in the rider’s units', () => {
    expect(scaleBar(0.1, 120, 'metric')).toEqual({ lengthM: 1000, label: '1 km' })
    expect(scaleBar(0.5, 120, 'metric')).toEqual({ lengthM: 200, label: '200 m' })
    expect(scaleBar(10, 120, 'metric').label).toBe('100 m') // nothing fits: the shortest
    expect(scaleBar(0.1, 120, 'imperial').label).toBe('½ mi')
    expect(scaleBar(0.5, 120, 'imperial').label).toBe('200 yd')
  })
})
