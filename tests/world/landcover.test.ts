import { describe, expect, it } from 'vitest'
import { deflateSync } from 'node:zlib'
import { landCoverReader, tileName, tileUrl } from '../../electron/landcover.mjs'

/** A classic little-endian TIFF of 2 × 1 deflate blocks of 1024², like WorldCover's layout. */
function tiff(fill: (block: number) => number) {
  const blocks = [0, 1].map(b => deflateSync(new Uint8Array(1024 * 1024).fill(fill(b))))
  const tags: [number, number, number, number[]][] = [
    [256, 3, 1, [2048]], [257, 3, 1, [1024]], [259, 3, 1, [8]], [322, 3, 1, [1024]], [323, 3, 1, [1024]],
    [324, 4, 2, []], [325, 4, 2, blocks.map(b => b.length)],
  ]
  const ifd = 8, arrays = ifd + 2 + tags.length * 12 + 4
  const data = arrays + 16
  tags[5][3] = [data, data + blocks[0].length]
  const out = new Uint8Array(data + blocks[0].length + blocks[1].length)
  const v = new DataView(out.buffer)
  v.setUint16(0, 0x4949); v.setUint16(2, 42, true); v.setUint32(4, ifd, true); v.setUint16(ifd, tags.length, true)
  let extra = arrays
  tags.forEach(([tag, type, n, values], i) => {
    const at = ifd + 2 + i * 12
    v.setUint16(at, tag, true); v.setUint16(at + 2, type, true); v.setUint32(at + 4, n, true)
    if (n === 1) { if (type === 3) v.setUint16(at + 8, values[0], true); else v.setUint32(at + 8, values[0], true) }
    else { v.setUint32(at + 8, extra, true); values.forEach((x, k) => v.setUint32(extra + 4 * k, x, true)); extra += 4 * n }
  })
  out.set(blocks[0], data); out.set(blocks[1], data + blocks[0].length)
  return out
}

describe('WorldCover blocks for imported routes', () => {
  it('names tiles like the offline bake, across the equator and the prime meridian', () => {
    expect(tileName(46.5, 10.4)).toBe('N45E009')
    expect(tileName(51.4, -0.3)).toBe('N51W003')
    expect(tileName(-33.9, 18.4)).toBe('S36E018')
    expect(tileUrl('N45E009')).toMatch(/ESA_WorldCover_10m_2021_v200_N45E009_Map\.tif$/)
  })

  it('reads single blocks by byte range, keeps them, and has none over the open sea', async () => {
    const file = tiff(b => (b ? 80 : 10))
    const ranges: [string, number, number][] = []
    const kept = new Map<string, Uint8Array>()
    const read = landCoverReader(async (url, offset, length) => {
      ranges.push([url, offset, length])
      return url.includes('N45E009') ? file.slice(offset, offset + length) : null
    }, { read: async key => kept.get(key) ?? null, write: async (key, bytes) => { kept.set(key, bytes) } })
    expect((await read('N45E009', 1, 0))!.every(c => c === 80)).toBe(true)
    expect((await read('N45E009', 0, 0))![123456]).toBe(10)
    expect([...kept.keys()]).toEqual(['N45E009-1-0', 'N45E009-0-0'])
    const fetched = ranges.length
    expect((await read('N45E009', 1, 0))![0]).toBe(80)
    expect(ranges.length).toBe(fetched) // from the store
    expect(await read('N42E003', 0, 0)).toBeNull()
  })
})
