// Mapped landscapes for imported routes, made in the app the way scripts/gen-landscape.py and
// scripts/gen-relief.py bake the presets': Terrarium heights on a 24 m corridor grid, ESA
// WorldCover land cover counted over nine 8 m offsets, a ridge mesh reaching ~30 km out and
// a 2048² colour image of the medium distance. Pure apart from the injected tile sources.
import { fieldTint } from './fields'
import { rng } from './noise'
import type { EnvironmentStyle } from './environment/Environment'
import type { Raster } from './Landscape'
import type { RoutePoint } from '../route/RouteBuilder'

export interface BakeSources {
  /** Heights (m) of one 256² Terrarium tile, row major. */
  terrain(z: number, x: number, y: number): Promise<Float32Array>
  /** Classes of one 1024² WorldCover block; null where there is none (open sea). */
  landCover(name: string, col: number, row: number): Promise<Uint8Array | null>
}

const DEG = (Math.PI * 6371008.8) / 180 // metres per degree of latitude
const STEP_M = 24
const MARGIN_M = 2400 // gen-landscape.py: 100 cells
/** Larger routes take a coarser grid, keeping memory and downloads bounded. */
const MAX_CELLS = 4_000_000
const MAX_DENSE = 16_000_000
const ZOOM = 12
const FAR_ZOOM = 9
const RIDGE_REACH_M = 3400
const FRINGE = 48
export const RELIEF_PX = 2048

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

/** NumPy's rint, so heights match the offline bake to the metre. */
const roundHalfEven = (v: number) => {
  const r = Math.round(v)
  return r - v === 0.5 && r % 2 ? r - 1 : r
}

/** At most `limit` jobs at once. */
async function pool<T>(items: T[], limit: number, job: (item: T) => Promise<void>) {
  let next = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await job(items[next++])
  }))
}

/** Bilinear Terrarium heights on the lat × lon grid (row major, rows north to south as given). */
export async function sampleHeights(lats: ArrayLike<number>, lons: ArrayLike<number>, zoom: number, src: BakeSources): Promise<Int16Array> {
  const scale = 256 * 2 ** zoom
  const us = Float64Array.from(lons, lon => ((lon + 180) * scale) / 360 - 0.5)
  const vs = Float64Array.from(lats, lat => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * scale) / 2 - 0.5)
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity
  for (const u of us) { u0 = Math.min(u0, u); u1 = Math.max(u1, u) }
  for (const v of vs) { v0 = Math.min(v0, v); v1 = Math.max(v1, v) }
  const tx0 = Math.floor(u0 / 256), ty0 = Math.floor(v0 / 256)
  const across = Math.floor((u1 + 1) / 256) - tx0 + 1
  const down = Math.floor((v1 + 1) / 256) - ty0 + 1
  const tiles: Float32Array[] = new Array(across * down)
  const keys = Array.from({ length: across * down }, (_, i) => i)
  await pool(keys, 8, async i => { tiles[i] = await src.terrain(zoom, tx0 + (i % across), ty0 + Math.floor(i / across)) })
  const at = (x: number, y: number) => {
    const t = tiles[((y >> 8) - ty0) * across + (x >> 8) - tx0]
    return t[(y & 255) * 256 + (x & 255)]
  }
  const out = new Int16Array(lats.length * lons.length)
  for (let j = 0; j < vs.length; j++) {
    const y = Math.floor(vs[j]), fy = vs[j] - y
    for (let i = 0; i < us.length; i++) {
      const x = Math.floor(us[i]), fx = us[i] - x
      const top = at(x, y) * (1 - fx) + at(x + 1, y) * fx
      const bottom = at(x, y + 1) * (1 - fx) + at(x + 1, y + 1) * fx
      out[j * us.length + i] = roundHalfEven(top * (1 - fy) + bottom * fy)
    }
  }
  return out
}

const tileName = (ty: number, tx: number) => {
  const y = 3 * ty, x = 3 * tx
  return `${y >= 0 ? 'N' : 'S'}${String(Math.abs(y)).padStart(2, '0')}${x >= 0 ? 'E' : 'W'}${String(Math.abs(x)).padStart(3, '0')}`
}

/**
 * For each code, how many of the nine samples 8 m apart around each grid node have that class
 * (0–9). Channel major, rows as given. Matches gen-landscape.py's cover().
 */
