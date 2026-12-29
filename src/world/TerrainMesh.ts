import { waterShader } from './water'
import { channels } from './venues/layout'
import * as THREE from 'three'
import type { RoutePoint } from '../route/RouteBuilder'
import { applyGeology, mountainFaces } from './geology'
import { groundGrain } from './surfaceTextures'
import { filterShadows } from './alpineMaterials'
import type { Landscape } from './Landscape'
import { fbm, valueNoise } from './noise'
import { FIELD_ANGLE, fieldTint, parcelTint } from './fields'
import { ROAD_HALF_WIDTH } from './RoadMesh'
import { forestDensity } from './ScenerySpawner'

// World convention: three.x = east, three.y = elevation, three.z = -north.

const CELL = 50 // spatial-hash cell size (m)
const BLEND_RADIUS = 150 // road segments that shape the terrain around a point
export const ROAD_CLEARANCE = 6 // within this distance the terrain sits just under the road
export const RIVER_VERGE_M = 5 // dry ground beyond the road edge before the riverbank slopes down
const ROAD_EDGE = 4.5 // road half-width plus verge (m)
const SEA_LEVEL_WATER_M = 10 // mapped water below this is the sea

/**
 * Height field around the route. Near the road the ground sits just below the tarmac;
 * further out it blends (inverse-distance weighting over nearby road segments, so the
 * slope between stacked hairpins is continuous) into noise that grows with distance.
 */
export class TerrainField {
  private cells = new Map<number, Int32Array>()
  private coarse: RoutePoint[]
  // Per segment: ax, az, dx, dz, 1/len2, elevation at a, elevation delta (flat for speed).
  private seg: Float64Array
  private stamp: Uint32Array
  private along: Float64Array // route distance at each segment's start
  private visit = 0
  // Direct-mapped grid cache for repeated plant, stone and garden probes.
  // Tag both coordinates so distant tiles and negative indices never alias.
  private grid?: { x: Int32Array; z: Int32Array; y: Float64Array }

  venueFloor?: (x: number, z: number) => number

  constructor(points: RoutePoint[], readonly landscape?: Landscape) {
    if (landscape?.scenery?.features.streaming) {
      this.grid = { x: new Int32Array(65536), z: new Int32Array(65536), y: new Float64Array(65536).fill(NaN) }
    }
    const nSeg = points.length - 1
    this.seg = new Float64Array(nSeg * 7)
    this.stamp = new Uint32Array(nSeg)
    this.along = Float64Array.from(points.slice(0, nSeg), (p) => p.distanceFromStartM)
    const lists = new Map<number, number[]>()
    for (let i = 0; i < nSeg; i++) {
      const a = points[i]
      const b = points[i + 1]
      const dx = b.x - a.x
      const dz = -b.z + a.z
      const len2 = dx * dx + dz * dz
      this.seg.set([a.x, -a.z, dx, dz, len2 > 0 ? 1 / len2 : 0, a.elevationM, b.elevationM - a.elevationM], i * 7)
      const x0 = Math.floor(Math.min(a.x, b.x) / CELL)
      const x1 = Math.floor(Math.max(a.x, b.x) / CELL)
      const z0 = Math.floor(Math.min(-a.z, -b.z) / CELL)
      const z1 = Math.floor(Math.max(-a.z, -b.z) / CELL)
      for (let cx = x0; cx <= x1; cx++)
        for (let cz = z0; cz <= z1; cz++) {
          const key = cellKey(cx, cz)
          const list = lists.get(key)
          if (list) list.push(i)
          else lists.set(key, [i])
        }
    }
    for (const [k, v] of lists) this.cells.set(k, Int32Array.from(v))
    // About one far-field sample per 200 m of route, whatever the point spacing.
    this.coarse = points.filter((p, i) => i === 0 || Math.floor(p.distanceFromStartM / 200) !== Math.floor(points[i - 1].distanceFromStartM / 200))
  }

  /** Visits road segments within `radius` of (x, z) with distance and road elevation there. */
  private forEachSegment(x: number, z: number, radius: number,
    fn: (dist: number, elev: number, along: number, toRoadX: number, toRoadZ: number) => void) {
    const r = Math.ceil(radius / CELL)
    const cx = Math.floor(x / CELL)
    const cz = Math.floor(z / CELL)
    const stampId = ++this.visit
    const seg = this.seg
    const r2 = radius * radius
    for (let i = cx - r; i <= cx + r; i++)
      for (let j = cz - r; j <= cz + r; j++) {
        // skip cells entirely outside the circle
        const ex = Math.max(i * CELL - x, 0, x - (i + 1) * CELL)
        const ez = Math.max(j * CELL - z, 0, z - (j + 1) * CELL)
        if (ex * ex + ez * ez > r2) continue
        const list = this.cells.get(cellKey(i, j))
        if (!list) continue
        for (let k = 0; k < list.length; k++) {
          const s = list[k]
          if (this.stamp[s] === stampId) continue
          this.stamp[s] = stampId
          const o = s * 7
          const ax = seg[o]
          const az = seg[o + 1]
          const dx = seg[o + 2]
          const dz = seg[o + 3]
          let t = ((x - ax) * dx + (z - az) * dz) * seg[o + 4]
          t = t < 0 ? 0 : t > 1 ? 1 : t
          const px = ax + dx * t - x
          const pz = az + dz * t - z
          const d2 = px * px + pz * pz
          if (d2 <= r2) fn(Math.sqrt(d2), seg[o + 5] + seg[o + 6] * t, this.along[s] + t / Math.sqrt(seg[o + 4] || 1), px, pz)
        }
      }
  }

