// ESA WorldCover 2021 v200 land cover for imported routes, read straight from its cloud-optimised
// GeoTIFFs by byte range (the bucket sends no CORS headers, so the main process fetches).
// Each 3° tile is 36000² pixels of 10 m classes in 1024² deflate blocks; only the blocks
// under a route are fetched, and kept compressed on disk.
import { inflateSync } from 'node:zlib'

export const BLOCK = 1024
export const tileUrl = (name) =>
  `https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_${name}_Map.tif`

/** Tile name for the 3° cell holding a point, as in scripts/world_inputs.py. */
export function tileName(lat, lon) {
  const y = 3 * Math.floor(lat / 3), x = 3 * Math.floor(lon / 3)
  return `${y >= 0 ? 'N' : 'S'}${String(Math.abs(y)).padStart(2, '0')}${x >= 0 ? 'E' : 'W'}${String(Math.abs(x)).padStart(3, '0')}`
}

/**
 * The full-resolution image's layout from a classic little-endian TIFF. `read(offset, length)`
 * returns bytes from the file.
 */
export async function readLayout(read) {
  let head = await read(0, 65536)
  const view = () => new DataView(head.buffer, head.byteOffset, head.byteLength)
  let v = view()
  if (v.getUint16(0) !== 0x4949 || v.getUint16(2, true) !== 42) throw Error('Unsupported land-cover file')
  const ifd = v.getUint32(4, true)
  const count = v.getUint16(ifd, true)
  const tags = new Map()
  for (let i = 0; i < count; i++) {
    const at = ifd + 2 + i * 12
    tags.set(v.getUint16(at, true), { type: v.getUint16(at + 2, true), n: v.getUint32(at + 4, true), at: at + 8 })
  }
  const SIZE = { 3: 2, 4: 4 }
  async function values(tag) {
    const t = tags.get(tag)
    if (!t) return undefined
    const size = SIZE[t.type]
    if (!size) throw Error(`Unsupported TIFF field type ${t.type}`)
    let bytes = head, start = t.at
    if (size * t.n > 4) {
      start = v.getUint32(t.at, true)
      if (start + size * t.n > head.byteLength) { bytes = await read(start, size * t.n); start = 0 }
    }
    const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    return Array.from({ length: t.n }, (_, i) => size === 2 ? d.getUint16(start + i * 2, true) : d.getUint32(start + i * 4, true))
  }
  const [width] = await values(256), [height] = await values(257)
  const [tileW] = await values(322), [tileH] = await values(323)
  const [compression] = await values(259)
  const [predictor = 1] = (await values(317)) ?? []
  const offsets = await values(324), counts = await values(325)
  if (tileW !== BLOCK || tileH !== BLOCK || (compression !== 8 && compression !== 32946) || predictor !== 1)
    throw Error('Unexpected land-cover layout')
  return { width, height, across: Math.ceil(width / BLOCK), offsets, counts }
}

/** One block's classes (BLOCK² bytes, row major), from its compressed bytes. */
export function decodeBlock(compressed) {
  const out = inflateSync(compressed)
  if (out.length !== BLOCK * BLOCK) throw Error('Corrupt land-cover block')
  return new Uint8Array(out.buffer, out.byteOffset, out.length)
}

/**
 * A reader of blocks by tile name and block column/row; null where WorldCover has no tile (open sea).
 * `fetchRange(url, offset, length)` resolves to bytes, or null for a missing file. `store` keeps
 * compressed blocks between sessions.
 */
export function landCoverReader(fetchRange, store) {
  const layouts = new Map()
  const layout = (name) => {
    if (!layouts.has(name)) {
      const url = tileUrl(name)
      const job = (async () => {
        const first = await fetchRange(url, 0, 1)
        if (!first) return null
        return readLayout(async (offset, length) => {
          const bytes = await fetchRange(url, offset, length)
          if (!bytes) throw Error(`Land cover ${name} unavailable`)
          return bytes
        })
      })()
      job.catch(() => layouts.delete(name))
      layouts.set(name, job)
    }
    return layouts.get(name)
  }
  return async (name, col, row) => {
    const key = `${name}-${col}-${row}`
    let compressed = await store.read(key)
    if (!compressed) {
      const l = await layout(name)
      if (!l) return null
      const i = row * l.across + col
      if (!(i >= 0 && i < l.offsets.length)) throw Error(`No land-cover block ${key}`)
      compressed = await fetchRange(tileUrl(name), l.offsets[i], l.counts[i])
      if (!compressed) throw Error(`Land cover ${key} unavailable`)
      await store.write(key, compressed)
    }
    return decodeBlock(compressed)
  }
}