export async function countCover(lats: ArrayLike<number>, lons: ArrayLike<number>, lonScale: number,
  codes: number[], src: BakeSources): Promise<Uint8Array> {
  const rows = lats.length, cols = lons.length
  const channel = new Uint8Array(256).fill(255)
  codes.forEach((code, k) => { channel[code] = k })
  const sea = channel[80]
  const counts = new Uint8Array(codes.length * rows * cols)
  // WorldCover tiles are 3° of 36000 px from their north-west corner, in 1024² blocks.
  const OFF = [-8, 0, 8]
  const colTile = new Int32Array(3 * cols), colPx = new Int32Array(3 * cols)
  for (let d = 0; d < 3; d++) for (let i = 0; i < cols; i++) {
    const lon = lons[i] + OFF[d] / lonScale
    const t = Math.floor(lon / 3)
    colTile[d * cols + i] = t
    colPx[d * cols + i] = clamp(Math.floor((lon - 3 * t) * 12000), 0, 35999)
  }
  const rowTile = new Int32Array(3 * rows), rowPx = new Int32Array(3 * rows)
  for (let d = 0; d < 3; d++) for (let j = 0; j < rows; j++) {
    const lat = lats[j] + OFF[d] / DEG
    const t = Math.floor(lat / 3)
    rowTile[d * rows + j] = t
    rowPx[d * rows + j] = clamp(Math.floor((3 * t + 3 - lat) * 12000), 0, 35999)
  }
  const key = (ty: number, by: number, tx: number, bx: number) => (((ty + 30) * 128 + tx + 60) * 36 + by) * 36 + bx
  const columns = new Map<number, [number, number]>() // tx·64+bx → [tx, bx]
  for (let k = 0; k < colTile.length; k++) columns.set(colTile[k] * 64 + (colPx[k] >> 10), [colTile[k], colPx[k] >> 10])
  const blocks = new Map<number, Uint8Array | null>()
  const BAND = 128
  for (let start = 0; start < rows; start += BAND) {
    const end = Math.min(rows, start + BAND)
    const wanted = new Map<number, [number, number, number, number]>()
    for (let d = 0; d < 3; d++) for (let j = start; j < end; j++) {
      const ty = rowTile[d * rows + j], by = rowPx[d * rows + j] >> 10
      for (const [tx, bx] of columns.values()) wanted.set(key(ty, by, tx, bx), [ty, by, tx, bx])
    }
    for (const k of blocks.keys()) if (!wanted.has(k)) blocks.delete(k)
    await pool([...wanted].filter(([k]) => !blocks.has(k)), 6, async ([k, [ty, by, tx, bx]]) => {
      blocks.set(k, await src.landCover(tileName(ty, tx), bx, by))
    })
    for (let j = start; j < end; j++) for (let dy = 0; dy < 3; dy++) {
      const ty = rowTile[dy * rows + j], py = rowPx[dy * rows + j]
      for (let i = 0; i < cols; i++) for (let dx = 0; dx < 3; dx++) {
        const tx = colTile[dx * cols + i], px = colPx[dx * cols + i]
        const block = blocks.get(key(ty, py >> 10, tx, px >> 10))
        if (!block) {
          // WorldCover has no tiles over the open sea.
          if (sea !== 255) counts[(sea * rows + j) * cols + i]++
          continue
        }
        const k = channel[block[(py & 1023) * 1024 + (px & 1023)]]
        if (k !== 255) counts[(k * rows + j) * cols + i]++
      }
    }
  }
  return counts
}

function axis(coordinates: number[], step: number) {
  let lo = Infinity, hi = -Infinity
  for (const c of coordinates) { lo = Math.min(lo, c); hi = Math.max(hi, c) }
  const margin = Math.ceil(MARGIN_M / step)
  const first = Math.floor(lo / step) - margin, last = Math.ceil(hi / step) + margin
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step)
}

/** gen-landscape.py ridge_axis: the core every `step` m, then 48 rings widening to 1.1 km. */
function ridgeAxis(a: number[], step: number) {
  const core: number[] = []
  for (let v = a[0] - RIDGE_REACH_M; v < a[a.length - 1] + RIDGE_REACH_M; v += step) core.push(v)
  const fringe: number[] = []
  let sum = 0
  for (let i = 0; i < FRINGE; i++) { sum += 155 + ((1100 - 155) * i) / (FRINGE - 1); fringe.push(Math.trunc(sum)) }
  return [...fringe.slice().reverse().map(f => core[0] - f), ...core, ...fringe.map(f => core[core.length - 1] + f)]
}

