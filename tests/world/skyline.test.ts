import { describe, expect, it } from 'vitest'
import { PRESETS } from '../../src/route/presets'
import { decodeSkyline, encodeSkyline, sampleGrid, skylineBounds, terrariumHeight, toPixel } from '../../src/world/skyline'

describe('skyline grid', () => {
  const route = [{ lat: 45, lon: 6 }, { lat: 45.1, lon: 6.1 }]
  const b = skylineBounds(route)

  it('reaches 35 km past the route with nodes ~400 m apart', () => {
    expect((b.north - 45.1) * 111.195).toBeCloseTo(35, 0)
    expect((6 - b.west) * 111.195 * Math.cos((45 * Math.PI) / 180)).toBeCloseTo(35, 0)
    expect(b.rows).toBe(Math.ceil(((b.north - b.south) * 111_195) / 400) + 1)
  })

  it('decodes Terrarium pixels', () => {
    expect(terrariumHeight(128, 0, 0)).toBe(0)
    expect(terrariumHeight(135, 120, 128)).toBe(7 * 256 + 120.5)
  })

  it('maps lat/lon to web-mercator pixels', () => {
    expect(toPixel(0, 0, 0)).toEqual([128, 128])
    expect(toPixel(0, 180, 1)[0]).toBe(512)
  })

  it('samples bilinearly and survives the base64 round trip', () => {
    const grid = sampleGrid(b, (px) => px / 10) // height rises to the east
    const row = Array.from(grid.heights.slice(0, grid.cols))
    expect(row.every((h, i) => i === 0 || h >= row[i - 1])).toBe(true)
    const back = decodeSkyline(encodeSkyline(grid))!
    expect(back.heights).toEqual(grid.heights)
    expect(back.cols).toBe(grid.cols)
    expect(decodeSkyline({ ...encodeSkyline(grid), rows: 3 })).toBeNull()
  })

  it('the baked presets match their routes', async () => {
    const files = import.meta.glob<Parameters<typeof decodeSkyline>[0]>('../../src/route/presets/skyline/*.json', { import: 'default', eager: true })
    for (const p of PRESETS) {
      const file = files[`../../src/route/presets/skyline/${p.id}.json`]
      expect(file, p.id).toBeDefined()
      const grid = decodeSkyline(file)!
      expect(grid.cols).toBe(skylineBounds(p.points).cols)
      expect(grid.rows).toBe(skylineBounds(p.points).rows)
    }
    // Alpe d'Huez sees the Écrins: over 3,500 m somewhere on its horizon.
    const alpe = decodeSkyline(files['../../src/route/presets/skyline/alpe-dhuez.json'])!
    expect(Math.max(...alpe.heights)).toBeGreaterThan(3500)
  })
})
