import { regionFor } from './regional'
import { routeFingerprint } from '../route/fingerprint'
import { bakeGeology } from './geology'
import { sceneryFor, type Scenery } from './environment/Scenery'
import { loadParcels, type Parcels } from './parcels'
import masonryHouseUrl from './assets/brick-slate.jpg?url'
import joineryUrl from './assets/alpine-joinery.jpg?url'
import homeUrl from './assets/alpine-house.jpg?url'
import windowUrl from './assets/alpine-windows.jpg?url'
import asphaltUrl from './assets/pass-asphalt.jpg?url'
import cliffUrl from './assets/pass-rock.jpg?url'
import stoneUrl from './assets/pass-stone.jpg?url'
import twigUrl from './assets/fir-twig.png?url'
import firModelUrl from './assets/fir-near.glb?url'
import type { FirModel } from './firModel'
import type { ScannedRock } from './scannedRock'
import firUrl from './assets/fir-views.png?url'
import broadleafUrl from './assets/broadleaf-views.png?url'
import groundUrl from './assets/terrain-detail.png?url'
import chromaUrl from './assets/terrain-chroma.png?url'
import { architecture, importedEnvironment, roadHalfWidth, routeEnvironment, styleOf, type RouteEnvironment } from './environment/Environment'
import styleProfiles from './environment/profiles.json'
import { assetPlan } from './environment/AssetPlan'
import { faceRelief } from './alpineMaterials'
import * as THREE from 'three'
import type { RoutePoint } from '../route/RouteBuilder'
import { bridge } from '../bridge'
import { fetchTile } from './skyline'

export interface Raster {
  coverCodes?: number[]
  version?: number
  routeHash?: string
  routeId?: string
  reliefBounds?: [number, number, number, number]
  lat: number
  lon: number
  x: number
  z: number
  cols: number
  rows: number
  step: number
  hairpinLabel?: string
  east: number[]
  south: number[]
  crestOffsets?: boolean
  data: string
}

const relief = import.meta.glob<string>('../route/presets/landscape/*.jpg', { import: 'default' })
const profiles = import.meta.glob<Raster>('../route/presets/landscape/*.json', { import: 'default' })

/** Presets ship their landscape; imported routes (any other id) have theirs made in the app. */
const imported = (id?: string): id is string => !!id && !routeEnvironment(id) && !!bridge

export function hasLandscape(id?: string) {
  if (imported(id)) return true
  return !!routeEnvironment(id)?.enabled && !!profiles[`../route/presets/landscape/${id}.json`]
}

/**
 * Load before scene construction so every consumer sees the same field on the first frame.
 * `progress` (0–1) reports an imported route's landscape being made.
 */
export async function loadLandscape(id: string | undefined, route: RoutePoint[], progress?: (done: number) => void) {
  if (imported(id)) return loadImportedLandscape(id, route, progress)
  const load = profiles[`../route/presets/landscape/${id}.json`]
  if (!load || !routeEnvironment(id)?.enabled || !routeEnvironment(id)?.features.terrain) return
  try {
    const file = await load()
    if (file.version !== undefined && file.version !== 2) throw Error('Unsupported landscape version')
    if (file.routeId && file.routeId !== id) return
    const hash = file.routeHash ? await routeFingerprint(route) : ''
    if (file.routeHash && file.routeHash !== hash) return
    const mid = route[Math.floor(route.length / 2)]
    if (mid.lat !== file.lat || mid.lon !== file.lon) return
    const scenery = sceneryFor(id ?? '', hash, route[route.length - 1].distanceFromStartM)
    // Keep the shared profile untouched. Road, rider, shoulders and exclusions
    // all consume the same tapered widths, including the run-out after Cochem.
    const environment = routeEnvironment(id)!
    const landscape = await Landscape.decode(file, id, scenery?.features.road && id === 'mosel' ? {
      ...environment,
      roadWidths: scenery.roads.filter(r => r.widthM !== environment.roadWidthM)
        .map(r => [r.from, r.to === 'end' ? Infinity : r.to, r.widthM!]),
    } : environment)
    landscape.scenery = scenery
    // Procedural branch trees provide their own wood, foliage and distant
    // silhouettes. Only edit this ride's resolved plan, never the region.
    if (landscape.detailed) {
      landscape.assets.coniferViews = landscape.assets.broadleafViews = false
      landscape.assets.closeConiferM = 0
    }
    // Parcels bring their own relief so switching them off restores the original image too.
    const staged = scenery?.features.parcels ? await loadParcels(id!, hash, route) : undefined
    landscape.parcels = staged?.parcels
    if (typeof Image !== 'undefined') await loadLandscapeAssets(landscape)
    const photo = relief[`../route/presets/landscape/${id}.jpg`]
    if (staged) await loadRelief(landscape, staged.relief)
    else if (photo) await loadRelief(landscape, await photo())
    return landscape
  } catch (error) {
    console.warn('Using procedural terrain for this ride', error)
  }
}