/** Four samples per core cell, the 1st and 3rd rounded to whole metres from each anchor. */
function denseAxis(core: number[], quarter: number, offsetM: number) {
  const out = new Float64Array(4 * (core.length - 1) + 1)
  for (let i = 0; i < core.length; i++) {
    out[4 * i] = core[i]
    if (i < core.length - 1) {
      out[4 * i + 1] = core[i] + offsetM
      out[4 * i + 2] = core[i] + 2 * quarter
      out[4 * i + 3] = core[i + 1] - offsetM
    }
  }
  return out
}

export interface BakedLandscape { raster: Raster; relief: Uint8Array; reliefSize: number }

/** The landscape around `points` (as built by buildRoute), its route id, fingerprint and style. */
export async function bakeLandscape(points: RoutePoint[], routeId: string, routeHash: string, style: EnvironmentStyle,
  sources: BakeSources, progress: (done: number) => void = () => {}): Promise<BakedLandscape> {
  // The corridor, ridge core and colour image share most of their elevation tiles.
  const tiles = new Map<string, Promise<Float32Array>>()
  const src: BakeSources = {
    landCover: sources.landCover,
    terrain: (z, x, y) => {
      const key = `${z}/${x}/${y}`
      if (!tiles.has(key)) tiles.set(key, sources.terrain(z, x, y))
      return tiles.get(key)!
    },
  }
  const origin = points[Math.floor(points.length / 2)]
  const lonScale = DEG * Math.cos((origin.lat * Math.PI) / 180)
  const xs = points.map(p => (p.lon - origin.lon) * lonScale)
  const zs = points.map(p => (origin.lat - p.lat) * DEG)
  let step = STEP_M
  while (axis(xs, step).length * axis(zs, step).length > MAX_CELLS) step += STEP_M / 2
  const x = axis(xs, step), z = axis(zs, step)
  const lat = z.map(v => origin.lat - v / DEG), lon = x.map(v => origin.lon + v / lonScale)
  const codes = (style as { coverCodes?: number[] }).coverCodes ?? [10, 50, 60]
  const dem = await sampleHeights(lat, lon, ZOOM, src)
  progress(0.2)
  const cover = await countCover(lat, lon, lonScale, codes, src)
  progress(0.4)

  let ridgeStep = 90
  const coreCells = (a: number[], s: number) => Math.ceil((a[a.length - 1] - a[0] + 2 * RIDGE_REACH_M) / s) * 4 + 1
  while (ridgeStep < 360 && coreCells(x, ridgeStep) * coreCells(z, ridgeStep) > MAX_DENSE) ridgeStep *= 2
  const quarter = ridgeStep / 4, offsetM = Math.floor(quarter)
  const east = ridgeAxis(x, ridgeStep), south = ridgeAxis(z, ridgeStep)
  const ridges = await sampleHeights(south.map(v => origin.lat - v / DEG), east.map(v => origin.lon + v / lonScale), FAR_ZOOM, src)
  const offsets = new Int8Array(ridges.length * 2)
  const xCore = east.slice(FRINGE, -FRINGE), zCore = south.slice(FRINGE, -FRINGE)
  const dx = denseAxis(xCore, quarter, offsetM), dz = denseAxis(zCore, quarter, offsetM)
  const dense = await sampleHeights(Array.from(dz, v => origin.lat - v / DEG), Array.from(dx, v => origin.lon + v / lonScale), ZOOM, src)
  progress(0.6)
  // Sample actual crests and gullies: each interior vertex may move up to a quarter cell
  // towards the neighbouring dense sample with the strongest curvature.
  const W = dx.length, cols = east.length
  const h = (r: number, c: number) => dense[r * W + c]
  const curvature = (r: number, c: number) => Math.abs(4 * h(r, c) - h(r - 2, c) - h(r + 2, c) - h(r, c - 2) - h(r, c + 2))
  for (let i = 0; i < zCore.length; i++) for (let j = 0; j < xCore.length; j++)
    ridges[(FRINGE + i) * cols + FRINGE + j] = h(4 * i, 4 * j)
  for (let i = 1; i < zCore.length - 1; i++) for (let j = 1; j < xCore.length - 1; j++) {
    let best = curvature(4 * i, 4 * j) + 8
    const v = (FRINGE + i) * cols + FRINGE + j
    for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) {
      const c = curvature(4 * i + oz, 4 * j + ox)
      if (c > best) {
        best = c
        ridges[v] = h(4 * i + oz, 4 * j + ox)
        offsets[2 * v] = offsetM * ox
        offsets[2 * v + 1] = offsetM * oz
      }
    }
  }

  const payload: Uint8Array<ArrayBuffer> = new Uint8Array(dem.byteLength + cover.byteLength + ridges.byteLength + offsets.byteLength)
  let at = 0
  for (const part of [dem, cover, ridges, offsets]) {
    payload.set(new Uint8Array(part.buffer, part.byteOffset, part.byteLength), at)
    at += part.byteLength
  }
  const bounds: [number, number, number, number] = [xCore[0], zCore[0], xCore[xCore.length - 1], zCore[zCore.length - 1]]
  const raster: Raster = {
    coverCodes: codes, version: 2, routeId, routeHash, reliefBounds: bounds, crestOffsets: true,
    east, south, lat: origin.lat, lon: origin.lon, x: x[0], z: z[0], cols: x.length, rows: z.length, step,
    data: await gzipBase64(payload),
  }
  const relief = await bakeRelief(raster, style, codes, src)
  progress(1)
  return { raster, relief, reliefSize: RELIEF_PX }
}

