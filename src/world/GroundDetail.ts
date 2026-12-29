import { sward } from './regional'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { type RoutePoint, sampleRoute } from '../route/RouteBuilder'
import { fadeGroundDetail, ROCK_RANGE_M } from './alpineMaterials'
import { schist } from './alpineGeometry'
import { meadow } from './surfaceTextures'
import { grainScree, SCREE_EDGE_M, screePatch } from './geology'
import { rng, valueNoise } from './noise'
import { ROAD_HALF_WIDTH } from './RoadMesh'
import { forestDensity } from './ScenerySpawner'
import { edgeScale, slotCentres, slotsNear } from './slotWindow'
import type { Wind } from './sway'
import { RIVER_VERGE_M, type TerrainField } from './TerrainMesh'

// The ground within ~20 m of the road, where most of what the rider sees is: grass tufts,
// flowers and boulders. Same streaming scheme as the trees, on a finer grid and a smaller
// radius around the rider.
const SLOT_M = 5
const RADIUS_M = 250
const FADE_M = 60
const PLANT_RANGE_M = 96
const BLOOM_RANGE_M = 55
const CANDIDATES = 16 // per slot and side
const NEAR = ROAD_HALF_WIDTH + 1.1 // just past the verge
const FAR = ROAD_HALF_WIDTH + 20
// Include the verge offset and rider movement before the next slot update.
const SLOT_MARGIN_M = FAR + 2 * SLOT_M
const MAX_PER_KIND = 6000
const TREELINE_M = 2150
const SNOWLINE_M = 2650

const KINDS = ['tuft', 'flower', 'boulder'] as const
type Kind = (typeof KINDS)[number]
const SWAY_M: Record<Kind, number> = { tuft: 0.14, flower: 0.08, boulder: 0 } // tip movement in a strong wind

const ALPINE_FLOWERS = [0xfff9df, 0xf3cb52, 0x879bd4, 0xc28cbb]
const COASTAL_FLOWERS = [0xf8e8c1, 0xe6b34b, 0xd88a73]
const FLOWER_COLOURS = [0xf5f2ea, 0xf3d23a, 0xb57ad8, 0xc78da0, 0x7f94bb, 0xf0a0c0]

function withColor(geo: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo
  const c = new THREE.Color(color)
  const n = g.getAttribute('position').count
  const arr = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3)
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3))
  g.deleteAttribute('uv')
  return g
}

function kindGeometry(kind: Kind, mapped: boolean, pass = false): THREE.BufferGeometry {
  const r = rng(kind.length * 31)
  switch (kind) {
    case 'tuft': { // a clump of leaning blades
      if (mapped) {
        const plane = new THREE.PlaneGeometry(1.65, 0.37).translate(0, 0.12, 0)
        return mergeGeometries([plane, plane.clone().rotateY(Math.PI / 2)])!
      }
      const blades = Array.from({ length: 9 }, () => {
        const h = 0.3 + r() * 0.35
        const g = new THREE.ConeGeometry(0.035, h, 3).translate(0, h / 2, 0)
        g.rotateZ((r() - 0.5) * 0.7).rotateX((r() - 0.5) * 0.7)
        return withColor(g.translate((r() - 0.5) * 0.25, 0, (r() - 0.5) * 0.25), r() < 0.5 ? 0x6a9a3c : 0x56852f)
      })
      return mergeGeometries(blades)!
    }
    case 'flower': { // white heads (tinted per instance) on short green stems
      if (mapped) return meadowFlowers(pass)
      const parts: THREE.BufferGeometry[] = []
      for (let i = 0; i < (mapped ? 3 : 6); i++) {
        const x = (r() - 0.5) * 0.4
        const z = (r() - 0.5) * 0.4
        const h = 0.14 + r() * 0.2
        parts.push(withColor(new THREE.CylinderGeometry(0.008, 0.008, h, 3).translate(x, h / 2, z), 0x7fa060))
        parts.push(withColor((mapped ? new THREE.OctahedronGeometry(0.055) : new THREE.IcosahedronGeometry(0.045, 0)).translate(x, h, z), 0xffffff))
      }
      return mergeGeometries(parts)!
    }
    case 'boulder':
      if (mapped) return schist()
      return withColor(new THREE.DodecahedronGeometry(0.5, 0), 0x8f8a80)
  }
}