async function loadRelief(landscape: Landscape, url: string) {
  if (typeof Image === 'undefined') return
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    landscape.relief = image
  } catch (error) {
    console.warn('Using elevation colours for the distant ranges', error)
  }
}

// Bump when the bake changes, so cached landscapes are made again.
const BAKE_VERSION = 1

/**
 * An imported route's landscape: from the app's cache, else made from the same public sources as
 * the presets' (Terrarium heights, ESA WorldCover via the main process) and cached. Undefined
 * when it can't be made (offline on a first ride): the ride then has the procedural world.
 */
async function loadImportedLandscape(id: string, route: RoutePoint[], progress: (done: number) => void = () => {}) {
  const environment = importedEnvironment(route)
  try {
    const hash = await routeFingerprint(route)
    const key = `landscape_v${BAKE_VERSION}_${environment.style}_${hash.slice(0, 32)}`
    let file: Raster | undefined, photo: string | undefined
    try {
      const [cachedFile, cachedPhoto] = await Promise.all([bridge!.cacheRead(key), bridge!.cacheRead(`${key}_relief`)])
      if (cachedFile && cachedPhoto) { file = JSON.parse(cachedFile) as Raster; photo = cachedPhoto }
    } catch {
      // unreadable cache entry: make it again
    }
    if (!file || !photo) {
      const { bakeLandscape } = await import('./landscapeBake')
      const baked = await bakeLandscape(route, id, hash, styleOf(environment), {
        terrain: fetchTile,
        landCover: (name, col, row) => bridge!.landCoverBlock(name, col, row),
      }, done => progress(0.95 * done))
      file = baked.raster
      photo = await jpegDataUrl(baked.relief, baked.reliefSize)
      await Promise.all([bridge!.cacheWrite(key, JSON.stringify(file)), bridge!.cacheWrite(`${key}_relief`, photo)]).catch(() => {})
    }
    const landscape = await Landscape.decode(file, id, environment)
    await loadLandscapeAssets(landscape)
    await loadRelief(landscape, photo)
    progress(1)
    return landscape
  } catch (error) {
    console.warn('Using procedural terrain for this ride', error)
  }
}

async function jpegDataUrl(rgb: Uint8Array, size: number) {
  const canvas = new OffscreenCanvas(size, size)
  const pixels = new ImageData(size, size)
  for (let i = 0, n = size * size; i < n; i++) {
    pixels.data[i * 4] = rgb[i * 3]; pixels.data[i * 4 + 1] = rgb[i * 3 + 1]; pixels.data[i * 4 + 2] = rgb[i * 3 + 2]; pixels.data[i * 4 + 3] = 255
  }
  canvas.getContext('2d')!.putImageData(pixels, 0, 0)
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 })
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