async function gzipBase64(bytes: Uint8Array<ArrayBuffer>) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))
  const gz = new Uint8Array(await new Response(stream).arrayBuffer())
  let bin = ''
  for (let i = 0; i < gz.length; i += 0x8000) bin += String.fromCharCode(...gz.subarray(i, i + 0x8000))
  return btoa(bin)
}

/** Standard normal n² field, upsampled to size² with Catmull-Rom (PIL's bicubic). */
function noise(n: number, size: number, random: () => number) {
  const field = new Float32Array(n * n)
  for (let i = 0; i < field.length; i += 2) {
    const r = Math.sqrt(-2 * Math.log(1 - random())), t = 2 * Math.PI * random()
    field[i] = r * Math.cos(t)
    if (i + 1 < field.length) field[i + 1] = r * Math.sin(t)
  }
  if (n === size) return field
  // Separable: per output coordinate, four source indices and weights.
  const idx = new Int32Array(size * 4), wts = new Float32Array(size * 4)
  for (let o = 0; o < size; o++) {
    const s = ((o + 0.5) * n) / size - 0.5, f = Math.floor(s), t = s - f
    const w = [((-0.5 * t + 1) * t - 0.5) * t, (1.5 * t - 2.5) * t * t + 1, ((-1.5 * t + 2) * t + 0.5) * t, (0.5 * t - 0.5) * t * t]
    for (let k = 0; k < 4; k++) { idx[o * 4 + k] = clamp(f - 1 + k, 0, n - 1); wts[o * 4 + k] = w[k] }
  }
  const wide = new Float32Array(n * size)
  for (let r = 0; r < n; r++) for (let o = 0; o < size; o++) {
    let v = 0
    for (let k = 0; k < 4; k++) v += field[r * n + idx[o * 4 + k]] * wts[o * 4 + k]
    wide[r * size + o] = v
  }
  const out = new Float32Array(size * size)
  for (let o = 0; o < size; o++) for (let c = 0; c < size; c++) {
    let v = 0
    for (let k = 0; k < 4; k++) v += wide[idx[o * 4 + k] * size + c] * wts[o * 4 + k]
    out[o * size + c] = v
  }
  return out
}