  /** Distance from the nearest carriageway edge, using the local road width (Infinity beyond `radius`). */
  distanceToEdge(x: number, z: number, radius = 60): number {
    let best = Infinity
    this.forEachSegment(x, z, radius, (d, _, along) => {
      best = Math.min(best, d - (this.landscape?.roadHalfWidth(along) ?? ROAD_HALF_WIDTH))
    })
    return best
  }

  /** Distance to the closest road segment (Infinity beyond `radius`). */
  distanceToRoad(x: number, z: number, radius = 60): number {
    let best = Infinity
    this.forEachSegment(x, z, radius, (d) => (best = Math.min(best, d)))
    return best
  }

  private gridHeight(x: number, z: number) {
    const grid = this.grid
    if (!grid) return this.heightAt(x, z)
    const k = ((x / RES & 255) << 8) | (z / RES & 255)
    if (grid.x[k] === x && grid.z[k] === z && Number.isFinite(grid.y[k])) return grid.y[k]
    grid.x[k] = x
    grid.z[k] = z
    return grid.y[k] = this.heightAt(x, z)
  }

  /** Match the two triangles of each rendered cell, including negative tile coordinates. */
  surfaceAt(x: number, z: number): number {
    if (!this.landscape) return this.heightAt(x, z)
    const i = Math.floor(x / RES) * RES
    const j = Math.floor(z / RES) * RES
    const u = (x - i) / RES, v = (z - j) / RES
    const b = this.gridHeight(i + RES, j), c = this.gridHeight(i, j + RES)
    return u + v <= 1
      ? this.gridHeight(i, j) * (1 - u - v) + b * u + c * v
      : this.gridHeight(i + RES, j + RES) * (u + v - 1) + b * (1 - v) + c * (1 - u)
  }

  heightAt(x: number, z: number, sample?: { clearance: number; water?: number }): number {
    let nearDist = Infinity
    let nearElev = 0, nearM = 0, toRoadX = 0, toRoadZ = 0
    let wSum = 0
    let hSum = 0
    // Never above any nearby road: 0.3 m under it up to the verge edge, then at most a 1:1
    // cutting. (The nearest segment alone is not enough on the inside of climbing hairpins,
    // where it can be the higher part of the road.)
    let cap = Infinity
    this.forEachSegment(x, z, this.landscape ? 46 : BLEND_RADIUS, (d, e, m, px, pz) => {
      if (d < nearDist) { nearDist = d; nearElev = e; nearM = m; toRoadX = px; toRoadZ = pz }
      const w = 1 / (d * d + 4) ** 2
      wSum += w
      hSum += w * e
      // Include the interpolation footprint of the 5 m triangles on switchbacks.
      const edge = this.landscape ? ROAD_EDGE + 3 : ROAD_EDGE
      cap = Math.min(cap, e - 0.3 + Math.max(0, d - edge))
    })
    if (this.landscape) {
      // The DEM describes hillsides, not the engineered road bench. Honour all nearby
      // switchbacks and keep the 5 m grid below the shoulders even on a steep cutting.
      if (sample) sample.clearance = nearDist
      let dem = this.landscape.elevation(x, z)
      // The tiles carry the sea floor, and a few metres of noise along the shore: the sea and
      // the estuaries lie flat at 0 m. Inland water stays at local elevation.
      const river = this.landscape.river
      let mapped = sample || river || dem < SEA_LEVEL_WATER_M ? this.landscape.water(x, z) : 0
      if (this.landscape.scenery?.features.crossing && nearDist < 46 && nearElev > 1.2) {
        const c = channels.find(c => nearM >= c.from && nearM <= c.to)
        if (c) {
          const open = smoothstep(0, 18, Math.min(nearM-c.from,c.to-nearM)) * (1-smoothstep(32,46,nearDist))
          mapped = Math.max(mapped, open)
          if (open === 1) {
            if (sample) sample.water = 1
            return 0
          }
        }
      }
      if (sample) sample.water = mapped
      const water = dem < SEA_LEVEL_WATER_M ? mapped : 0
      if (water > 0) {
        // Where the route's heights put a causeway at sea level, the water stays below it.
        const level = Math.min(0, nearElev - 1.2) * (1 - smoothstep(20, 46, nearDist))
        dem += (level - dem) * smoothstep(0.2, 0.6, water)
      }
      // Fractured ledges on exposed Alpine slopes only. Deform the same
      // surface sampled by rocks and plants, leaving the road bench intact.
      if (dem > this.landscape.style.fractureStart && nearDist > 13) {
        const bare = this.landscape.bare(x, z)
        const exposure = this.landscape.karst
          ? Math.max(bare, 1 - this.landscape.forest(x, z))
          : Math.max(bare, smoothstep(this.landscape.style.fractureFull, this.landscape.style.bareFull, dem))
        if (exposure > 0) {
          const east = this.landscape.elevation(x + 12, z) - this.landscape.elevation(x - 12, z)
          const south = this.landscape.elevation(x, z + 12) - this.landscape.elevation(x, z - 12)
          const slope = smoothstep(7, 21, Math.hypot(east, south))
          const fracture = fbm(x / 32, z / 32, 98)
          const bed = (dem - x * 0.22 + z * 0.09 + 9 * fracture) / 18
          const t = bed - Math.floor(bed)
          const ledge = smoothstep(0.39, 0.61, t) - t
          if (this.landscape.mountainPass) {
            // Smaller ridges below the DEM sample spacing. Fade at the
            // skyline handoff is handled with the rest of each local tile.
            const ribs = .33 - Math.abs(valueNoise(x / 17, z / 17, 522))
            dem += slope * smoothstep(19, 52, nearDist) * exposure * (ribs * 6 + fracture * 5)
          }
          dem += slope * exposure * smoothstep(13, 35, nearDist) * smoothstep(this.landscape.style.fractureStart, this.landscape.style.fractureFull, dem)
            * (ledge * 5 + fracture * 4)
        }
      }
      const ceiling = this.venueFloor?.(x,z) ?? Infinity
      let height = dem
      if (wSum) {
        const bed = hSum / wSum - 0.42
        const weight = smoothstep(8, 44, nearDist)
        const cut = Math.min(cap - 0.12, bed + (dem - bed) * weight)
        height = cut + (dem - cut) * smoothstep(32, 45, nearDist)
      }
      if (river && mapped > 0) {
        // A 24 m cover cell can straddle the entire cycle path. Reserve a
        // dry verge and give higher embankments more room to descend.
        // Check the next half-cell away from the road. Where coverage
        // falls away on the inland side, don't cut a second bank there.
        if (nearDist > 0 && nearDist < 46) {
          const reach = 12 * (1 - smoothstep(30, 46, nearDist)) / nearDist
          mapped = Math.min(mapped, this.landscape.water(x - toRoadX * reach, z - toRoadZ * reach))
        }
        const level = this.landscape.riverLevel(x, z)
        const edge = wSum ? nearDist - this.landscape.roadHalfWidth(nearM) : Infinity
        const bank = RIVER_VERGE_M + 6 + Math.min(16, Math.max(0, nearElev - level) * .8)
        // Match the approximate gradient of the cover raster at the cut.
        if (sample) sample.water = Math.min(mapped, Math.max(0, .5 + (edge - bank) / 40))
        // Finish the slope on dry ground so the 5 m triangles crossing the
        // waterline are already level. Planting queries use this surface too.
        const flatten = smoothstep(.12, .43, mapped) * smoothstep(RIVER_VERGE_M, bank - 3, edge)
        return Math.min(ceiling, height + (level - height) * flatten)
      }
      if (!wSum) return Math.min(ceiling, dem)
      if (this.landscape.scenery?.features.verge && nearDist < 11 && nearElev < 2100 && water < 0.1) {
        // A broad drainage hollow in the first ground row, shared with every planting query.
        const ditch = smoothstep(4.5, 6, nearDist) * (1 - smoothstep(6, 11, nearDist))
        return height - 0.17 * ditch * (1 - this.landscape.built(x, z))
      }
      if (this.landscape.scenery?.features.crossing && water > 0) {
        return Math.min(height, height + (dem - height) * smoothstep(0.2,0.6,water))
      }
      return Math.min(ceiling, height)
    }
    // Far field: smooth inverse-distance blend over coarse route points, faded in between
    // 60 and 150 m from the road (a nearest-point lookup would make terraced cliffs).
    const far = smoothstep(60, BLEND_RADIUS, nearDist)
    let farElev = 0
    if (far > 0) {
      let fw = 0
      let fh = 0
      for (const p of this.coarse) {
        const w = 1 / ((p.x - x) ** 2 + (-p.z - z) ** 2 + 100)
        fw += w
        fh += w * p.elevationM
      }
      farElev = fh / fw
    }
    if (nearDist === Infinity) {
      nearElev = farElev
      wSum = 1
      hSum = farElev
    }
    const t = smoothstep(ROAD_CLEARANCE, 30, nearDist)
    const nearBase = nearElev - 0.3 + (hSum / wSum - nearElev + 0.3) * t
    const base = nearBase + (farElev - nearBase) * far
    const amp = t * (6 + Math.min(nearDist, 400) * 0.12)
    return Math.min(cap, base + amp * fbm(x / 180, z / 180, 7))
  }
}