/** Optional appearance failures must never discard validated geographical data. */
export async function loadLandscapeAssets(landscape: Landscape, loaders = landscapeAssetLoaders,
  warn: (message: string, error: unknown) => void = console.warn) {
  const a = landscape.assets
  const jobs: Promise<void>[] = []
  function optional<K extends keyof typeof loaders>(enabled: boolean, key: K,
    assign: (value: Awaited<ReturnType<(typeof loaders)[K]>>) => void) {
    if (enabled) jobs.push((async () => {
      try { assign(await loaders[key]() as Awaited<ReturnType<(typeof loaders)[K]>>) }
      catch (error) { warn(`Optional landscape asset ${key} unavailable; keeping existing appearance`, error) }
    })())
  }
  const pass = landscape.mountainPass && a.groundDetail
  optional(landscape.detailed && a.groundDetail, 'asphalt', value => { landscape.asphalt = value })
  optional(pass, 'cliff', value => { landscape.cliff = value })
  optional(pass, 'masonry', value => { landscape.masonry = value })
  optional(a.groundDetail, 'groundDetail', value => { landscape.surfaceMap = value })
  optional(a.groundColour, 'groundColour', value => { landscape.surfaceColour = value })
  optional(a.coniferViews, 'coniferViews', value => { landscape.firViews = value })
  optional(a.coniferViews, 'coniferTwig', value => { landscape.firTwig = value })
  optional(a.closeConiferM > 0, 'closeConifer', value => { landscape.firModel = value })
  optional(a.scannedRocks, 'rocks', value => { landscape.rock = value })
  optional(a.broadleafViews, 'broadleafViews', value => { landscape.broadleafViews = value })
  // House materials are independent of the village paths and planting
  // switch. Imported landscapes have no scenery manifest.
  const houses = landscape.environment.features.buildings
  optional(houses, 'houseWindows', value => { landscape.houseWindows = value })
  optional(houses, 'houseSurfaces', value => { landscape.houseSurfaces = value })
  optional(houses, 'joinery', value => { landscape.joinery = value })
  optional(houses && landscape.architecture !== 'mediterranean' && !landscape.scenery?.features.village,
    'brickSlate', value => { landscape.brickSlate = value })
  await Promise.all(jobs)
}

async function assetImage(url: string) {
  const image = new Image(); image.src = url; await image.decode(); return image
}
async function groundTexture(url: string, colour = false) {
  const texture = new THREE.Texture(await assetImage(url))
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.anisotropy = 8
  if (colour) texture.colorSpace = THREE.SRGBColorSpace
  texture.needsUpdate = true
  return texture
}
const landscapeAssetLoaders = {
  houseWindows: () => assetImage(windowUrl),
  houseSurfaces: () => assetImage(homeUrl),
  joinery: () => assetImage(joineryUrl),
  brickSlate: () => assetImage(masonryHouseUrl),
  asphalt: () => groundTexture(asphaltUrl, true),
  cliff: () => groundTexture(cliffUrl, true),
  masonry: () => groundTexture(stoneUrl, true),
  groundDetail: () => groundTexture(groundUrl),
  groundColour: () => groundTexture(chromaUrl, true),
  coniferViews: () => assetImage(firUrl),
  coniferTwig: () => assetImage(twigUrl),
  closeConifer: async () => (await import('./firModel')).loadFirModel(firModelUrl),
  rocks: async () => (await import('./scannedRock')).loadScannedRock(),
  broadleafViews: () => assetImage(broadleafUrl),
}