/** gen-relief.py: colour of the medium distance from the same heights and land cover. RGB bytes. */
async function bakeRelief(raster: Raster, style: EnvironmentStyle, codes: number[], src: BakeSources) {
  const size = RELIEF_PX, n = size * size
  const [x0, z0, x1, z1] = raster.reliefBounds!
  const xs = Float64Array.from({ length: size }, (_, i) => x0 + ((x1 - x0) * i) / (size - 1))
  const zs = Float64Array.from({ length: size }, (_, i) => z0 + ((z1 - z0) * i) / (size - 1))
  const lonScale = DEG * Math.cos((raster.lat * Math.PI) / 180)
  const lats = Array.from(zs, v => raster.lat - v / DEG), lons = Array.from(xs, v => raster.lon + v / lonScale)
  const hi = await sampleHeights(lats, lons, ZOOM, src)
  const h = Float32Array.from(hi)
  const counts = await countCover(lats, lons, lonScale, codes, src)
  const cropChannel = codes.includes(40) && style.architecture === 'lowlands' ? codes.indexOf(40) : -1
  const waterChannel = codes.indexOf(80)
  const random = rng(38)
  const fine = noise(size, size, random)
  const rough = noise(160, size, random)
  const mid = noise(530, size, random)
  for (let i = 0; i < n; i++) rough[i] += 0.6 * mid[i] + 0.38 * fine[i]
  const sx = xs[1] - xs[0], sz = zs[1] - zs[0]
  // np.gradient: central differences inside, one-sided at the edges.
  const gx = new Float32Array(n), gz = new Float32Array(n)
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
    const i = r * size + c
    gx[i] = c === 0 ? (h[i + 1] - h[i]) / sx : c === size - 1 ? (h[i] - h[i - 1]) / sx : (h[i + 1] - h[i - 1]) / (2 * sx)
    gz[i] = r === 0 ? (h[i + size] - h[i]) / sz : r === size - 1 ? (h[i] - h[i - size]) / sz : (h[i + size] - h[i - size]) / (2 * sz)
  }
  // np.roll neighbourhoods wrap round the image edges.
  const wrap = (v: number) => (v + size) % size
  const around = (a: Float32Array, r: number, c: number, k: number) =>
    0.25 * (a[wrap(r - k) * size + c] + a[wrap(r + k) * size + c] + a[r * size + wrap(c - k)] + a[r * size + wrap(c + k)])
  const slope = new Float32Array(n)
  for (let i = 0; i < n; i++) slope[i] = gx[i] + gz[i]
  const hay = [183 / 162, 163 / 166, 108 / 111]
  const sea = [61, 102, 128] // open water, as gen-relief.py
  const tint: [number, number, number] = [1, 1, 1]
  const out = new Uint8Array(n * 3)
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
    const i = r * size + c
    let relief = 0
    for (const span of [2, 6, 18]) relief += clamp((h[i] - around(h, r, c, span)) / (span * 4), -1, 1)
    const micro = slope[i] - around(slope, r, c, 5)
    const shade = clamp(0.94 + 0.16 * relief + 0.29 * micro, 0.51, 1.16)
    const steep = Math.hypot(gx[i], gz[i])
    const forest = counts[i] / 9
    const crop = cropChannel >= 0 ? counts[cropChannel * n + i] / 9 : 0
    const water = waterChannel >= 0 ? counts[waterChannel * n + i] / 9 : 0
    const bedding = h[i] - 0.22 * xs[c] + 0.09 * zs[r] + 13 * rough[i]
    const joint = Math.sin(bedding * 0.074) + 0.5 * Math.sin(bedding * 0.14)
    const stoneDetail = clamp(1 + 0.09 * joint + 0.077 * rough[i] + 0.08 * fine[i], 0.53, 1.31)
    const snow = clamp((h[i] - style.snowBake - gz[i] * style.snowAspect - steep * style.snowSlope + rough[i] * 68 - relief * 34) / 110, 0, 1)
    const cliff = clamp((steep - 0.56 + rough[i] * 0.055) / 0.45, 0, 1) * (1 - 0.85 * forest * clamp((1.5 - steep) / 0.5, 0, 1))
    const rock = Math.max(clamp((h[i] - (style.bareStart - 210) + steep * 340 * (1 - 0.6 * forest) + rough[i] * 36) / 430, 0, 1), cliff)
    const wood = forest * clamp((style.treeline - 40 - h[i]) / 200, 0, 1) * (1 - 0.75 * rock)
    const grain = clamp(1 + 0.11 * fine[i] + 0.07 * rough[i], 0.65, 1.26)
    if (crop > 0) fieldTint(xs[c], zs[r], tint)
    for (let k = 0; k < 3; k++) {
      let v = style.grass[k] * (1 + rough[i] * 0.048) * (1 - rock) + style.stone[k] * stoneDetail * rock
      if (crop > 0) v *= (1 + (hay[k] - 1) * 0.62 * crop) * (1 + (tint[k] - 1) * crop)
      v = v * (1 - wood) + style.trees[k] * grain * wood
      v = v * (1 - snow) * shade + style.ice[k] * snow * clamp(shade, 0.74, 1)
      v = v * (1 - water) + sea[k] * water
      out[i * 3 + k] = clamp(Math.trunc(v), 0, 255)
    }
  }
  return out
}