const cellKey = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768)

const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

const TILE = 200 // m
const FADE_START_M = 650
// Skyline and sky draw at 10 and 20. Keep opaque foreground tiles early
// for depth rejection. Allow for a tile corner and the 4 m streaming step.
function terrainOrder(distance: number) {
  return distance + TILE / Math.SQRT2 + 5 >= FADE_START_M ? 21 : 2
}
const RES = 5 // m between vertices
// Fully build tiles before even their nearest corner enters the visible transition.
const LOAD_RADIUS = 1150
const UNLOAD_RADIUS = 1400
// Cover the 900 m visual fade, including corners of the 200 m tiles and the lap overshoot.
const RESTART_RADIUS = 1080

type TileRows = { i: number; j: number; row: number; pos: Float32Array; col: Float32Array; edge: Float32Array; water: Float32Array; rows?: Float32Array }

function newTile(i: number, j: number, parcels: boolean): TileRows {
  const n = TILE / RES + 1
  return { i, j, row: 0, pos: new Float32Array(n * n * 3), col: new Float32Array(n * n * 3), edge: new Float32Array(n * n), water: new Float32Array(n * n),
    rows: parcels ? new Float32Array(n * n * 4) : undefined }
}

/** Strength of the filtered row pattern by parcel kind: vines, olives (crowns only), orchards, field drills. */
const ROW_STRENGTH = { vineyard: 1, olive: 0, orchard: 0.55, field: 0.2 }

const LIMESTONE = new THREE.Color(0xada18d)
const PASTURE = new THREE.Color(0xb9a870)
const TIMBER = new THREE.Color(0x858448)
const STREET = new THREE.Color(0x9e978a)
const LAWN = new THREE.Color(0x82934e)
const SALT_GRASS = new THREE.Color(0xc8bc86)
const LEY = new THREE.Color(0x788749)
const OCHRE = new THREE.Color(0xba8956)
const HAY = new THREE.Color(0xb7a36c)
const GRASS = new THREE.Color(0x5f8f3e)
const GRASS_DARK = new THREE.Color(0x3f6b2c)
const GRASS_DRY = new THREE.Color(0x8c9150)
const NEEDLES = new THREE.Color(0x5b4e35)
const FOREST_FLOOR = new THREE.Color(0x2f4a24)
const ROCK = new THREE.Color(0x8a8378)
const SNOW = new THREE.Color(0xf1f4f7)
const BRACKEN = new THREE.Color(0x5d7330)
const tint: [number, number, number] = [1, 1, 1]