/** World space metres, positive z south. Encoded by scripts/gen-landscape.py. */
export class Landscape {
  readonly waveTime = { value: 0 }
  scenery?: Scenery
  // Shared rendering for every validated preset. Imports and missing or stale
  // manifests retain their independent asset plan.
  get detailed() { return !!this.scenery }
  get region() { return regionFor(this.scenery?.id) }
  get river() { return this.region === 'mosel' && !!this.scenery?.features.water }
  get mountainPass() { return this.detailed && this.style.mountainPass }
  // A preset with no section data uses the generic markings. On routes
  // with sections the road switch controls the complete custom surface.
  get metricRoad() { return !!this.scenery && (this.scenery.features.road || !this.scenery.roads.length) }
  get enhancedLighting() { return this.scenery?.features.lighting ?? this.detailed }
  get rockBand() {
    if (this.karst) return new THREE.Vector2(150, 660)
    if (this.limestone) return new THREE.Vector2(this.style.bareStart, this.style.bareFull)
    return new THREE.Vector2(1980, 2420)
  }
  get karst() { return this.detailed && this.environment.style === 'gorge' }
  get limestone() { return this.detailed && this.environment.style === 'limestone' }
  asphalt?: THREE.Texture
  cliff?: THREE.Texture
  masonry?: THREE.Texture
  /** Staged agricultural parcels (step 13), when the route's manifest enables them. */
  parcels?: Parcels
  readonly environment
  readonly style
  readonly assets
  readonly meadowColour
  readonly rockColour
  houseSurfaces?: HTMLImageElement
  brickSlate?: HTMLImageElement
  houseWindows?: HTMLImageElement
  joinery?: HTMLImageElement
  firViews?: HTMLImageElement
  firTwig?: HTMLImageElement
  firModel?: FirModel
  rock?: ScannedRock
  broadleafViews?: HTMLImageElement
  surfaceMap?: THREE.Texture
  surfaceColour?: THREE.Texture
  relief?: HTMLImageElement
  private geology?: THREE.DataTexture
  get geologyMap() {
    if (!this.geology) {
      const { cols, rows, step } = this.grid
      const tex = new THREE.DataTexture(bakeGeology(this.heights, cols, rows, step, this.style.geology.bakeFrom), cols, rows, THREE.RedFormat)
      tex.magFilter = THREE.LinearFilter
      tex.minFilter = THREE.LinearMipmapLinearFilter
      tex.generateMipmaps = true
      tex.needsUpdate = true
      this.geology = tex
    }
    return this.geology
  }
  get geologyExposure() { return new THREE.Vector2(this.style.geology.exposedFrom, this.style.geology.exposedFull) }
  get geologyBounds() {
    const { x, z, cols, rows, step } = this.grid
    return new THREE.Vector4(x - step / 2, z - step / 2, 1 / (cols * step), 1 / (rows * step))
  }
  private detail?: THREE.DataTexture
  get faceMap() { return this.detail ??= faceRelief() }
  /** The style's baked stone over the alpine one: geology rocks match the distant relief (Stelvio 1). */
  get stoneTint() {
    const [r, g, b] = this.style.stone, [ar, ag, ab] = styleProfiles.styles.alpine.stone
    return new THREE.Color(r / ar, g / ag, b / ab)
  }
  private colourMap?: THREE.Texture

  // Terrain releases GPU resources. Keep source images/geometry available for
  // another scene using this landscape (e.g. React remounts); Three reuploads them.
  // Skyline borrows the derived relief texture for the same ride.
  get reliefMap() {
    if (!this.relief) return
    if (!this.colourMap) {
      this.colourMap = new THREE.Texture(this.relief)
      this.colourMap.colorSpace = THREE.SRGBColorSpace
      this.colourMap.needsUpdate = true
    }
    return this.colourMap
  }

  disposeRelief() {
    this.firModel?.dispose()
    this.rock?.dispose()
    this.asphalt?.dispose()
    this.cliff?.dispose()
    this.masonry?.dispose()
    this.surfaceColour?.dispose()
    this.surfaceMap?.dispose()
    this.geology?.dispose()
    this.geology = undefined
    this.detail?.dispose()
    this.detail = undefined
    this.colourMap?.dispose()
    this.colourMap = undefined
  }

  // gen-relief.py excludes 48 fringe rings on each side.
  get reliefBounds() {
    if (this.grid.reliefBounds) {
      const [x, z, right, bottom] = this.grid.reliefBounds
      return new THREE.Vector4(x, z, 1 / (right - x), 1 / (bottom - z))
    }
    return new THREE.Vector4(this.east[48], this.south[48],
      1 / (this.east[this.east.length - 49] - this.east[48]),
      1 / (this.south[this.south.length - 49] - this.south[48]))
  }

  private constructor(
    private grid: Raster,
    private heights: Int16Array,
    private cover: Uint8Array,
    readonly ridges: Int16Array,
    readonly offsets: Int8Array | undefined,
    environment: RouteEnvironment,
  ) {
    this.environment = environment
    this.style = styleOf(environment)
    this.assets = assetPlan(this.style.assets)
    this.meadowColour = new THREE.Color(this.style.meadowColour)
    this.rockColour = new THREE.Color(this.style.nearRockColour)
  }

  /** Half the carriageway width (m) at a route distance. */
  roadHalfWidth(distanceM: number) { return roadHalfWidth(this.environment, distanceM) }

  get hairpinLabel() { return this.grid.hairpinLabel }
  /** The building tradition: the route's own (imported routes), else its style's. */
  get architecture() { return this.environment.architecture ?? architecture(this.style) }
  get east() { return this.grid.east }
  get south() { return this.grid.south }

