// Real terrain far beyond the streamed world: a coarse height grid (400 m) reaching 35 km
// past the route on every side, from the same AWS Open Data terrain tiles as the preset
// routes' elevation. Presets ship with it baked (scripts/gen-skyline.py); imported routes
// fetch it once and keep it in the app's cache.
import { bridge } from '../bridge'

export interface SkylineGrid {
  south: number; west: number; north: number; east: number // degrees
  cols: number; rows: number // grid nodes; row 0 is the south edge, column 0 the west edge
  heights: Int16Array // metres, rows × cols
}

/** As stored: heights as base64 little-endian int16. */
export interface SkylineFile { south: number; west: number; north: number; east: number; cols: number; rows: number; heights: string }

export const SKYLINE_MARGIN_M = 35_000
export const SKYLINE_CELL_M = 400
export const SKYLINE_ZOOM = 9 // ~220 m per pixel at 45° N
const EARTH_RADIUS_M = 6371008.8
const deg = (m: number) => (m / EARTH_RADIUS_M) * (180 / Math.PI)

/** The grid around a route: its bounding box plus the margin, with ~400 m between nodes. */
export function skylineBounds(points: { lat: number; lon: number }[]): Omit<SkylineGrid, 'heights'> {
  const lats = points.map((p) => p.lat)
  const lons = points.map((p) => p.lon)
  const midLat = (Math.min(...lats) + Math.max(...lats)) / 2
  const cosLat = Math.cos((midLat * Math.PI) / 180)
  const south = Math.min(...lats) - deg(SKYLINE_MARGIN_M)
  const north = Math.max(...lats) + deg(SKYLINE_MARGIN_M)
  const west = Math.min(...lons) - deg(SKYLINE_MARGIN_M) / cosLat
  const east = Math.max(...lons) + deg(SKYLINE_MARGIN_M) / cosLat
  const rows = Math.ceil((((north - south) * Math.PI) / 180) * EARTH_RADIUS_M / SKYLINE_CELL_M) + 1
  const cols = Math.ceil((((east - west) * Math.PI) / 180) * EARTH_RADIUS_M * cosLat / SKYLINE_CELL_M) + 1
  return { south, west, north, east, cols, rows }
}

export function encodeSkyline(g: SkylineGrid): SkylineFile {
  const bytes = new Uint8Array(g.heights.buffer, g.heights.byteOffset, g.heights.byteLength)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return { south: g.south, west: g.west, north: g.north, east: g.east, cols: g.cols, rows: g.rows, heights: btoa(bin) }
}

export function decodeSkyline(f: SkylineFile): SkylineGrid | null {
  try {
    const bin = atob(f.heights)
    if (bin.length !== f.rows * f.cols * 2) return null
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const heights = new Int16Array(f.rows * f.cols)
    const view = new DataView(bytes.buffer)
    for (let i = 0; i < heights.length; i++) heights[i] = view.getInt16(i * 2, true)
    return { south: f.south, west: f.west, north: f.north, east: f.east, cols: f.cols, rows: f.rows, heights }
  } catch {
    return null
  }
}

/** Terrarium PNG encoding: height = R·256 + G + B/256 − 32768 metres. */
export const terrariumHeight = (r: number, g: number, b: number) => r * 256 + g + b / 256 - 32768

/** Global pixel coordinates (web mercator) of a point at a zoom level. */
export function toPixel(lat: number, lon: number, zoom: number): [number, number] {
  const n = 256 * 2 ** zoom
  const phi = (lat * Math.PI) / 180
  return [((lon + 180) / 360) * n, ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * n]
}