/**
 * Terrain as square tiles streamed around the rider: tiles within LOAD_RADIUS are built
 * nearest-first, a few rows at a time within a per-frame time budget (a tile costs tens of
 * ms on integrated GPUs' CPUs), and tiles beyond UNLOAD_RADIUS have their geometry disposed.
 */
export class TerrainMesh {
  readonly group = new THREE.Group()
  private tiles = new Map<string, THREE.Mesh>()
  private material = new THREE.MeshLambertMaterial({ vertexColors: true })
  private checkedX = Infinity
  private checkedZ = Infinity
  private pending: TileRows | null = null
  private restart?: { tiles: Map<string, THREE.Mesh>; queue: [number, number][]; pending: TileRows | null }

  constructor(readonly field: TerrainField) {
    if (field.landscape) {
      this.material.map = field.landscape.surfaceMap ?? groundGrain()
      const relief = field.landscape.reliefMap
      if (relief) {
        this.material.onBeforeCompile = shader => {
          shader.uniforms.stoneBand = { value: field.landscape!.limestone ? field.landscape!.rockBand : new THREE.Vector2(2100, 2460) }
          shader.uniforms.scannedSurface = { value: Number(!!field.landscape!.surfaceMap) }
          shader.uniforms.surfaceRelief = { value: field.landscape!.style.surfaceReliefM }
          shader.uniforms.surfaceColour = { value: field.landscape!.surfaceColour ?? this.material.map }
          shader.uniforms.shoulderBlend = { value: field.landscape!.assets.shoulderBlend }
          shader.uniforms.hasSurfaceColour = { value: Number(!!field.landscape!.surfaceColour) }
          shader.uniforms.faceMap = { value: field.landscape!.faceMap }
          shader.uniforms.faceStrength = { value: field.landscape!.style.faceDetail }
          shader.uniforms.reliefMap = { value: relief }
          shader.uniforms.bounds = { value: field.landscape!.reliefBounds }
          shader.vertexShader = '#ifdef PARCEL_ROWS\nattribute vec4 parcelRow; varying vec4 vParcelRow; varying vec2 vParcelPos;\n#endif\nattribute float roadDistance; varying float vRoadDistance; uniform vec4 bounds; uniform sampler2D reliefMap; varying vec4 vFace; varying vec3 vSide; varying vec3 vSideNormal;\n' +
            shader.vertexShader.replace('#include <color_vertex>', `
              #include <color_vertex>
              vSide = position / 13.0;
              vSideNormal = normal;
              vRoadDistance = roadDistance;
              #ifdef PARCEL_ROWS
              vParcelRow = parcelRow;
              vParcelPos = position.xz;
              #endif
              float region = smoothstep(230.0, 545.0, length(position.xz + modelMatrix[3].xz));
              vFace.xy = (position.xz + position.y * vec2(0.31, -0.46)) / 345.0;
              vFace.z = region;
              vFace.w = mix(1.0 - smoothstep(0.63, 0.94, normal.y), 1.0, region);
              if (region > 0.0) {
                vec2 uvRegion = (position.xz - bounds.xy) * bounds.zw;
                vColor.rgb = mix(vColor.rgb, textureLod(reliefMap, vec2(uvRegion.x, 1.0 - uvRegion.y), 0.0).rgb, region);
              }
            `)
          shader.fragmentShader = '#ifdef PARCEL_ROWS\nvarying vec4 vParcelRow; varying vec2 vParcelPos;\n#endif\nuniform float shoulderBlend; uniform sampler2D surfaceColour; uniform float hasSurfaceColour; varying float vRoadDistance; uniform vec2 stoneBand; uniform float scannedSurface; uniform float surfaceRelief; uniform float faceStrength; uniform sampler2D faceMap; varying vec4 vFace; varying vec3 vSide; varying vec3 vSideNormal;\n' +
            shader.fragmentShader.replace('#include <map_fragment>', `
              // The grain is projected from above; on cut faces and cliffs that
              // stretches it into streaks. Project it from the side there instead.
              vec4 sampledDiffuseColor = vec4(1.0);
              vec2 sideX = vSide.zy, sideZ = vSide.xy;
              vec2 gxX = dFdx(sideX), gyX = dFdy(sideX), gxZ = dFdx(sideZ), gyZ = dFdy(sideZ);
              vec2 gx = dFdx(vMapUv), gy = dFdy(vMapUv);
              vec3 n = normalize(vSideNormal);
              #ifdef KARST
              float wall = 1.0 - smoothstep(.68, .94, n.y);
              wall = max(wall, smoothstep(160., 690., vSide.y * 13.) * smoothstep(5., 17., vRoadDistance));
              #else
              float wall = 1.0 - smoothstep(.5, .78, n.y);
              #endif
              float shoulder = (1.0 - smoothstep(4.4, 8.5, vRoadDistance)) * (1.0 - vFace.z) * (1.0 - waterMask);
              // At full regional blend colour_fragment replaces this albedo
              // entirely. Skip those discarded lookups on distant terrain.
              if (vFace.z < 1.0) {
              sampledDiffuseColor = textureGrad(map, vMapUv, gx, gy);
              if (wall > 0.0) {
                float facing = abs(n.x) / (abs(n.x) + abs(n.z) + 1e-4);
                vec4 side = mix(textureGrad(map, sideZ, gxZ, gyZ), textureGrad(map, sideX, gxX, gyX), facing);
                sampledDiffuseColor = mix(sampledDiffuseColor, side, wall);
              }
              if (scannedSurface > 0.5) {
                float stone = max(wall, smoothstep(stoneBand.x, stoneBand.y, vSide.y * 13.0));
                // Pale scree reflects diffuse light between the stones. Reduce
                // contrast on broad aprons while retaining angular cliff detail.
                float albedo = mix(sampledDiffuseColor.r, sampledDiffuseColor.g, stone);
                albedo = mix(.55, albedo, 1. - stone * (1. - faceStrength));
                #ifdef DETAILED_GROUND
                // A second grain at blade and pebble scale breaks up the
                // stretched aerial scan at the edge of the road.
                vec2 micro = textureGrad(map, vMapUv.yx * 4.3, gx.yx * 4.3, gy.yx * 4.3).rg;
                albedo *= clamp(.53 + .85 * mix(micro.r, micro.g, max(stone, shoulder)), .58, 1.45);
                shoulder *= smoothstep(.05, .69, micro.g);
                #endif
                sampledDiffuseColor = vec4(vec3(albedo), 1.0);
                if (hasSurfaceColour > 0.5) {
                  vec3 chroma = textureGrad(surfaceColour, vMapUv, gx, gy).rgb;
                  chroma /= max(dot(chroma, vec3(0.2126, 0.7152, 0.0722)), 0.05);
                  chroma = clamp(chroma, vec3(0.82, 0.85, 0.72), vec3(1.18, 1.18, 1.12));
                  sampledDiffuseColor.rgb *= mix(vec3(1.0), chroma, 0.5 * (1.0 - max(stone, shoulder)));
                }
              }
              }
              diffuseColor *= mix(sampledDiffuseColor, vec4(1.0), waterMask);
            `).replace('#include <normal_fragment_maps>', `
              #include <normal_fragment_maps>
              // Reuse the filtered albedo height. Derivatives supply a small
              // surface slope without another texture fetch or displacement.
              if (surfaceRelief > 0.0 && vFace.z < 1.0) {
              vec3 dp0 = dFdx(-vViewPosition), dp1 = dFdy(-vViewPosition);
              vec3 r0 = cross(dp1, normal), r1 = cross(normal, dp0);
              float determinant = dot(dp0, r0);
              vec3 gradient = dFdx(sampledDiffuseColor.r) * r0 + dFdy(sampledDiffuseColor.r) * r1;
              normal = normalize(abs(determinant) * normal - sign(determinant) * surfaceRelief * (1.0 - vFace.z) * (1.0 - waterMask) * gradient);
              }
            `).replace('#include <color_fragment>', `
              float detail = texture2D(faceMap, vFace.xy).r - 0.5;
              float green = smoothstep(0.0, 0.02, vColor.g - max(vColor.r, vColor.b));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), vFace.z) * (1.0 + 1.5 * detail * vFace.w * faceStrength * (1.0 - 0.7 * green) * (1.0 - waterMask));
              #include <color_fragment>
              // Weathered gravel and soil merge into the meadow at the road
              // bench. The carriageway remains the existing road mesh.
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.18, 0.155, 0.12) * sampledDiffuseColor.rgb, shoulder * shoulderBlend);
              #ifdef PARCEL_ROWS
              // Vine, orchard and drill rows. The pattern has zero mean, so the colour averages
              // to the baked parcel tint in the relief. It fades where rows fall under 5 px.
              if (vParcelRow.x > 0.01 && vFace.z < 1.0) {
                float phase = dot(vParcelPos, vParcelRow.yz);
                float w = max(fwidth(phase), 1e-4);
                float band = clamp((0.22 - abs(fract(phase) - 0.5)) / w + 0.5, 0.0, 1.0);
                float rows = (band - 0.44) * (1.0 - smoothstep(0.2, 0.45, w)) * vParcelRow.x * (1.0 - vFace.z) * (1.0 - waterMask);
                diffuseColor.rgb *= 1.0 + vec3(-0.42, -0.2, -0.55) * rows;
              }
              #endif
            `)
        }
      }
      if (field.landscape.scenery?.features.geology && field.landscape.reliefMap) {
        applyGeology(this.material, field.landscape.geologyMap, field.landscape.geologyBounds, field.landscape.geologyExposure)
      }
      if (field.landscape.cliff && relief) {
        mountainFaces(this.material, field.landscape.cliff, field.landscape.rockBand)
      }
      filterShadows(this.material)
      // Reveal local relief gradually over the permanent skyline. The world is
      // translated by -riderPos, so this follows the rider on every draw.
      const detail = !!field.landscape.scenery?.features.water || field.landscape.karst
      if (field.landscape.detailed) this.material.defines = { ...this.material.defines, DETAILED_GROUND: 1 }
      if (field.landscape.karst) this.material.defines = { ...this.material.defines, KARST: 1 }
      if (detail) this.material.defines = { ...this.material.defines, WATER_DETAIL: 1 }
      // Material defines are part of the program cache key; routes without parcels keep theirs.
      if (this.rows && field.landscape.reliefMap) this.material.defines = { ...this.material.defines, PARCEL_ROWS: 1 }
      // Blend the outer tiles into the already drawn range. Coverage only
      // weights RGB. The canvas must remain opaque over a light page at night.
      this.material.blending = THREE.CustomBlending
      this.material.blendSrc = THREE.SrcAlphaFactor
      this.material.blendDst = THREE.OneMinusSrcAlphaFactor
      this.material.blendSrcAlpha = THREE.OneFactor
      this.material.blendDstAlpha = THREE.OneMinusSrcAlphaFactor
      if (detail && field.landscape.region) this.material.defines = { ...this.material.defines, REGIONAL_WATER: 1 }
      const surface = this.material.onBeforeCompile
      this.material.onBeforeCompile = function (shader, renderer) {
        surface.call(this, shader, renderer)
        waterShader(shader, detail, field.landscape)
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
          #include <opaque_fragment>
          gl_FragColor.a = coverage;
        `)
        shader.vertexShader = 'varying vec2 vTerrainRange;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
          #include <begin_vertex>
          vTerrainRange = position.xz + modelMatrix[3].xz;
        `)
        shader.fragmentShader = 'varying vec2 vTerrainRange;\n' + shader.fragmentShader.replace('#include <clipping_planes_fragment>', `
          #include <clipping_planes_fragment>
          float coverage = 1.0 - smoothstep(${FADE_START_M}.0, 900.0, length(vTerrainRange));
          if (coverage <= 0.) discard;
        `)
      }
    }
  }

  /** Stream tiles around the rider (three.js coordinates), spending at most `budgetMs`. */
  update(x: number, z: number, budgetMs = this.field.landscape ? 1.5 : 4) {
    const stream = this.field.landscape?.scenery?.features.streaming
    // Recheck the outer preload ring after 4 m. Explicit preparation, seeks
    // and flyovers always drain the complete requested radius.
    if (stream && !this.pending && budgetMs <= 1.5 && Math.hypot(x - this.checkedX, z - this.checkedZ) < 4) return
    const deadline = performance.now() + (stream && budgetMs === 1.5 ? 0.9 : budgetMs)
    for (const [key, mesh] of this.tiles) {
      const [i, j] = key.split(',').map(Number)
      const distance = Math.hypot((i + 0.5) * TILE - x, (j + 0.5) * TILE - z)
      if (this.field.landscape) mesh.renderOrder = terrainOrder(distance)
      if (distance > UNLOAD_RADIUS) {
        this.group.remove(mesh)
        mesh.geometry.dispose()
        this.tiles.delete(key)
      }
    }
    while (performance.now() < deadline) {
      if (!this.pending) {
        const next = this.nearestMissing(x, z)
        if (!next) {
          this.checkedX = x
          this.checkedZ = z
          return
        }
        this.pending = newTile(...next, this.rows)
      }
      this.buildRow(this.pending)
      if (this.pending.row === TILE / RES + 1) {
        const mesh = this.finish(this.pending)
        if (this.field.landscape) {
          mesh.renderOrder = terrainOrder(Math.hypot((this.pending.i + .5) * TILE - x, (this.pending.j + .5) * TILE - z))
        }
        this.tiles.set(this.pending.i + ',' + this.pending.j, mesh)
        this.group.add(mesh)
        this.pending = null
      }
    }
  }

  /** Build a second, bounded view without moving the live streaming window. */
  preloadRestart(x: number, z: number, budgetMs = 0.9) {
    const deadline = performance.now() + budgetMs
    if (!this.restart) {
      const r = Math.ceil(RESTART_RADIUS / TILE)
      const cx = Math.floor(x / TILE), cz = Math.floor(z / TILE)
      const tiles: { i: number; j: number; distance: number }[] = []
      for (let i = cx - r; i <= cx + r; i++)
        for (let j = cz - r; j <= cz + r; j++) {
          const distance = Math.hypot((i + 0.5) * TILE - x, (j + 0.5) * TILE - z)
          if (distance < RESTART_RADIUS) tiles.push({ i, j, distance })
        }
      const queue = tiles.sort((a, b) => b.distance - a.distance).map(({ i, j }): [number, number] => [i, j])
      this.restart = { tiles: new Map(), queue, pending: null }
    }
    const restart = this.restart
    while ((restart.pending || restart.queue.length) && performance.now() < deadline) {
      const tile = restart.pending ??= newTile(...restart.queue.pop()!, this.rows)
      this.buildRow(tile)
      if (tile.row === TILE / RES + 1) {
        const mesh = this.finish(tile)
        // Submit the buffers once out of view, where the terrain coverage shader
        // discards them. Uploading the whole start view on the crossing can stall.
        mesh.frustumCulled = false
        mesh.onAfterRender = () => {
          mesh.removeFromParent()
          this.restoreTileDraw(mesh)
        }
        this.group.add(mesh)
        restart.tiles.set(tile.i + ',' + tile.j, mesh)
        restart.pending = null
      }
    }
  }

  /** Discard unfinished rows from the other end of the route before a jump. */
  restartAtStart(): boolean {
    const restart = this.restart
    if (!restart) return false
    this.restart = undefined
    this.checkedX = this.checkedZ = Infinity
    this.pending = null
    for (const [key, mesh] of restart.tiles) {
      this.restoreTileDraw(mesh)
      if (this.tiles.has(key)) {
        mesh.removeFromParent()
        mesh.geometry.dispose()
      } else {
        this.tiles.set(key, mesh)
        this.group.add(mesh)
      }
    }
    return !restart.queue.length && !restart.pending
  }

  cancelRestart() {
    if (!this.restart) return
    for (const mesh of this.restart.tiles.values()) {
      mesh.removeFromParent()
      mesh.geometry.dispose()
    }
    this.restart = undefined
  }

  private restoreTileDraw(mesh: THREE.Mesh) {
    mesh.frustumCulled = true
    mesh.onAfterRender = THREE.Object3D.prototype.onAfterRender
  }

  /** Tiles within the load radius of (x, z) that are not built yet. */
  remaining(x: number, z: number): number {
    const r = Math.ceil(LOAD_RADIUS / TILE)
    let n = 0
    for (let i = Math.floor(x / TILE) - r; i <= Math.floor(x / TILE) + r; i++)
      for (let j = Math.floor(z / TILE) - r; j <= Math.floor(z / TILE) + r; j++)
        if (Math.hypot((i + 0.5) * TILE - x, (j + 0.5) * TILE - z) < LOAD_RADIUS && !this.tiles.has(i + ',' + j)) n++
    return n
  }

  private nearestMissing(x: number, z: number): [number, number] | null {
    const r = Math.ceil(LOAD_RADIUS / TILE)
    const cx = Math.floor(x / TILE)
    const cz = Math.floor(z / TILE)
    let best: [number, number] | null = null
    let bestD = LOAD_RADIUS
    for (let i = cx - r; i <= cx + r; i++)
      for (let j = cz - r; j <= cz + r; j++) {
        const d = Math.hypot((i + 0.5) * TILE - x, (j + 0.5) * TILE - z)
        if (d < bestD && !this.tiles.has(i + ',' + j)) {
          bestD = d
          best = [i, j]
        }
      }
    return best
  }

  private get rows() {
    const map = this.field.landscape
    return !!map?.parcels || map?.region === 'paris-roubaix'
  }

  private buildRow(p: TileRows) {
    const n = TILE / RES + 1
    const c = new THREE.Color()
    const a = p.row++
    const sample = { clearance: Infinity, water: 0 }
    for (let b = 0; b < n; b++) {
      const x = p.i * TILE + b * RES
      const z = p.j * TILE + a * RES
      const y = this.field.heightAt(x, z, sample)
      p.edge[a * n + b] = Math.min(64, sample.clearance)
      const k = (a * n + b) * 3
      p.pos[k] = x
      p.pos[k + 1] = y
      p.pos[k + 2] = z
      const v = fbm(x / 40, z / 40, 3)
      const map = this.field.landscape
      if (map) {
        const dry = smoothstep(map.style.dryStart, map.style.dryFull, y + v * 300)
        const band = fbm(x / 13, (z + y * 1.7) / 7, 77)
        // Staged parcels: vines, olives and orchards replace mapped tree cover, as in the relief.
        const hit = map.parcels?.at(x, z)
        const cultivated = hit && hit.parcel.kind !== 'field' ? hit.parcel : undefined
        // Shade the forest floor progressively beyond the visible crowns.
        const woods = cultivated ? 0 : map.forest(x, z)
        const clearance = sample.clearance
        const karst = map.karst
        c.copy(map.meadowColour).lerp(PASTURE, dry).lerp(TIMBER, woods)
        if (map.region && !cultivated) {
          const open = (1 - woods) * smoothstep(3, 10, clearance)
          const straw = smoothstep(-.36, .51, v + .57 * band)
          if (map.region === 'chianti') c.lerp(OCHRE, open * straw * .48)
          else if (map.region === 'oosterschelde') c.lerp(SALT_GRASS, open * straw * .64)
          else c.lerp(LEY, open * (1 - straw) * .53)
        }
        if (karst) {
          const exposure = smoothstep(130, 680, y + 145 * v + 105 * band)
          c.lerp(LIMESTONE, exposure * (1 - woods) * smoothstep(4, 17, clearance))
        }
        c.lerp(FOREST_FLOOR, woods * smoothstep(8, 36, clearance) * 0.96)
        if (map.detailed) {
          // Patches of old needles and warm earth under the live canopy.
          const litter = smoothstep(-.46, .38, band + .55 * v)
          c.lerp(NEEDLES, woods * (.17 + .53 * litter) * smoothstep(5, 23, clearance))
        }
        if ((map.scenery?.features.verge || map.region) && clearance < 18) {
          const patch = valueNoise(x / 4, z / 4, 773)
          c.multiplyScalar(1 - (0.08 + 0.19 * patch) * (1 - smoothstep(7, 18, clearance)))
        }
        c.lerp(map.rockColour, Math.max(map.bare(x, z), smoothstep(map.style.bareStart, map.style.bareFull, y + v * 80)))
        if (map.scenery?.features.parkland) {
          // Grazed sward, tussocks and bracken stands on the open acid grassland. The mosaic
          // stays close to the meadow's average so it meets the relief without a seam.
          const bracken = smoothstep(0.2, 0.5, valueNoise(x / 37 + 9, z / 37, 223)) * (1 - woods)
          c.multiplyScalar(1 + 0.15 * valueNoise(x / 53, z / 53, 211)).lerp(BRACKEN, 0.5 * bracken)
        }
        // Villages: lawns and gardens between the houses in the valleys, with gravel yards;
        // yards and car parks up at the pass.
        const field = hit?.parcel.kind === 'field' ? hit.parcel : undefined
        const crop = field ? 1 : hit ? 0 : map.style.architecture === 'lowlands' ? map.cropland(x, z) : 0
        if (crop > 0) {
          // Farmland: a patchwork of parcels, not one meadow.
          c.lerp(HAY, crop * 0.62)
          const [r, g, b] = field ? parcelTint('field', field.seed, field.heading, x, z, hit!.edge, tint) : fieldTint(x, z, tint)
          c.setRGB(c.r * (1 + (r - 1) * crop), c.g * (1 + (g - 1) * crop), c.b * (1 + (b - 1) * crop))
        }
        if (cultivated) {
          const [r, g, b] = parcelTint(cultivated.kind, cultivated.seed, cultivated.heading, x, z, hit!.edge, tint)
          c.setRGB(c.r * r, c.g * g, c.b * b)
        }
        const built = map.built(x, z)
        const lawn = (1 - smoothstep(map.style.lawnStart, map.style.lawnFull, y)) * (1 - 0.8 * smoothstep(0.1, 0.35, fbm(x / 23, z / 23, 31)))
        c.lerp(LAWN, built * 0.8 * lawn)
        c.lerp(HAY, lawn * built * smoothstep(-0.15, 0.7, v) * 0.63)
        c.lerp(STREET, built * 0.82 * (1 - lawn))
        c.lerp(SNOW, smoothstep(map.style.snowStart, map.style.snowFull, y + band * 135))
        c.multiplyScalar(1.28 + v * 0.58 + band * 0.57)
        const water = sample.water
        p.water[a*n+b] = water
        if (p.rows && hit) {
          // Row pattern for the fragment shader: strength, then the across-row normal per metre
          // of spacing. Row centres sit at dot(p, n) = (k + 0.5) * spacing, as in Vineyards.ts.
          const amp = ROW_STRENGTH[hit.parcel.kind] * smoothstep(0.5, 2.5, hit.edge) * smoothstep(2, 5, clearance) * (1 - water) * (1 - built)
          p.rows[(a * n + b) * 4] = amp
          p.rows[(a * n + b) * 4 + 1] = -hit.parcel.uz / hit.parcel.spacingM
          p.rows[(a * n + b) * 4 + 2] = hit.parcel.ux / hit.parcel.spacingM
        }
        if (p.rows && !hit && crop > 0 && (map.region === 'paris-roubaix' || map.region === 'flanders')) {
          // Unsurveyed rows follow the same strip direction as fieldTint.
          const index = (a * n + b) * 4
          p.rows[index] = .83 * crop * smoothstep(4, 9, clearance) * (1 - built) * (1 - water)
          p.rows[index + 1] = -Math.sin(FIELD_ANGLE) / .86
          p.rows[index + 2] = Math.cos(FIELD_ANGLE) / .86
        }
        c.toArray(p.col, k)
        continue
      }
      c.copy(GRASS).lerp(GRASS_DARK, 0.5 + 0.5 * v)
      // Large patches of drier meadow, and darker ground where the forests are.
      c.lerp(GRASS_DRY, 0.55 * smoothstep(0.05, 0.45, fbm(x / 400, z / 400, 23)))
      c.lerp(FOREST_FLOOR, 0.7 * forestDensity(x, z))
      const rock = smoothstep(2050, 2350, y + v * 80)
      if (rock > 0) c.lerp(ROCK, rock)
      const snow = smoothstep(2550, 2750, y + v * 120)
      if (snow > 0) c.lerp(SNOW, snow)
      p.col[k] = c.r
      p.col[k + 1] = c.g
      p.col[k + 2] = c.b
    }
  }

  private finish(p: NonNullable<TerrainMesh['pending']>) {
    const n = TILE / RES + 1
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(p.pos, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(p.col, 3))
    geo.setAttribute('waterWeight', new THREE.BufferAttribute(p.water, 1))
    geo.setAttribute('roadDistance', new THREE.BufferAttribute(p.edge, 1))
    if (p.rows) geo.setAttribute('parcelRow', new THREE.BufferAttribute(p.rows, 4))
    geo.setIndex(tileIndex(n))
    geo.computeVertexNormals()
    if (this.field.landscape) {
      const uv = new Float32Array(n * n * 2)
      const normal = geo.getAttribute('normal')
      const temp = new THREE.Vector3()
      for (let v = 0; v < n * n; v++) {
        const x = p.pos[v * 3], z = p.pos[v * 3 + 2]
        // Warp the repeating grain in world space so the long scree slopes
        // don't show a regular lattice. Neighbouring tiles share the warp.
        const warp = fbm(x / 19, z / 19, 63)
        uv[v * 2] = (x * 0.82 + z * 0.57 + 6 * warp) / 13
        uv[v * 2 + 1] = (z * 0.82 - x * 0.57 - 5 * fbm(z / 17, x / 17, 72)) / 13
        // Both neighbouring tiles sample the same central difference at the seam.
        if (v % n === 0 || v % n === n - 1 || v < n || v >= n * (n - 1)) {
          temp.set(this.field.heightAt(x - RES, z) - this.field.heightAt(x + RES, z), 2 * RES,
            this.field.heightAt(x, z - RES) - this.field.heightAt(x, z + RES)).normalize()
          normal.setXYZ(v, temp.x, temp.y, temp.z)
        }
      }
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    }
    // Steep ground shows bare rock, whatever the altitude.
    const normals = geo.getAttribute('normal')
    const c = new THREE.Color()
    for (let v = 0; v < normals.count; v++) {
      const karst = this.field.landscape?.karst
      let rock = karst ? smoothstep(.96, .72, normals.getY(v)) : smoothstep(0.7, 0.5, normals.getY(v))
      if (rock <= 0) continue
      c.fromArray(p.col, v * 3)
      if (this.field.landscape) {
        // Mapped forest holds on steep valley walls; only near-sheer faces show rock.
        rock *= 1 - 0.85 * this.field.landscape.forest(p.pos[v * 3], p.pos[v * 3 + 2]) * smoothstep(0.3, 0.5, normals.getY(v))
        // Preserve the larger bands of lighter stone even on a sheer face.
        const band = fbm(p.pos[v * 3] / 31, (p.pos[v * 3 + 1] + p.pos[v * 3 + 2] * 0.09) / 9, 49)
        c.lerp(karst ? LIMESTONE : ROCK, 0.68 * rock).multiplyScalar(1 + rock * band * 0.72)
      } else c.lerp(ROCK, rock)
      c.toArray(p.col, v * 3)
    }
    const mesh = new THREE.Mesh(geo, this.material)
    if (this.field.landscape) mesh.renderOrder = 2
    mesh.receiveShadow = true
    return mesh
  }

  dispose() {
    this.cancelRestart()
    this.pending = null
    for (const mesh of this.tiles.values()) mesh.geometry.dispose()
    this.tiles.clear()
    this.group.clear()
    const shared = this.field.landscape?.surfaceMap
    this.field.landscape?.disposeRelief()
    if (this.material.map !== shared) this.material.map?.dispose()
    this.material.dispose()
  }
}

let cachedIndex: number[] | null = null
function tileIndex(n: number): number[] {
  if (cachedIndex) return cachedIndex
  const index: number[] = []
  for (let a = 0; a < n - 1; a++)
    for (let b = 0; b < n - 1; b++) {
      const p = a * n + b
      index.push(p, p + n, p + 1, p + 1, p + n, p + n + 1)
    }
  return (cachedIndex = index)
}