function meadowFlowers(pass: boolean) {
  const positions: number[] = [], colors: number[] = [], masks: number[] = []
  const random = rng(407)
  const tri = (a: number[], b: number[], c: number[], hex: number, petal: number) => {
    const color = new THREE.Color(hex)
    for (const p of [a, b, c]) { positions.push(...p); colors.push(color.r, color.g, color.b); masks.push(petal) }
  }
  for (let plant = 0; plant < 3; plant++) {
    const x = (random() - 0.5) * 0.3, z = (random() - 0.5) * 0.3
    const h = (pass ? .29 : .16) + random() * .14
    for (let side = 0; side < 3; side++) {
      const a = side * Math.PI * 2 / 3, b = (side + 1) * Math.PI * 2 / 3
      const p = [x + 0.003 * Math.cos(a), 0, z + 0.003 * Math.sin(a)]
      const q = [x + 0.003 * Math.cos(b), 0, z + 0.003 * Math.sin(b)]
      tri(p, q, [q[0], h, q[2]], 0x54733b, 0); tri(p, [q[0], h, q[2]], [p[0], h, p[2]], 0x54733b, 0)
    }
    for (const sign of [-1, 1]) tri([x, h * 0.32, z], [x + sign * 0.045, h * 0.48, z + 0.012], [x + sign * 0.018, h * 0.46, z - 0.012], 0x638445, 0)
    for (let petal = 0; petal < 6; petal++) {
      const a = petal * Math.PI / 3
      // Slightly cupped blooms turn in different directions within each clump.
      const point = (angle: number, r: number, y: number) => {
        const radius = pass ? r * 1.24 : r
        const rise = pass ? radius * (.26 + .56 * Math.sin(angle + plant * 2.4)) : 0
        return [x + Math.cos(angle) * radius, y + rise, z + Math.sin(angle) * radius]
      }
      tri([x, h, z], point(a - (pass ? .35 : .17), 0.027, h + 0.007), point(a, 0.034, h + 0.003), 0xf0eee4, 1)
      tri([x, h, z], point(a, 0.034, h + 0.003), point(a + (pass ? .35 : .17), 0.027, h + 0.007), 0xf0eee4, 1)
      tri([x, h + 0.002, z], point(a, 0.006, h + 0.003), point(a + Math.PI / 3, 0.006, h + 0.003), 0xcbb45b, 0)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setAttribute('petalMask', new THREE.Float32BufferAttribute(masks, 1))
  geometry.computeVertexNormals()
  return geometry
}

// Small fans between the existing grass cards. Only the nearest 20 m need individual blades.
function bladeFan(seedHeads: boolean) {
  const pos: number[] = [], colors: number[] = []
  const random = rng(841)
  for (let i = 0; i < 32; i++) {
    const a = i * 2.4, u = Math.cos(a), v = Math.sin(a)
    const r = random() * 0.39, x = u * r, z = v * r, half = 0.004 + random() * 0.006
    pos.push(x - half*v, 0, z + half*u, x + half*v, 0, z - half*u,
      x + 0.16*u, 0.11 + random()*0.26, z + 0.16*v)
    const tip = .28 + .24 * random()
    colors.push(.052,.064,.022, .052,.064,.022, tip,tip * 1.07,tip * .48)
    if (seedHeads && i % 6 === 0) {
      // A few long bent culms with tapered seed heads above the blades.
      const h = .35 + .14 * Math.sin(i), dx = x + .19*u, dz = z + .19*v
      pos.push(x-.006*v,0,z+.006*u, x+.006*v,0,z-.006*u, dx,h,dz,
        dx-.014*v,h-.025,dz+.014*u, dx+.014*v,h-.025,dz-.014*u, dx+.08*u,h+.085,dz+.08*v)
      colors.push(.15,.16,.05, .15,.16,.05, .46,.39,.18, .45,.36,.15, .45,.36,.15, .74,.63,.36)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  return geo
}

interface Placement { kind: number; matrix: THREE.Matrix4; color: THREE.Color }

export class GroundDetail {
  readonly group = new THREE.Group()
  private meshes: THREE.InstancedMesh[]
  private blades?: THREE.InstancedMesh
  private lastSlot = Number.NaN
  private blocked: ((x: number, z: number, margin: number) => boolean) | null = null
  private cache = new Map<number, Placement[]>()
  private q = new THREE.Quaternion()
  private e = new THREE.Euler()
  private centres: Float64Array
  private matrix = new THREE.Matrix4()
  private grow = new THREE.Matrix4()

  constructor(private readonly points: RoutePoint[], private readonly field: TerrainField, wind?: Wind) {
    this.centres = slotCentres(points, SLOT_M)
    const geology = field.landscape?.scenery?.features.geology
    this.meshes = KINDS.map((kind) => {
      const rock = kind === 'boulder' && !geology ? field.landscape?.rock : undefined
      const geometry = geology && kind === 'boulder'
        ? schist() : rock?.geometry.clone() ?? kindGeometry(kind, !!field.landscape, field.landscape?.detailed)
      const mesh = new THREE.InstancedMesh(
        geometry,
        rock ? rock.createMaterial() : kind === 'tuft' && field.landscape
          ? new THREE.MeshLambertMaterial({ map: meadow(field.landscape.detailed), side: THREE.DoubleSide, alphaTest: field.landscape.detailed ? 0.21 : 0.30 })
          : new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: kind === 'boulder' }),
        MAX_PER_KIND,
      )
      mesh.setColorAt(0, new THREE.Color())
      mesh.count = 0
      mesh.name = kind
      mesh.castShadow = kind === 'boulder' && !geology
      mesh.receiveShadow = true
      geometry.computeBoundingBox()
      if (wind && SWAY_M[kind] > 0) wind.sway(mesh, geometry.boundingBox!.max.y, SWAY_M[kind])
      if (kind === 'tuft' && field.landscape?.detailed) {
        // Light crossed planes like an upward-facing mass of grass. Neither
        // face should turn black as the rider looks across the plane.
        const mat = mesh.material as THREE.MeshLambertMaterial
        const sway = mat.onBeforeCompile
        mat.onBeforeCompile = (shader, renderer) => {
          sway.call(mat, shader, renderer)
          shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', `
            #include <normal_fragment_begin>
            normal = normalize(.32 * normal + viewMatrix[1].xyz);
          `)
        }
      }
      if (kind === 'flower' && field.landscape) {
        const material = mesh.material as THREE.MeshLambertMaterial
        // Preserve the wind transform and tint only the petals. Their upper
        // face must be visible from the elevated chase camera.
        material.side = THREE.DoubleSide
        const bend = material.onBeforeCompile
        material.onBeforeCompile = (shader, renderer) => {
          bend.call(material, shader, renderer)
          shader.vertexShader = 'attribute float petalMask;\n' + shader.vertexShader.replace('#include <color_vertex>', `
            #include <color_vertex>
            #ifdef USE_INSTANCING_COLOR
              vColor.xyz = color * mix(vec3(1.0), instanceColor, petalMask);
            #endif
          `)
        }
      }
      if (field.landscape) {
        const range = kind === 'boulder' && !geology ? ROCK_RANGE_M
          : kind === 'flower' && field.landscape.detailed ? BLOOM_RANGE_M : PLANT_RANGE_M
        fadeGroundDetail(mesh.material as THREE.Material, range)
      }
      if (geology && kind === 'boulder') grainScree(mesh.material, field.landscape!.cliff ?? field.landscape!.faceMap, !!field.landscape!.cliff)
      return mesh
    })
    if (field.landscape?.detailed) {
      const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })
      const blades = new THREE.InstancedMesh(bladeFan(!!field.landscape.region && sward(field.landscape.region).straw > .4), mat, 768)
      blades.count = 0
      blades.setColorAt(0, new THREE.Color())
      blades.receiveShadow = true
      wind?.sway(blades, 0.5, 0.11)
      fadeGroundDetail(mat, 20)
      this.blades = blades
      this.meshes.push(blades)
    }
    this.group.add(...this.meshes)
  }

  /** The summit may load with none of the plants that first appear in the valley. */
  warm(draw: () => void) {
    const empty = this.meshes.filter(mesh => mesh.count === 0)
    for (const mesh of empty) {
      mesh.count = 1
      mesh.frustumCulled = false
      const material = mesh.material as THREE.Material
      material.colorWrite = material.depthWrite = false
    }
    try { draw() } finally {
      for (const mesh of empty) {
        mesh.count = 0
        mesh.frustumCulled = true
        const material = mesh.material as THREE.Material
        material.colorWrite = material.depthWrite = true
      }
    }
  }

  /** Keeps clear of the buildings (true where one stands): placements are made again. */
  setBuildings(blocked: ((x: number, z: number, margin: number) => boolean) | null) {
    this.blocked = blocked
    this.cache.clear()
    this.lastSlot = Number.NaN
  }

  update(distanceM: number) {
    const slot = Math.floor(distanceM / SLOT_M)
    if (slot === this.lastSlot) return
    this.lastSlot = slot
    const at = sampleRoute(this.points, distanceM)
    const mapped = !!this.field.landscape
    const radius = mapped ? (this.field.landscape?.style.scatterRocks && !this.field.landscape.scenery?.features.geology ? ROCK_RANGE_M : PLANT_RANGE_M) + SLOT_MARGIN_M : RADIUS_M
    const near = slotsNear(this.centres, at.x, -at.z, radius)
    const keep = new Set(near.map((n) => n.slot))
    for (const s of this.cache.keys()) if (!keep.has(s)) this.cache.delete(s)
    const counts = this.meshes.map(() => 0)
    for (const { slot: s, dist } of near) {
      const k = mapped ? 1 : edgeScale(dist, radius, FADE_M)
      if (k <= 0) continue
      this.grow.makeScale(k, k, k)
      for (const p of this.placements(s)) {
        if (mapped && dist > PLANT_RANGE_M + SLOT_MARGIN_M && KINDS[p.kind] !== 'boulder') continue
        if (KINDS[p.kind] === 'flower' && this.field.landscape?.detailed && dist > BLOOM_RANGE_M + SLOT_MARGIN_M) continue
        const i = counts[p.kind]
        if (i >= MAX_PER_KIND) continue
        this.meshes[p.kind].setMatrixAt(i, k < 1 ? this.matrix.multiplyMatrices(p.matrix, this.grow) : p.matrix)
        this.meshes[p.kind].setColorAt(i, p.color)
        counts[p.kind]++
        const blades = this.blades
        const bladeIndex = KINDS.length
        if (blades && KINDS[p.kind] === 'tuft' && dist < 20 + SLOT_MARGIN_M &&
            counts[bladeIndex] < blades.instanceMatrix.count) {
          blades.setMatrixAt(counts[bladeIndex], p.matrix)
          blades.setColorAt(counts[bladeIndex]++, p.color)
        }
      }
    }
    this.meshes.forEach((mesh, k) => {
      mesh.count = counts[k]
      for (const attr of [mesh.instanceMatrix, mesh.instanceColor!]) {
        if (this.field.landscape && mesh.count) {
          attr.clearUpdateRanges()
          attr.addUpdateRange(0, mesh.count * attr.itemSize)
        }
        attr.needsUpdate = true
      }
      mesh.computeBoundingSphere()
    })
  }

  /** What grows here: meadow flowers low down, fewer in forest, rock and scree up high. */
  private pick(y: number, forest: number, r: number): Kind | null {
    if (this.field.landscape && !this.field.landscape.style.scatterRocks) return r < 0.1 ? null : r < 0.1 + 0.08 + 0.11 * (1 - forest) ? 'flower' : 'tuft'
    if (y > SNOWLINE_M) return r < 0.25 ? 'boulder' : null
    if (y > TREELINE_M) return r < 0.4 ? 'boulder' : r < 0.85 ? 'tuft' : 'flower'
    const flowers = this.field.landscape ? 0.08 + 0.11 * (1 - forest) : 0.3 * (1 - forest)
    return r < 0.1 ? 'boulder' : r < 0.1 + flowers ? 'flower' : 'tuft'
  }

  // The riverbank leaves a dry verge even where a coarse cover cell spans the path.
  private wet(x: number, z: number) {
    const map = this.field.landscape
    return map && map.water(x, z) > .3 && (!map.river || this.field.distanceToEdge(x, z, 16) > RIVER_VERGE_M)
  }

  private placements(s: number): Placement[] {
    const cached = this.cache.get(s)
    if (cached) return cached
    const out: Placement[] = []
    const end = this.points[this.points.length - 1].distanceFromStartM
    if (s >= 0 && s * SLOT_M <= end) {
      const region = this.field.landscape?.region
      const grass = region && sward(region)
      const minEdge = region === 'nurburgring' ? 3.6 : 1.15
      const rand = rng(s * 104729 + 3)
      for (const side of [-1, 1]) {
        for (let k = 0; k < (this.field.landscape ? 46 : CANDIDATES); k++) {
          // Draw every random number up front so placements stay stable whatever is skipped.
          const d = s * SLOT_M + rand() * SLOT_M
          // Just past the verge, which comes closer on narrow lanes.
          const near = NEAR + (this.field.landscape ? this.field.landscape.roadHalfWidth(d) - ROAD_HALF_WIDTH : 0)
          const off = near + rand() ** (this.field.landscape ? 2 : 1.6) * (FAR - NEAR) // denser close to the road
          const r = rand()
          const keep = rand()
          const scale = 0.6 + rand() * 0.9
          const spin = rand() * Math.PI * 2
          const tilt = (rand() - 0.5) * 0.5
          const shade = 0.85 + rand() * 0.3
          const hue = rand()

          const a = sampleRoute(this.points, d - 2)
          const b = sampleRoute(this.points, d + 2)
          const dx = b.x - a.x
          const dz = -(b.z - a.z)
          const len = Math.hypot(dx, dz) || 1
          const x = (a.x + b.x) / 2 + (-dz / len) * off * side
          const z = -(a.z + b.z) / 2 + (dx / len) * off * side
          const map = this.field.landscape
          const forest = map?.forest(x, z) ?? forestDensity(x, z)
          if (map && (keep < map.built(x, z) * 0.9 || this.wet(x, z))) continue
          // Crops grow in the fields; wild plants keep to the strip along the road.
          if (map && off > near + 2.5 && keep < (map.parcels?.at(x, z) ? 1 : map.cropland(x, z)) * 0.92) continue
          const features = map?.scenery?.features
          const verge = (features?.verge || grass) && off < near + 6
          const patch = verge ? valueNoise(x / 4, z / 4, 773) : 0
          if (keep > (verge ? 0.78 + patch * 0.58 : 0.75) - 0.35 * forest) continue // the forest floor is darker and barer
          if (this.field.distanceToRoad(x, z, 30) < near) continue // not on any road (hairpins)
          if (grass && this.field.distanceToEdge(x,z,16) < minEdge) continue
          if (this.blocked?.(x, z, 0.3)) continue // nor in a house
          const y = this.field.surfaceAt(x, z)
          // Thin out plants in the same limestone band as the terrain, even
          // when a coarse land-cover cell still reports meadow.
          const rubble = map?.limestone ? THREE.MathUtils.smoothstep(
            y + 50 * valueNoise(x / 14, z / 14, 319), map.style.bareStart, map.style.bareFull) : 0
          let kind = map && Math.max(rubble, map.bare(x, z)) > hue
            ? (r < 0.46 ? 'boulder' : null)
            : this.pick(y, forest, r)
          const coast = map?.karst
          if (verge && (kind === 'tuft' || kind === 'flower')) {
            // Daisies and taller meadow herbs follow the open, moist verge.
            const bloom = valueNoise(x / 6, z / 6, 472)
            if (bloom < (grass ? .04 : -.29) || (coast && y > 485)) kind = 'tuft'
            else if (forest < .55 && y < 2180 && bloom > -.1 && r < (grass ? .37 : .48)) kind = 'flower'
          }
          // Scree takes over above the style's scree line (Stelvio 2150 m).
          const screeLine = map?.style.geology.screeLine ?? TREELINE_M
          if (!kind || (map && kind === 'boulder' && (!map.style.scatterRocks || k >= (features?.geology && y > screeLine ? 28 : CANDIDATES)))) continue

          if (features?.verge && kind !== 'boulder' && (y > 2520 || map!.bare(x,z) > 0.6 ||
              this.field.distanceToEdge(x,z,12) < 1.3)) continue
          const scree = features?.geology && kind === 'boulder'
          if (scree && (off > SCREE_EDGE_M - 0.4 || screePatch(x,z) < (y > screeLine ? -0.19 : -0.02) || this.field.distanceToEdge(x,z,16) < 2.2)) continue
          let color: THREE.Color
          let size: THREE.Vector3
          if (kind === 'boulder') {
            // Occasional stones break through soil in sheltered meadows.
            // Concentrate the large ones on actual patches of bare ground.
            const meadow = map?.detailed && !scree && map.bare(x, z) < .15
            if (meadow && r > .032) continue
            const big = scree
              ? Math.min((this.field.distanceToEdge(x, z, 16) - 0.5) * 0.85,
                0.24 + scale ** 2 * (y > screeLine ? 0.8 : 0.32))
              : (0.25 + scale * scale * 0.7) * (map ? 0.68 : 1)
            size = new THREE.Vector3(big * 1.3, big * 0.75, big)
            color = new THREE.Color(shade, shade * 0.98, shade * 0.94)
            if (meadow) {
              size.multiplyScalar(.72)
              color.setRGB(.73 * shade, .94 * shade, 1.24 * shade)
            }
          } else if (kind === 'flower') {
            size = new THREE.Vector3(scale, scale, scale)
            color = new THREE.Color(FLOWER_COLOURS[Math.floor(hue * FLOWER_COLOURS.length)]).multiplyScalar(shade)
          } else {
            size = new THREE.Vector3(scale, scale * (0.8 + hue * 0.5), scale)
            // Drier, yellower grass higher up.
            const dry = Math.min(1, Math.max(0, (y - 1200) / 1200)) * 0.5 + hue * 0.2
            color = new THREE.Color(shade * (1 + dry * 0.35), shade, shade * (1 - dry * 0.4))
          }
          if (map && kind !== 'boulder') {
            size.multiplyScalar(verge ? 1.04 + 0.49 * patch : 0.65 + hue * 0.26)
            if (kind === 'flower') {
              if (verge) {
                const palette = grass?.flowers ?? (coast ? COASTAL_FLOWERS : ALPINE_FLOWERS)
                const species = valueNoise(x / 8, z / 8, 213) + .24 * (hue - .5)
                const index = Math.floor(THREE.MathUtils.clamp(.47 + species, 0, .999) * palette.length)
                color.setHex(palette[index]).multiplyScalar(shade)
                size.multiplyScalar(1.02)
              } else size.multiplyScalar(.69)
            }
            if (verge && kind === 'tuft') {
              const dry = grass ? THREE.MathUtils.clamp(grass.straw + .35 * patch - forest * .43, 0, 1)
                : coast ? .68 : map?.limestone ? THREE.MathUtils.smoothstep(y, map.style.dryStart, map.style.dryFull)
                : THREE.MathUtils.smoothstep(y, 1560, 2370)
              size.y *= (1.14 - .23 * dry) * (.93 + .23 * patch)
              if (grass) {
                size.y *= grass.height * (.52 + .48 * THREE.MathUtils.smoothstep(off - near, .1, 1.9))
                size.x = size.z = Math.min(1.19, size.x)
              }
              color.setRGB(.63 + .51 * dry, .84 - .07 * dry, .63 - .11 * dry)
                .multiplyScalar(shade * (.95 + .26 * patch))
            }
          }
          this.e.set(kind === 'boulder' ? tilt : tilt * 0.3, spin, kind === 'boulder' ? tilt * 0.6 : 0)
          this.q.setFromEuler(this.e)
          if (scree) {
            const dx = this.field.surfaceAt(x+1,z) - this.field.surfaceAt(x-1,z)
            const dz = this.field.surfaceAt(x,z+1) - this.field.surfaceAt(x,z-1)
            this.q.premultiply(new THREE.Quaternion().setFromUnitVectors(
              new THREE.Vector3(0,1,0), new THREE.Vector3(-dx,2,-dz).normalize()))
            color.setRGB(shade * 0.57, shade * 0.56, shade * 0.59).multiply(map!.stoneTint)
            // Chips trail downhill. Reject the entire chip footprint on neighboring roads and paths.
            for (let i = 1; i <= 3; i++) {
              const u = x - dx * 0.3 * i + Math.cos(spin + i) * (0.38 + size.x * 0.47)
              const v = z - dz * 0.3 * i + Math.sin(spin + i) * (0.38 + size.z * 0.47)
              if (this.field.distanceToRoad(u,v,16) > SCREE_EDGE_M || this.field.distanceToEdge(u,v,16) < 1.8 || this.blocked?.(u,v,0.65) || map!.water(u,v) > 0.2) continue
              out.push({kind: KINDS.indexOf(kind), color, matrix: new THREE.Matrix4().compose(
                new THREE.Vector3(u, this.field.surfaceAt(u,v) - size.y * 0.055, v),
                this.q, size.clone().multiplyScalar(0.58 / i))})
            }
          }
          // Fill the short sward beneath taller clumps and flowers. Keep
          // roots on the rendered triangles and inside the cleared footprint.
          if (verge && (kind === 'tuft' || kind === 'flower') && off < near + 3.8) {
            const count = kind === 'flower' ? 3 : 1
            for (let j = 0; j < count; j++) {
              const u = x + .42 * Math.cos(spin + j * 2.4), v = z + .42 * Math.sin(spin + j * 2.4)
              if (this.field.distanceToEdge(u, v, 16) < minEdge || this.blocked?.(u, v, .3) || this.wet(u, v)) continue
              const bud = kind === 'flower' && j > 0 && this.field.distanceToEdge(u, v, 12) >= 1.3
              const short = bud ? size.clone().multiplyScalar(.78) : new THREE.Vector3(.82, .64 + .32 * hue, .82)
              const tint = bud ? color : new THREE.Color(coast ? .92 : .53, .69, .43).multiplyScalar(shade)
              out.push({ kind: KINDS.indexOf(bud ? 'flower' : 'tuft'), color: tint, matrix: new THREE.Matrix4().compose(
                new THREE.Vector3(u, this.field.surfaceAt(u, v) - .02, v), this.q, short) })
            }
          }
          const sink = kind === 'boulder' ? size.y * (map ? 0.16 : 0.25) : 0.03
          out.push({
            kind: KINDS.indexOf(kind),
            matrix: new THREE.Matrix4().compose(new THREE.Vector3(x, y - sink, z), this.q, size),
            color,
          })
        }
      }
    }
    this.cache.set(s, out)
    return out
  }

  dispose() {
    for (const mesh of this.meshes) {
      mesh.geometry.dispose()
      const mat = mesh.material as THREE.MeshStandardMaterial
      mat.map?.dispose()
      mat.normalMap?.dispose()
      mat.dispose()
      mesh.customDepthMaterial?.dispose()
      mesh.dispose()
    }
  }
}
