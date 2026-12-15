import twigUrl from './assets/fir-twig.png?url'
import firUrl from './assets/fir-views.png?url'
import broadleafUrl from './assets/broadleaf-views.png?url'
import groundUrl from './assets/terrain-detail.png?url'
import { environmentStyle, roadHalfWidth, routeEnvironment } from './environment/Environment'
import { faceRelief } from './alpineMaterials'
import * as THREE from 'three'
import type { RoutePoint } from '../route/RouteBuilder'

interface Raster {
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

export function hasLandscape(id?: string) {
  return !!routeEnvironment(id)?.enabled && !!profiles[`../route/presets/landscape/${id}.json`]
}

/** Load before scene construction so every consumer sees the same field on the first frame. */
export async function loadLandscape(id: string | undefined, route: RoutePoint[]) {
  const load = profiles[`../route/presets/landscape/${id}.json`]
  if (!load || !routeEnvironment(id)?.enabled || !routeEnvironment(id)?.features.terrain) return
  try {
    const file = await load()
    if (file.version !== undefined && file.version !== 2) throw Error('Unsupported landscape version')
    if (file.routeId && file.routeId !== id) return
    if (file.routeHash && file.routeHash !== await routeFingerprint(route)) return
    const mid = route[Math.floor(route.length / 2)]
    if (mid.lat !== file.lat || mid.lon !== file.lon) return
    const landscape = await Landscape.decode(file, id)
    if (landscape.style.scannedSurface && typeof Image !== 'undefined') {
      const image = new Image()
      image.src = groundUrl
      await image.decode()
      landscape.surfaceMap = new THREE.Texture(image)
      landscape.surfaceMap.wrapS = landscape.surfaceMap.wrapT = THREE.RepeatWrapping
      landscape.surfaceMap.anisotropy = 8
      landscape.surfaceMap.needsUpdate = true
    }
    if (landscape.style.naturalConifers && typeof Image !== 'undefined') {
      const image = new Image(); image.src = firUrl; await image.decode()
      landscape.firViews = image
      const twig = new Image(); twig.src = twigUrl; await twig.decode(); landscape.firTwig = twig
    }
    if (landscape.style.naturalBroadleaf && typeof Image !== 'undefined') {
      const image = new Image()
      image.src = broadleafUrl
      await image.decode()
      landscape.broadleafViews = image
    }
    const photo = relief[`../route/presets/landscape/${id}.jpg`]
    if (photo && typeof Image !== 'undefined') {
      try {
        const image = new Image()
        image.src = await photo()
        await image.decode()
        landscape.relief = image
      } catch (error) {
        console.warn('Using elevation colours for the distant ranges', error)
      }
    }
    return landscape
  } catch (error) {
    console.warn('Using procedural terrain for this ride', error)
  }
}

/** World space metres, positive z south. Encoded by scripts/gen-landscape.py. */
export class Landscape {
  readonly environment
  readonly style
  readonly meadowColour
  readonly rockColour
  firViews?: HTMLImageElement
  firTwig?: HTMLImageElement
  broadleafViews?: HTMLImageElement
  surfaceMap?: THREE.Texture
  relief?: HTMLImageElement
  private detail?: THREE.DataTexture
  get faceMap() { return this.detail ??= faceRelief() }
  private colourMap?: THREE.Texture

  // Terrain owns the texture lifetime. Skyline borrows it for the same ride.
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
    this.surfaceMap?.dispose()
    this.surfaceMap = undefined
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
    readonly offsets?: Int8Array,
    id = 'stelvio',
  ) {
    this.environment = routeEnvironment(id) ?? routeEnvironment('stelvio')!
    this.style = environmentStyle(id)
    this.meadowColour = new THREE.Color(this.style.meadowColour)
    this.rockColour = new THREE.Color(this.style.nearRockColour)
  }

  /** Half the carriageway width (m) at a route distance. */
  roadHalfWidth(distanceM: number) { return roadHalfWidth(this.environment, distanceM) }

  get hairpinLabel() { return this.grid.hairpinLabel }
  get east() { return this.grid.east }
  get south() { return this.grid.south }

  static async decode(file: Raster, id = 'stelvio') {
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
      file.crestOffsets ? new Int8Array(buffer, offset + count * 2) : undefined, id)
  }

  private sample(x: number, z: number, channel = -1) {
    const { cols, rows, step, x: x0, z: z0 } = this.grid
    const u = Math.max(0, Math.min(cols - 1, (x - x0) / step))
    const v = Math.max(0, Math.min(rows - 1, (z - z0) / step))
    const i = Math.min(cols - 2, Math.floor(u))
    const j = Math.min(rows - 2, Math.floor(v))
    const k = j * cols + i + Math.max(0, channel) * rows * cols
    const a = channel < 0 ? this.heights : this.cover
    const top = a[k] + (a[k + 1] - a[k]) * (u - i)
    const bottom = a[k + cols] + (a[k + cols + 1] - a[k + cols]) * (u - i)
    return top + (bottom - top) * (v - j)
  }

  elevation(x: number, z: number) { return this.sample(x, z) }
  forest(x: number, z: number) { return this.sample(x, z, 0) / 9 }
  built(x: number, z: number) { return this.sample(x, z, 1) / 9 }
  cropland(x: number, z: number) {
    const channel = this.grid.coverCodes?.indexOf(40) ?? -1
    return channel < 0 ? 0 : this.sample(x, z, channel) / 9
  }
  bare(x: number, z: number) { return this.sample(x, z, 2) / 9 }
}

/** Shared with the offline bake. Decimal rounding is explicit in both runtimes. */
export async function routeFingerprint(route: RoutePoint[]) {
  const canonical = route.map(p => [p.lat, p.lon, p.elevationM].map(n => Math.floor(n * 1e6 + 0.5)).join(',')).join('\n')
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical))
  return [...new Uint8Array(bytes)].map(n => n.toString(16).padStart(2, '0')).join('')
}