  static async decode(file: Raster, id = 'stelvio', environment = routeEnvironment(id) ?? routeEnvironment('stelvio')!) {
    const bytes = Uint8Array.from(atob(file.data), c => c.charCodeAt(0))
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
    const buffer = await new Response(stream).arrayBuffer()
    const n = file.cols * file.rows
    const count = file.east.length * file.south.length
    const channels = file.coverCodes?.length ?? 3
    const offset = n * (2 + channels)
    if (buffer.byteLength !== offset + count * (file.crestOffsets ? 4 : 2)) throw Error('Invalid landscape grid')
    return new Landscape(file, new Int16Array(buffer, 0, n), new Uint8Array(buffer, 2 * n, channels * n),
      new Int16Array(buffer.slice(offset, offset + count * 2)),
      file.crestOffsets ? new Int8Array(buffer, offset + count * 2) : undefined, environment)
  }

  private sample(x: number, z: number, channel = -1, heights = this.heights) {
    const { cols, rows, step, x: x0, z: z0 } = this.grid
    const u = Math.max(0, Math.min(cols - 1, (x - x0) / step))
    const v = Math.max(0, Math.min(rows - 1, (z - z0) / step))
    const i = Math.min(cols - 2, Math.floor(u))
    const j = Math.min(rows - 2, Math.floor(v))
    const k = j * cols + i + Math.max(0, channel) * rows * cols
    const a = channel < 0 ? heights : this.cover
    const top = a[k] + (a[k + 1] - a[k]) * (u - i)
    const bottom = a[k + cols] + (a[k + cols + 1] - a[k + cols]) * (u - i)
    return top + (bottom - top) * (v - j)
  }

  elevation(x: number, z: number) { return this.sample(x, z) }

  // On the Mosel the DEM averages steep valley sides into the river, even
  // several cells offshore. Extend the lowest nearby open-water samples to
  // both banks, retaining the fall downstream. Build once on first use.
  private riverLevels?: Int16Array
  riverLevel(x: number, z: number) {
    if (!this.riverLevels) {
      const { cols, rows, step, coverCodes } = this.grid
      const offset = (coverCodes?.indexOf(80) ?? -1) * cols * rows
      const levels = new Int16Array(cols * rows).fill(32767)
      const radius = Math.ceil(120 / step)
      for (let i = 0; i < levels.length; i++) {
        if (this.cover[offset + i] !== 9) continue
        const col = i % cols, row = Math.floor(i / cols)
        const left = Math.max(0, col - radius), right = Math.min(cols - 1, col + radius)
        for (let r = Math.max(0, row - radius); r <= Math.min(rows - 1, row + radius); r++) {
          for (let j = r * cols + left; j <= r * cols + right; j++) {
            levels[j] = Math.min(levels[j], this.heights[i])
          }
        }
      }
      for (let i = 0; i < levels.length; i++) if (levels[i] === 32767) levels[i] = this.heights[i]
      this.riverLevels = levels
    }
    return this.sample(x, z, -1, this.riverLevels)
  }

  forest(x: number, z: number) { return this.sample(x, z, 0) / 9 }
  built(x: number, z: number) { return this.sample(x, z, 1) / 9 }
  cropland(x: number, z: number) {
    const channel = this.grid.coverCodes?.indexOf(40) ?? -1
    return channel < 0 ? 0 : this.sample(x, z, channel) / 9
  }
  bare(x: number, z: number) { return this.sample(x, z, 2) / 9 }
  /** Open water (WorldCover class 80), 0–1; packages baked without it have none. */
  water(x: number, z: number) {
    // Skyline vertices extend well past the cover raster. Do not extrapolate
    // the closest shore or river cell over the rest of the horizon.
    const { x: left, z: top, cols, rows, step } = this.grid
    if (x < left || z < top || x > left+(cols-1)*step || z > top+(rows-1)*step) return 0
    const channel = this.grid.coverCodes?.indexOf(80) ?? -1
    return channel < 0 ? 0 : this.sample(x, z, channel) / 9
  }
}


export { routeFingerprint }