/** Samples the grid's nodes bilinearly from a height lookup in global pixel coordinates. */
export function sampleGrid(bounds: Omit<SkylineGrid, 'heights'>, heightAtPixel: (px: number, py: number) => number, zoom = SKYLINE_ZOOM): SkylineGrid {
  const heights = new Int16Array(bounds.rows * bounds.cols)
  for (let r = 0; r < bounds.rows; r++) {
    const lat = bounds.south + ((bounds.north - bounds.south) * r) / (bounds.rows - 1)
    for (let c = 0; c < bounds.cols; c++) {
      const lon = bounds.west + ((bounds.east - bounds.west) * c) / (bounds.cols - 1)
      const [px, py] = toPixel(lat, lon, zoom)
      const x0 = Math.floor(px - 0.5)
      const y0 = Math.floor(py - 0.5)
      const fx = px - 0.5 - x0
      const fy = py - 0.5 - y0
      const h = heightAtPixel(x0, y0) * (1 - fx) * (1 - fy) + heightAtPixel(x0 + 1, y0) * fx * (1 - fy) +
        heightAtPixel(x0, y0 + 1) * (1 - fx) * fy + heightAtPixel(x0 + 1, y0 + 1) * fx * fy
      heights[r * bounds.cols + c] = Math.max(-500, Math.min(9000, Math.round(h)))
    }
  }
  return { ...bounds, heights }
}

const tileUrl = (z: number, x: number, y: number) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`

/** Decoded heights of one 256 × 256 tile. */
export async function fetchTile(z: number, x: number, y: number): Promise<Float32Array> {
  const res = await fetch(tileUrl(z, x, y), { signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`Terrain tile ${z}/${x}/${y}: ${res.status}`)
  const bitmap = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  const canvas = new OffscreenCanvas(256, 256)
  const ctx = canvas.getContext('2d', { colorSpace: 'srgb' })!
  ctx.drawImage(bitmap, 0, 0)
  const px = ctx.getImageData(0, 0, 256, 256).data
  const out = new Float32Array(256 * 256)
  for (let i = 0; i < out.length; i++) out[i] = terrariumHeight(px[i * 4], px[i * 4 + 1], px[i * 4 + 2])
  return out
}

/** Downloads the tiles under the grid and samples it. */
async function downloadSkyline(bounds: Omit<SkylineGrid, 'heights'>): Promise<SkylineGrid> {
  const [x0, y1] = toPixel(bounds.south, bounds.west, SKYLINE_ZOOM).map((v) => Math.floor(v / 256))
  const [x1, y0] = toPixel(bounds.north, bounds.east, SKYLINE_ZOOM).map((v) => Math.floor(v / 256))
  const tiles = new Map<string, Float32Array>()
  const jobs: Promise<void>[] = []
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++) jobs.push(fetchTile(SKYLINE_ZOOM, x, y).then((t) => void tiles.set(`${x},${y}`, t)))
  await Promise.all(jobs)
  return sampleGrid(bounds, (px, py) => {
    const cx = Math.min(x1, Math.max(x0, Math.floor(px / 256)))
    const cy = Math.min(y1, Math.max(y0, Math.floor(py / 256)))
    const t = tiles.get(`${cx},${cy}`)!
    const ix = Math.min(255, Math.max(0, Math.floor(px - cx * 256)))
    const iy = Math.min(255, Math.max(0, Math.floor(py - cy * 256)))
    return t[iy * 256 + ix]
  })
}

const baked = import.meta.glob<SkylineFile>('../route/presets/skyline/*.json', { import: 'default' })

/**
 * The skyline for a route: baked with the presets, otherwise from the app's cache, otherwise
 * downloaded (and cached). Null when none can be had (offline): the world just ends in haze.
 */
export async function loadSkyline(points: { lat: number; lon: number }[], routeId?: string): Promise<SkylineGrid | null> {
  const bakedFile = routeId ? baked[`../route/presets/skyline/${routeId}.json`] : undefined
  if (bakedFile) return decodeSkyline(await bakedFile())
  const bounds = skylineBounds(points)
  const key = `skyline_${[bounds.south, bounds.west, bounds.north, bounds.east].map((v) => v.toFixed(3)).join('_')}`
  try {
    const cached = await bridge?.cacheRead(key)
    if (cached) return decodeSkyline(JSON.parse(cached) as SkylineFile)
  } catch {
    // unreadable cache entry: download again
  }
  try {
    const grid = await downloadSkyline(bounds)
    void bridge?.cacheWrite(key, JSON.stringify(encodeSkyline(grid))).catch(() => {})
    return grid
  } catch (e) {
    console.warn('Skyline unavailable:', e)
    return null
  }
}
