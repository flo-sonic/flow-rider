import { fieldBorders, type BorderPlant } from './regional'
import { branchRange, branchTree, scrubGeometry } from './branchTrees'
import { fadeGroundDetail, ROCK_RANGE_M } from './alpineMaterials'
import { fracturedShelf, grainScree, SCREE_EDGE_M, screePatch } from './geology'
import { FOREST_CASTERS_M, RIDE_CASTERS_M } from './forestLighting'
import { canopyVolume } from './canopyVolume'
import firDimensions from './assets/fir-views.json'
import broadleafDimensions from './assets/broadleaf-views.json'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { sampleRoute, type RoutePoint } from '../route/RouteBuilder'
import type { Landscape } from './Landscape'
import { hash2, rng, valueNoise } from './noise'
import { crownCards, fallenLog, schist, treeFrame } from './alpineGeometry'
import { crown, nearAtlas, strata, underbrush } from './surfaceTextures'
import { edgeScale } from './slotWindow'
import { SUN_DIRECTION } from './SkyDome'
import type { Wind } from './sway'
import type { TerrainField } from './TerrainMesh'

// Stable world cells prevent overlapping roads on hairpins from multiplying density.
const CELL = 60
const GRID = 7
// Trees reach across the valley. Each has its own horizon in the last FADE
// metres, so the forest thins with distance rather than growing in as a band.
const RADIUS = 1000
const BRANCH_RADIUS = 652
const PRELOAD_RADIUS = 1200
const STEP = 5
const FADE = 300
// Cells nearer than this are generated at once; farther ones (and those behind
// the rider, ready for the next hairpin) in slices of SLICE_MS per frame.
const SYNC = 240
const SLICE_MS = 2
const HALF_DIAGONAL = CELL / Math.SQRT2
const kinds = ['spruce', 'larch', 'broadleaf', 'scrub', 'stone', 'outcrop', 'log'] as const
type Kind = typeof kinds[number]
type Entry = { x: number; z: number; kind: Kind; matrix: THREE.Matrix4; tint: THREE.Color; shade?: THREE.Matrix4; reach?: number }
/** A tree or shrub put there by people: fruit trees and hedges in the village gardens. */
export type Planted = { x: number; z: number; kind: 'broadleaf' | 'scrub'; size: number }
// Share of the near wood and foliage, by distance from the rider.
// Keep the full crown underneath at every distance.
const NEAR_ALBEDO = { spruce: 1.75, larch: 1.4, broadleaf: 1.6 }
const NEAR_SHARE = `
  float nearM = length(instanceMatrix[3].xz + modelMatrix[3].xz);
  vNear = 1.0 - smoothstep(uNearRange - uNearFade, uNearRange, nearM);
  `
// Soft occlusion where trunks, rocks and shrubs meet the ground. Fades out
// before the edge of the range so the cut-off never shows.
const CONTACT_RANGE = 130

function contactMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true,
    polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    vertexShader: `
      varying vec2 vSpot;
      varying float vShade;
      void main() {
        vSpot = uv * 2.0 - 1.0;
        vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
        float range = length(modelMatrix[3].xz + instanceMatrix[3].xz);
        vShade = instanceColor.r * (1.0 - smoothstep(${CONTACT_RANGE - 75}.0, ${CONTACT_RANGE}.0, range));
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `
      varying vec2 vSpot;
      varying float vShade;
      void main() {
        // Irregular rim so neighbouring patches merge rather than stamp circles.
        float angle = atan(vSpot.y, vSpot.x);
        float r = length(vSpot) * (1.0 + 0.09 * sin(angle * 3.0 + vShade * 40.0) + 0.05 * sin(angle * 7.0));
        float a = vShade * pow(1.0 - smoothstep(0.0, 1.0, r), 1.35);
        if (a < 0.004) discard;
        gl_FragColor = vec4(0.035, 0.04, 0.02, a);
      }`,
  })
}

// Keep the same crossed branch planes all the way to the forest boundary.
// Two tapered planes reduce empty fragments above the crown.
function shape(kind: Kind) {
  if (kind === 'stone') return schist().scale(2, 2, 2)
  if (kind === 'outcrop') return schist(true)
  if (kind === 'log') return fallenLog()
  if (kind === 'scrub') {
    const spray = new THREE.PlaneGeometry(3.2, 1.6).translate(0, 0.68, 0)
    return mergeGeometries([spray, spray.clone().rotateY(1.03), spray.clone().rotateY(2.1)])!
  }
  const panels = []
  for (let k = 0; k < 2; k++) {
    const panel = new THREE.PlaneGeometry(1, 1, 1, 2)
    const { position, uv } = panel.attributes
    for (let i = 0; i < position.count; i++) {
      const v = uv.getY(i)
      const width = kind === 'broadleaf' ? 1 : v === 1 ? 0.19 : v === 0.5 ? 0.75 : 1
      const x = position.getX(i) * width
      position.setXYZ(i, x * (kind === 'broadleaf' ? 8 : 5.7), v * 11, 0)
      uv.setX(i, 0.5 + x)
    }
    panels.push(panel.rotateY(k * Math.PI / 2))
  }
  return mergeGeometries(panels)!
}

export class Forest {
  readonly group = new THREE.Group()
  private branches = new Map<Kind, ReturnType<typeof branchTree>>()
  private crowns: THREE.MeshBasicMaterial[] = []
  private canopySun = { value: SUN_DIRECTION.clone() }
  private cells = new Map<number, Entry[]>()
  private blocked: ((x: number, z: number, margin: number) => boolean) | null = null
  private readonly borders: BorderPlant[]
  private planted = new Map<number, (Planted | BorderPlant)[]>()
  private last = NaN
  private meshes = new Map<Kind, THREE.InstancedMesh>()
  private distant = new Map<Kind, THREE.InstancedMesh>()
  private readonly streaming: boolean
  private readonly radius: number
  private readonly casterRange: number
  private frames = new Map<Kind, THREE.InstancedMesh>()
  private near = new Map<Kind, THREE.InstancedMesh>()
  /** Outer distance (m) of the legacy near-tree transition. */
  readonly nearRange: { value: number }
  private nearRanges = new Map<Kind, { value: number }>()
  private shadowCounts = new Map<Kind, number>()
  private contact = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), contactMaterial(), 3000)
  private strength = new THREE.Color()

  constructor(private points: RoutePoint[], private field: TerrainField, private map: Landscape, wind: Wind, private frameRange = 72) {
    this.radius = map.detailed ? BRANCH_RADIUS : RADIUS
    this.streaming = !!map.scenery?.features.streaming
    this.casterRange = this.streaming ? RIDE_CASTERS_M : FOREST_CASTERS_M
    this.nearRange = { value: frameRange }
    this.borders = fieldBorders(points, map)
    if (this.borders.length) this.setBuildings(null)
    for (const kind of kinds) {
      if (map.detailed && (kind === 'spruce' || kind === 'larch' || kind === 'broadleaf')) {
        // Reuse dormant conifer batches below the Mediterranean treeline.
        const form = map.region === 'chianti' ? (kind === 'spruce' ? 'cypress' : kind === 'larch' ? 'olive' : undefined)
          : map.scenery?.features.parkland && kind === 'broadleaf' ? 'oak' : undefined
        const bundle = branchTree(kind, map.karst, wind, this.canopySun, this.radius, form)
        const { whole, wood, leaves } = bundle
        this.branches.set(kind, bundle)
        this.crowns.push(whole.material, wood.material, leaves.material)
        this.nearRanges.set(kind, { value: branchRange })
        this.meshes.set(kind, whole)
        this.frames.set(kind, wood)
        this.near.set(kind, leaves)
        this.group.add(whole)
        const distant = new THREE.InstancedMesh(bundle.distant, whole.material, 24000)
        distant.name = kind + '-distant'
        distant.count = 0
        distant.setColorAt(0, new THREE.Color())
        distant.renderOrder = 4
        this.distant.set(kind, distant)
        this.limitShadows(whole, kind)
        continue
      }
      const natural = !!this.canopy(kind)
      const model = kind === 'spruce' && map.firViews ? map.firModel : undefined
      this.nearRanges.set(kind, model ? { value: map.assets.closeConiferM } : this.nearRange)
      const rock = kind === 'stone' ? map.rock : undefined
      const bush = kind === 'scrub' && map.detailed
      const geo = bush ? scrubGeometry() : kind === 'outcrop' && map.scenery?.features.geology ? fracturedShelf()
        : rock ? rock.geometry.clone().scale(2, 2, 2) : natural ? canopyVolume(kind === 'spruce' ? firDimensions : broadleafDimensions) : shape(kind)
      const tree = kind === 'broadleaf' || kind === 'spruce' || kind === 'larch'
      const mat = rock ? rock.createMaterial() : tree || kind === 'scrub'
        ? new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, alphaTest: bush ? .22 : .32, vertexColors: bush })
        : new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: kind === 'stone' })
      if (natural) {
        mat.alphaTest = 0.2
        // The views already include canopy shade. Compensate for the legacy
        // per-instance canopy darkening when matching these baked images.
        const exposure = kind === 'spruce' ? 3.5 : 2
        mat.color.setScalar(exposure)
        mat.userData.canopyExposure = exposure
      }
      if (mat instanceof THREE.MeshBasicMaterial) this.crowns.push(mat)
      const mesh = new THREE.InstancedMesh(geo, mat, tree ? 24000 : 2500)
      mesh.name = kind
      mesh.renderOrder = tree ? 3 : 1
      mesh.count = 0
      mesh.setColorAt(0, new THREE.Color())
      mesh.castShadow = kind !== 'outcrop' && kind !== 'scrub' && kind !== 'log'
      this.limitShadows(mesh, kind)
      mesh.receiveShadow = !tree && kind !== 'scrub'
      // Submit even empty batches once so their wind and shadow shaders are
      // ready before this species first enters the rider's view.
      mesh.frustumCulled = false
      mesh.onAfterRender = () => { mesh.frustumCulled = true }
      if (tree || kind === 'scrub') wind.sway(mesh, kind === 'scrub' ? 1.7 : 10, kind === 'scrub' ? 0.09 : 0.32)
      if (tree) {
        if (this.streaming && natural) {
          const distant = new THREE.InstancedMesh(canopyVolume(kind === 'spruce' ? firDimensions : broadleafDimensions, true), mat, 24000)
          distant.name = kind + '-distant'
          distant.count = 0
          distant.setColorAt(0, new THREE.Color())
          distant.renderOrder = 4
          this.distant.set(kind, distant)
        }
        const nearRange = this.nearRanges.get(kind)!
        const nearFade = { value: model ? map.assets.closeConiferFadeM : 20 }
        // Blend only the added bark and branches over the opaque tree.
        const wood = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true })
        wood.forceSinglePass = true
        if (model) { wood.map = model.bark.clone(); wood.color.setScalar(3.5) }
        const detail = new THREE.InstancedMesh(model?.wood.clone() ?? treeFrame(kind, undefined, natural), wood, 512)
        detail.name = kind + '-frame'
        detail.receiveShadow = true
        // Lit sprays: brighter albedo to match the painted crowns' baked light.
        const foliage = new THREE.MeshLambertMaterial({
          vertexColors: true, side: THREE.DoubleSide, alphaTest: natural && kind === 'spruce' ? 0.28 : 0.42,
          color: new THREE.Color().setScalar(NEAR_ALBEDO[kind]),
        })
        const sprays = crownCards(kind, natural, false)
        if (model) {
          // The authored fir has a higher, narrower live crown than treeFrame.
          // Keep the extra needles inside it, away from the dead lower limbs.
          const fit = new THREE.Matrix4().makeScale(0.62, 0.72, 0.62).setPosition(0, 2.45, 0)
          sprays.applyMatrix4(fit)
          sprays.attributes.sprayCentre.applyMatrix4(fit)
        }
        const near = new THREE.InstancedMesh(sprays, foliage, 512)
        near.name = kind + '-near'
        for (const [part, material] of [[detail, wood], [near, foliage]] as const) {
          part.setColorAt(0, new THREE.Color())
          part.count = 0
          // The original wind-animated canopy remains the only shadow caster.
          wind.sway(part, 10, 0.32)
          const bend = material.onBeforeCompile
          material.customProgramCacheKey = () => 'alpine-near-' + part.name + (model ? '-model' : '-cards')
          material.onBeforeCompile = function (shader, renderer) {
            bend.call(this, shader, renderer)
            shader.uniforms.uNearRange = nearRange
            shader.uniforms.uNearFade = nearFade
            shader.vertexShader = (part === near ? 'attribute vec3 sprayCentre;\n' : '') + 'uniform float uNearRange; uniform float uNearFade;\nvarying float vNear;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
              #include <begin_vertex>
              ${NEAR_SHARE}
              ${part === near ? 'transformed = mix(sprayCentre, transformed, vNear);' : ''}
              if (vNear < 0.001) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
            `)
            if (part === detail) {
              shader.fragmentShader = 'varying float vNear;\n' + shader.fragmentShader.replace(
                '#include <opaque_fragment>', 'diffuseColor.a *= vNear;\n#include <opaque_fragment>')
              return
            }
            // Bring in each spray around its own branch without punching
            // screen-space holes through the underlying foliage.
            shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
              THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', '') + `
                // Cull a grazing spray coherently. A random per-pixel threshold
                // perforates whole leaves even outside the LOD transition.
                float facing = abs(dot(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), normalize(vViewPosition)));
                if (facing < 0.12) discard;
              `)
          }
          part.frustumCulled = false
          part.onAfterRender = () => { part.frustumCulled = true }
        }
        this.frames.set(kind, detail)
        this.near.set(kind, near)
        // The entire world is translated by -riderPos. Evaluate the distant
        // fade in that frame on every draw instead of jumping every 5 m.
        const sway = mat.onBeforeCompile
        const horizon = this.radius
        mat.customProgramCacheKey = () => 'alpine-crown'
        mat.onBeforeCompile = function (shader, renderer) {
          sway.call(this, shader, renderer)
          shader.vertexShader = 'varying float vWorldShare;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
            #include <begin_vertex>
            vec2 relative = instanceMatrix[3].xz + modelMatrix[3].xz;
            vec2 seed = mod(floor(instanceMatrix[3].xz), 997.0);
            float horizon = ${horizon - FADE}.0 + ${FADE}.0 * fract(sin(dot(seed, vec2(12.9898, 78.233))) * 43758.5453);
            float worldShare = 1.0 - smoothstep(horizon - 140.0, horizon, length(relative));
            vWorldShare = worldShare;
            if (worldShare < 0.001) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          `)
          // Match the distant terrain coverage instead of shrinking entire trees.
          shader.fragmentShader = 'varying float vWorldShare;\n' + shader.fragmentShader.replace('#include <alphatest_fragment>', `
            #include <alphatest_fragment>
            if (vWorldShare < 1.0 && vWorldShare <= fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;
          `)
        }
      } else fadeGroundDetail(mat, kind === 'stone' && map.scenery?.features.geology ? 115 : ROCK_RANGE_M)
      if (kind === 'stone' && map.scenery?.features.geology) grainScree(mat, map.faceMap)
      this.meshes.set(kind, mesh)
      this.group.add(mesh)
    }
    this.group.add(...this.frames.values(), ...this.near.values(), ...this.distant.values())
    this.contact.name = 'contact'
    this.contact.count = 0
    this.contact.setColorAt(0, new THREE.Color())
    this.contact.renderOrder = 2
    this.contact.frustumCulled = false
    this.contact.onAfterRender = () => { this.contact.frustumCulled = true }
    this.group.add(this.contact)
  }

  // The shadow pass needs just the prefix of batches in nearby cells.
  private limitShadows(mesh: THREE.InstancedMesh, kind: Kind) {
    let visible = 0
    mesh.onBeforeShadow = () => {
      visible = mesh.count
      mesh.count = this.shadowCounts.get(kind) ?? 0
    }
    mesh.onAfterShadow = () => { mesh.count = visible }
  }

  /** Ground-aligned occlusion patch, `radius` across and darkening by `strength`. */
  private shade(x: number, z: number, radius: number, strength: number, yaw: number) {
    const dx = this.field.surfaceAt(x + 1.5, z) - this.field.surfaceAt(x - 1.5, z)
    const dz = this.field.surfaceAt(x, z + 1.5) - this.field.surfaceAt(x, z - 1.5)
    const normal = new THREE.Vector3(-dx / 3, 1, -dz / 3).normalize()
    const tilt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw))
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, this.field.surfaceAt(x, z) + 0.04, z),
      tilt, new THREE.Vector3(radius, 1, radius * 0.86))
    m.elements[3] = strength // free slot; read back in update()
    return m
  }

  applyTextures() {
    for (const [kind, mesh] of this.meshes) {
      if (kind === 'outcrop' || kind === 'scrub') {
        const mat = mesh.material as THREE.MeshLambertMaterial | THREE.MeshBasicMaterial
        const scrub = kind === 'scrub' && this.branches.get('broadleaf')
        if (scrub) {
          scrub.applyTextures()
          mat.map ??= scrub.leaves.material.map!.clone()
          mat.userData.canopyExposure = 1.18
          mat.color.setScalar(1.18)
        } else if (kind === 'outcrop' && this.map.cliff) {
          mat.map ??= this.map.cliff.clone()
          mat.color.setRGB(1.75, 2.26, 3.04)
        } else mat.map ??= kind === 'outcrop' ? strata() : underbrush()
        continue
      }
      if (kind === 'stone' || kind === 'log') continue
      const bundle = this.branches.get(kind)
      if (bundle) {
        bundle.applyTextures()
        continue
      }
      const mat = mesh.material as THREE.MeshBasicMaterial
      const canopy = this.canopy(kind)
      if (canopy) {
        mat.map ??= new THREE.Texture(canopy)
        mat.map.colorSpace = THREE.SRGBColorSpace
        mat.map.needsUpdate = true
      } else mat.map ??= crown(kind)
      const near = this.near.get(kind)!.material as THREE.MeshLambertMaterial
      near.map ??= nearAtlas(kind, canopy, kind === 'spruce' ? this.map.firTwig : undefined)
    }
  }

  private canopy(kind: Kind) {
    return kind === 'spruce' ? this.map.firViews : kind === 'broadleaf' ? this.map.broadleafViews : undefined
  }

  /** The painted crowns are unlit: scale them with the scene light, tinted by moonlight at night. */
  setLight(intensity: number, tint?: THREE.Color, direction = SUN_DIRECTION) {
    this.canopySun.value.copy(direction)
    for (const mat of this.crowns) {
      const level = intensity * (mat.userData.canopyExposure ?? 1)
      if (tint) mat.color.copy(tint).multiplyScalar(level)
      else mat.color.setScalar(level)
    }
  }

  setBuildings(blocked: typeof this.blocked, planted: Planted[] = []) {
    this.blocked = blocked
    this.planted.clear()
    for (const p of [...planted, ...this.borders]) {
      const key = Math.floor(p.x / CELL) * 65536 + Math.floor(p.z / CELL)
      const list = this.planted.get(key)
      if (list) list.push(p)
      else this.planted.set(key, [p])
    }
    this.cells.clear()
    this.last = NaN
  }

  private cell(i: number, j: number) {
    const entries: Entry[] = []
    const geology = this.map.scenery?.features.geology
    const stoneTint = this.map.stoneTint
    // Loose limestone has fewer intact shelves protruding from the rubble.
    const shelves = this.map.limestone ? .02 : geology ? -.3 : -.06
    // Close in around single-lane roads and the sheltered limestone forest.
    const eifel = this.map.region === 'nurburgring'
    const enclosed = eifel || this.map.mountainPass && ((this.map.environment.roadWidthM ?? 7) < 5 || this.map.limestone)
    const up = new THREE.Vector3(0, 1, 0)
    for (let a = 0; a < GRID; a++) for (let b = 0; b < GRID; b++) {
      const random = rng(Math.floor(hash2(i * GRID + a, j * GRID + b, 41) * 4294967296))
      const x = (i + (a + random()) / GRID) * CELL
      const z = (j + (b + random()) / GRID) * CELL
      if (this.map.water(x, z) > 0.3) continue
      // Staged parcels are cultivated: their own crowns and rows replace the mapped tree cover.
      if ((this.map.parcels?.at(x, z)?.edge ?? 0) > 1) continue
      const h = this.map.elevation(x, z)
      const forest = this.map.forest(x, z) * edgeScale(h, this.map.style.treeline, this.map.style.treelineFade)
      const bare = this.map.bare(x, z)
      const patch = valueNoise(x / 33, z / 33, 54)
      // Exposed cuts and scree, aligned to the actual gradient. Keep the
      // complete footprint outside every switchback, including the return leg.
      if (h > this.map.style.outcropStart && forest < 0.42 && patch > shelves && this.map.built(x, z) < 0.1) {
        const gap = this.field.distanceToRoad(x, z, 45)
        if (gap > (geology ? SCREE_EDGE_M + 3 : 13) && gap < 42 && !this.blocked?.(x, z, 8)) {
          const dx = this.field.heightAt(x + 3, z) - this.field.heightAt(x - 3, z)
          const dz = this.field.heightAt(x, z + 3) - this.field.heightAt(x, z - 3)
          const slope = Math.hypot(dx, dz) / 6
          if (slope > (geology ? 0.42 : 0.64) - 0.26 * bare - 0.15 * patch) {
            const width = !geology ? 2.1 + 4.1 * random() : this.map.limestone ? 1.6 + random() * 3.2 : 2.8 + random() * 4.3
            const span = geology ? Math.min((gap - SCREE_EDGE_M) * .67, width) : width
            const yaw = Math.atan2(-dx, -dz) + (random() - 0.5) * 0.42
            const rise = geology ? Math.min(5.2, span * (0.32 + Math.min(1, slope) * random() * 0.52))
              : span * (0.19 + Math.min(1, slope) * random() * 0.42)
            const matrix = new THREE.Matrix4().compose(
              new THREE.Vector3(x, this.field.surfaceAt(x, z) - (geology ? 0.15 * span : 0.32), z),
              new THREE.Quaternion().setFromAxisAngle(up, yaw),
              new THREE.Vector3(span, rise, span * (0.29 + random() * 0.32)),
            )
            entries.push({ x, z, kind: 'outcrop', matrix, tint: (geology ? new THREE.Color(0xc3c2bf).multiply(stoneTint) : new THREE.Color(0xe4e1df)).multiplyScalar(0.9 + random() * 0.38),
              shade: this.shade(x, z, span * 0.95, 0.62, x * 0.7 + z * 1.3) })
            if (geology) {
              // Scatter some of the eroded rock down the fall line, leaving
              // the inner 12 m to the fine scree slots. Use the existing scan.
              const roll = rng(Math.floor(hash2(x, z, 848) * 4294967296))
              for (let k = 0; k < 6; k++) {
                const across = (roll() - 0.5) * 2.1, fall = 0.4 + roll() * 0.83
                const u = x + span * (Math.cos(yaw) * across + Math.sin(yaw) * fall)
                const w = z + span * (-Math.sin(yaw) * across + Math.cos(yaw) * fall)
                const size = 0.22 + (1.3 - fall) * roll() * 0.89
                if (this.field.distanceToRoad(u, w, 16) < SCREE_EDGE_M + 2 || this.map.water(u, w) > 0.15 ||
                  this.map.built(u, w) > 0.2 || this.blocked?.(u, w, size * 1.4)) continue
                const east = this.field.surfaceAt(u + 1, w) - this.field.surfaceAt(u - 1, w)
                const south = this.field.surfaceAt(u, w + 1) - this.field.surfaceAt(u, w - 1)
                if (Math.hypot(east, south) > 1.55) continue
                const slopeNormal = new THREE.Vector3(-east, 2, -south).normalize()
                const rubble = new THREE.Matrix4().compose(
                  new THREE.Vector3(u, this.field.surfaceAt(u, w) - size * 0.32, w),
                  new THREE.Quaternion().setFromUnitVectors(up, slopeNormal)
                    .multiply(new THREE.Quaternion().setFromAxisAngle(up, yaw + roll() - 0.5)),
                  new THREE.Vector3(size * 1.25, size * 0.78, size))
                entries.push({ x: u, z: w, kind: 'stone', matrix: rubble, tint: new THREE.Color(1.05, 1.32, 1.61).multiply(stoneTint),
                  shade: this.shade(u, w, size * 1.3, 0.61, yaw) })
              }
            }
            continue
          }
        }
      }
      // Stands of one age and occasional glades, a few hundred metres across.
      const stand = valueNoise(x / 74, z / 74, 77)
      const young = Math.min(1, Math.max(0, (-0.12 - stand) / 0.4))
      const mature = Math.min(1, Math.max(0, (stand - 0.12) / 0.4))
      const glade = Math.min(1, Math.max(0, (valueNoise(x / 43 + 17, z / 43, 93) - 0.24) / 0.2))
      let kind: Kind
      if (random() < forest * (0.95 + patch * 0.2) * (1 - glade * (eifel ? .45 : 1))) {
        if (h < this.map.style.broadleafBelow + (eifel ? 120 + 220 * stand + 90 * (random() - .5) : random() * 240)) kind = 'broadleaf'
        else kind = random() + patch * 0.3 > this.map.style.larchThreshold - (h - this.map.style.larchStart) / this.map.style.larchSpan ? 'larch' : 'spruce'
      } else if (this.map.style.scatterRocks && bare > 0.1 && random() < bare * (0.10 + patch * 0.36)) kind = 'stone'
      else if (random() < (1 - bare) * (0.02 + 0.2 * forest + 0.22 * glade * forest) && h < this.map.style.scrubLimit) kind = 'scrub'
      else continue
      // Leave irregular sunlit gaps along the road, retain closed forest behind.
      const clearance = this.field.distanceToRoad(x, z, 34)
      const edge = clearance < (enclosed ? 12 + patch * 7 : 19 + patch * 14) && random() < 0.94
      if (geology && kind === 'stone' && (clearance < SCREE_EDGE_M + 3 || screePatch(x, z) < -0.07)) continue
      if (edge && !(geology && kind === 'stone')) {
        if (forest < 0.24 || patch < -0.08 || random() > 0.62) continue
        if (random() < 0.68) kind = 'scrub'
      }
      if (this.map.built(x, z) > 0.35 || clearance < 7 || this.blocked?.(x, z, 2)) continue
      const stone = kind === 'stone'
      const tree = !stone && kind !== 'scrub'
      // Parkland: open wood pasture between clumps instead of continuous walls of crowns.
      const park = tree && this.map.scenery?.features.parkland
      if (park && forest < 0.85 && valueNoise(x / 57, z / 57, 131) < 0.4 * forest - 0.4) continue
      const y = this.field.surfaceAt(x, z)
      const size = stone ? 0.5 + 1.9 * random() ** 2
        : (0.55 + 0.88 * random()) * (edge ? 0.61 : 1) * (tree ? 1 - 0.38 * young + 0.24 * mature : 1)
      // Smaller wind-exposed crowns through the last stands below the pass.
      const shelter = tree && this.map.scenery?.features.verge
        ? 1 - 0.32 * THREE.MathUtils.smoothstep(y + patch * 100, 1770, 2260) : 1
      let aspect = (0.77 + random() * 0.48) * shelter
      // Broadleaf crowns spread unevenly; a hash keeps the random sequence unchanged.
      let spread = kind === 'broadleaf' ? 0.24 * hash2(x * 10, z * 10, 11) - 0.12 : 0
      let scale = 1
      const species = hash2(x * 3, z * 3, 21)
      if (tree && this.map.karst) {
        // Wind-shaped crowns and short trunks on the exposed upper bends.
        const exposed = THREE.MathUtils.smoothstep(y + 115 * patch, 90, 635)
        aspect *= .72 - .24 * exposed + .16 * species
        scale = .96 - .24 * exposed
        spread *= 1.85
      }
      if (tree && this.map.limestone) {
        // Short, wind-pruned last stands above the sheltered lower forest.
        const exposed = THREE.MathUtils.smoothstep(y + 95 * patch, 1160, this.map.style.treeline)
        scale *= 1 - .45 * exposed
        aspect *= 1 - .26 * exposed
      }
      if (tree && this.map.region === 'oosterschelde') aspect *= .72
      if (tree && eifel) aspect *= 1.17
      if (park) {
        // Broad veteran oaks out in the grass; mixed ages inside the woods.
        const veteran = forest < 0.45 && species > 0.35
        scale = veteran ? 1.2 + 0.4 * hash2(x, z, 22) : 0.7 + 0.6 * hash2(x, z, 23)
        aspect *= veteran ? 0.78 : 1
        spread *= veteran ? 1.8 : 1.3
      }
      const yaw = random() * 6.28
      const slopeYaw = geology && stone ? Math.atan2(this.map.elevation(x+6,z) - this.map.elevation(x-6,z),
        this.map.elevation(x,z+6) - this.map.elevation(x,z-6)) + yaw * 0.09 : yaw
      const matrix = new THREE.Matrix4().compose(
        new THREE.Vector3(x, y - (stone ? (geology ? size * 0.24 : 0.12) : 0.06), z),
        new THREE.Quaternion().setFromAxisAngle(up, slopeYaw),
        new THREE.Vector3(size * scale * (1 + spread), size * scale * (stone ? 0.63 : aspect), size * scale * (1 - spread)),
      )
      const tint = new THREE.Color(1 + patch * 0.14, 1, 1 - patch * 0.12).multiplyScalar(0.55 + random() * 0.53)
      if (this.map.detailed && !stone) {
        if (kind === 'scrub') tint.multiply(new THREE.Color(.57, .56, .57))
        else if (kind === 'broadleaf' || kind === 'larch') tint.multiplyScalar(.68 + .18 * species)
      }
      // Oak, sweet chestnut and lighter birch and lime crowns.
      if (park) tint.multiply(species < 0.55 ? new THREE.Color(0.9, 0.95, 0.82) : species < 0.8 ? new THREE.Color(1.02, 1, 0.78) : new THREE.Color(1.1, 1.12, 0.84))
      if (stone && geology) tint.setRGB(1.05, 1.26, 1.48).multiply(stoneTint).multiplyScalar(0.82 + patch * 0.2)
      if (tree) {
        // Darker interiors and warmer, brighter trees at meadow boundaries.
        // Young stands are a lighter green, old ones darker.
        tint.multiplyScalar((0.36 + (1 - forest) * 0.33 + patch * 0.17 + (clearance < 24 ? 0.13 : 0)) * (1 + 0.14 * young - 0.1 * mature))
      }
      const half = stone ? 1.25 : kind === 'scrub' ? 1.45 : kind === 'broadleaf' ? 3.4 : 2.5
      entries.push({ x, z, kind, matrix, tint,
        shade: this.shade(x, z, half * size, stone ? 0.62 : kind === 'scrub' ? 0.42 : 0.72, x * 0.7 + z * 1.3) })
      if (tree && (young > 0.4 || (this.map.detailed && clearance > 14 && clearance < 135 &&
        forest > .45 && patch > -.25 && species < .39))) {
        // Thicket: a sapling between the young trees.
        const u = x + random() * 6 - 3, v = z + random() * 6 - 3, sapling = 0.32 + random() * 0.24
        if (this.field.distanceToRoad(u, v, 12) > 10 && !this.blocked?.(u, v, 2) && this.map.built(u, v) < 0.3) {
          entries.push({ x: u, z: v, kind, tint: tint.clone().multiplyScalar(1.12),
            matrix: new THREE.Matrix4().compose(new THREE.Vector3(u, this.field.surfaceAt(u, v) - 0.06, v),
              new THREE.Quaternion().setFromAxisAngle(up, random() * 6.28), new THREE.Vector3(sapling, sapling * aspect, sapling)),
            shade: this.shade(u, v, 2.5 * sapling, 0.6, u * 0.7 + v * 1.3) })
        }
      }
      if (tree && forest > 0.5 && clearance > 12 && clearance < 110) {
        // Under the canopy near the road: ferns at the foot of trees, now and then a fallen trunk.
        const pick = random()
        const u = x + (random() - 0.5) * 5, v = z + (random() - 0.5) * 5
        if (pick < 0.3 && this.field.distanceToRoad(u, v, 10) > 9 && !this.blocked?.(u, v, 2)) {
          const width = 0.45 + random() * 0.4
          entries.push({ x: u, z: v, kind: 'scrub', tint: new THREE.Color(0.62, 0.7, 0.5),
            matrix: new THREE.Matrix4().compose(new THREE.Vector3(u, this.field.surfaceAt(u, v) - 0.05, v),
              new THREE.Quaternion().setFromAxisAngle(up, random() * 6.28), new THREE.Vector3(width, width * 0.7, width)),
            shade: this.shade(u, v, 1.45 * width, 0.38, u * 0.7 + v * 1.3) })
        } else if (pick > 0.955) {
          const yaw = random() * 6.28, length = 2.6 + random() * 2.6
          const ax = Math.cos(yaw) * length / 2, az = -Math.sin(yaw) * length / 2
          // A straight trunk only lies flush on gentle ground.
          const across = Math.abs(this.field.surfaceAt(u - az * 0.4, v + ax * 0.4) - this.field.surfaceAt(u + az * 0.4, v - ax * 0.4)) / (length * 0.4)
          if (across < 0.22 && this.field.distanceToRoad(u, v, 14) > 10 && !this.blocked?.(u, v, length / 2 + 1)) {
            const rise = this.field.surfaceAt(u + ax, v + az) - this.field.surfaceAt(u - ax, v - az)
            const lie = new THREE.Quaternion().setFromAxisAngle(up, yaw)
              .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.atan2(rise, length)))
            const girth = 1.1 + random() * 0.5
            entries.push({ x: u, z: v, kind: 'log', tint: new THREE.Color().setScalar(0.85 + random() * 0.3),
              matrix: new THREE.Matrix4().compose(new THREE.Vector3(u, this.field.surfaceAt(u, v) - 0.02, v), lie,
                new THREE.Vector3(length, girth, girth)),
              shade: this.shade(u, v, length * 0.55, 0.55, yaw) })
          }
        }
      }
      // Shelter small shrubs around parent trees on the woodland margin.
      if (stone || kind === 'scrub' || clearance > 44 || random() > 0.58 + patch * 0.4) continue
      for (let k = 0; k < 2; k++) {
        const u = x + random() * 7 - 3.5, v = z + random() * 7 - 3.5
        if (this.field.distanceToRoad(u, v, 8) < 7 || this.blocked?.(u, v, 2) || this.map.built(u, v) > 0.3) continue
        const width = 0.42 + random() * 0.85
        const bush = new THREE.Matrix4().compose(
          new THREE.Vector3(u, this.field.surfaceAt(u, v) - 0.06, v),
          new THREE.Quaternion().setFromAxisAngle(up, random() * 6.28),
          new THREE.Vector3(width, width * (0.6 + random() * 0.45), width),
        )
        entries.push({ x: u, z: v, kind: 'scrub', matrix: bush, tint: tint.clone().multiplyScalar(this.map.detailed ? 1.55 : 2.15),
          shade: this.shade(u, v, 1.45 * width, 0.4, u * 0.7 + v * 1.3) })
      }
    }
    if (this.map.scenery?.features.verge || eifel) this.woodlandEdge(entries, i, j, up)
    if (this.map.parcels) this.groves(entries, i, j, up)
    for (const p of this.planted.get(i * 65536 + j) ?? []) {
      // Kept trees: brighter than the forest, pruned round; hedges a dense dark green.
      const border = 'margin' in p
      if (border && (this.map.water(p.x,p.z) > .12 || this.map.built(p.x,p.z) > .21 ||
        this.map.forest(p.x,p.z) > .56 || (this.map.parcels?.at(p.x,p.z)?.edge ?? 0) > 1 ||
        this.field.distanceToEdge(p.x,p.z,16) < p.margin + .48 || this.blocked?.(p.x,p.z,p.margin))) continue
      const cypress = p.kind === 'spruce'
      const tree = p.kind === 'broadleaf'
      const n = hash2(p.x, p.z, 5)
      const matrix = new THREE.Matrix4().compose(
        new THREE.Vector3(p.x, this.field.surfaceAt(p.x, p.z) - 0.06, p.z),
        new THREE.Quaternion().setFromAxisAngle(up, n * 6.28),
        new THREE.Vector3(p.size * (tree ? 0.88 + 0.24 * hash2(p.x * 10, p.z * 10, 11) : 1), p.size * (cypress ? 1.03 : tree ? 0.69 + 0.27 * n : 0.76 + 0.08 * n), p.size),
      )
      const tint = tree ? new THREE.Color(0.86 + n * 0.15, 0.96, 0.79 + 0.21 * n).multiplyScalar(0.43 + 0.18 * n) : new THREE.Color(0.8, 0.95, 0.75).multiplyScalar(0.62 + 0.1 * n)
      if (border) tint.multiplyScalar(cypress ? .61 : tree ? .83 : .68)
      entries.push({ x: p.x, z: p.z, kind: p.kind, matrix, tint,
        shade: this.shade(p.x, p.z, (tree ? 3.4 : 1.45) * p.size, tree ? 0.6 : 0.42, p.x * 0.7 + p.z * 1.3) })
    }
    return entries
  }

  // Olive and fruit trees on the parcel's own row lattice. Each has a horizon between 450 and
  // 650 m, beyond which the relief carries the grove's averaged colour.
  private groves(entries: Entry[], i: number, j: number, up: THREE.Vector3) {
    const x0 = i * CELL, z0 = j * CELL
    for (const p of this.map.parcels!.near(x0, z0, x0 + CELL, z0 + CELL)) {
      if (p.kind !== 'olive' && p.kind !== 'orchard') continue
      const olive = p.kind === 'olive'
      const step = olive ? p.spacingM : p.spacingM * 0.8
      const nx = -p.uz, nz = p.ux
      const corners = [[x0, z0], [x0 + CELL, z0], [x0, z0 + CELL], [x0 + CELL, z0 + CELL]]
      const along = corners.map(([x, z]) => x * p.ux + z * p.uz)
      const across = corners.map(([x, z]) => x * nx + z * nz)
      for (let k = Math.floor(Math.min(...across) / p.spacingM - 0.5); k <= Math.ceil(Math.max(...across) / p.spacingM); k++) {
        // Alternate rows are offset by half a tree.
        const shift = olive ? 0 : (k & 1) * 0.5
        for (let m = Math.floor(Math.min(...along) / step) - 1; m <= Math.ceil(Math.max(...along) / step); m++) {
          const n = hash2(k, m, p.seed)
          const u = (m + 0.5 + shift) * step + (n - 0.5) * 0.6, v = (k + 0.5) * p.spacingM + (hash2(m, k, p.seed) - 0.5) * 0.5
          const x = u * p.ux + v * nx, z = u * p.uz + v * nz
          if (x < x0 || x >= x0 + CELL || z < z0 || z >= z0 + CELL) continue
          const hit = this.map.parcels!.at(x, z)
          if (hit?.parcel !== p || hit.edge < 1.6 || this.map.water(x, z) > 0.2 || this.map.built(x, z) > 0.35) continue
          if (this.field.distanceToRoad(x, z, 12) < 7 || this.blocked?.(x, z, 2)) continue
          // About a tenth of an old grove is missing or replanted.
          if (n > 0.9) continue
          const size = (olive ? 0.5 : 0.46) * (0.82 + 0.36 * hash2(m * 3, k, p.seed + 2)) * (n > 0.84 ? 0.55 : 1)
          const matrix = new THREE.Matrix4().compose(
            new THREE.Vector3(x, this.field.surfaceAt(x, z) - 0.06, z),
            new THREE.Quaternion().setFromAxisAngle(up, n * 6.28),
            new THREE.Vector3(size * 1.08, size * (olive ? 0.6 : 0.72), size * 0.94))
          const light = 0.5 + 0.16 * hash2(k, m * 7, p.seed + 3)
          const tint = olive ? new THREE.Color(0.8, 0.9, 0.84).multiplyScalar(light) : new THREE.Color(0.92, 1, 0.76).multiplyScalar(light)
          entries.push({ x, z, kind: olive && this.map.region === 'chianti' ? 'larch' : 'broadleaf', matrix, tint, reach: 450 + 200 * hash2(m, k, p.seed + 4),
            shade: this.shade(x, z, 2.6 * size, 0.6, x * 0.7 + z * 1.3) })
        }
      }
    }
  }

  // Thickets follow the woodland fringe, with a second seed independent
  // of the tree population. Keep sight lines and the pasture gates open.
  private woodlandEdge(entries: Entry[], i: number, j: number, up: THREE.Vector3) {
    const cx = (i + 0.5) * CELL, cz = (j + 0.5) * CELL
    if (!Number.isFinite(this.field.distanceToRoad(cx, cz, HALF_DIAGONAL + 28))) return
    const random = rng(Math.floor(hash2(i, j, 119) * 4294967296))
    const scrubLimit = Math.min(2180, this.map.style.scrubLimit)
    for (let k = 0; k < 64; k++) {
      const x = (i + random()) * CELL, z = (j + random()) * CELL
      const woods = this.map.forest(x, z)
      if (woods < 0.08 || this.map.elevation(x, z) > scrubLimit || this.map.built(x, z) > 0.15) continue
      const patch = valueNoise(x / 17, z / 17, 311)
      if (patch < -0.22 || this.field.distanceToEdge(x, z, 27) > 20) continue
      for (let l = 0; l < 5; l++) {
        const u = x + random() * 6 - 3, w = z + random() * 6 - 3
        const size = 0.38 + random() * 0.58 + 0.16 * patch
        const edge = this.field.distanceToEdge(u, w, 28)
        if (edge < 3.8 || edge > 22 || this.map.bare(u, w) > 0.31 || this.map.water(u, w) > 0.1 ||
          this.map.built(u, w) > 0.2 || this.blocked?.(u, w, size * 1.65)) continue
        const y = this.field.surfaceAt(u, w)
        if (y > scrubLimit || Math.abs(y - this.field.surfaceAt(u + 1, w + 1)) > 1.05) continue
        const matrix = new THREE.Matrix4().compose(new THREE.Vector3(u, y - 0.09, w),
          new THREE.Quaternion().setFromAxisAngle(up, random() * 6.28),
          new THREE.Vector3(size, size * (edge < 6 ? 0.52 : 0.82), size))
        const tint = new THREE.Color(0.77 + patch * 0.21, 0.83, 0.91).multiplyScalar(0.29 + random() * 0.27)
        entries.push({ x: u, z: w, kind: 'scrub', matrix, tint,
          shade: this.shade(u, w, size * 1.42, 0.45, u + w) })
      }
    }
  }

  private forward = new THREE.Vector3()
  private view = new THREE.Vector3()

  private queue: { i: number; j: number; view: boolean; range: number }[] = []

  /** Generate queued cells for up to `budgetMs`; redraw once the ones in view are in. */
  private drain(budgetMs: number) {
    const deadline = performance.now() + budgetMs
    let fresh = 0
    while (this.queue.length && performance.now() < deadline) {
      const { i, j, view, range } = this.queue.shift()!
      const key = i * 65536 + j
      if (this.cells.has(key)) continue
      this.cells.set(key, this.cell(i, j))
      // Preloading beyond the draw radius must not invalidate visible buffers.
      if (view && (!this.streaming || range < this.radius + STEP + 1)) fresh++
    }
    if (fresh) this.last = NaN
  }

  /** `budgetMs` bounds the time spent generating distant cells; Infinity generates every cell in range. */
  update(distanceM: number, camera: THREE.Camera, budgetMs = SLICE_MS) {
    camera.getWorldDirection(this.view)
    this.drain(this.streaming && budgetMs === SLICE_MS ? 0.9 : budgetMs)
    const step = Math.floor(distanceM / STEP)
    if (this.last === step && this.forward.dot(this.view) > 0.985) return
    this.forward.copy(this.view)
    this.last = step
    const at = sampleRoute(this.points, step * STEP)
    const cx = Math.floor(at.x / CELL), cz = Math.floor(-at.z / CELL)
    const keep = new Set<number>()
    for (const mesh of this.group.children) (mesh as THREE.InstancedMesh).count = 0
    const active: { list: Entry[]; range: number }[] = []
    const horizontal = Math.abs(this.view.y) < 0.3
    this.queue.length = 0
    const preload = this.radius + (PRELOAD_RADIUS - RADIUS)
    const reach = Math.ceil((preload + HALF_DIAGONAL) / CELL)
    for (let i = cx - reach; i <= cx + reach; i++) for (let j = cz - reach; j <= cz + reach; j++) {
      const x = (i + 0.5) * CELL - at.x, z = (j + 0.5) * CELL + at.z
      const range = Math.hypot(x, z) - HALF_DIAGONAL
      if (range > preload) continue
      const key = i * 65536 + j
      keep.add(key)
      const view = !(range > this.casterRange && horizontal &&
          x * this.view.x + z * this.view.z + HALF_DIAGONAL < 0.24 * range)
      let list = this.cells.get(key)
      if (!list && (range < SYNC || budgetMs === Infinity)) this.cells.set(key, list = this.cell(i, j))
      if (!list) this.queue.push({ i, j, view, range })
      else if (view && range < this.radius + STEP + 1) active.push({ list, range })
    }
    this.queue.sort((a, b) => Number(b.view) - Number(a.view) || a.range - b.range)
    // Front-to-back also helps reject fragments behind nearer branches.
    active.sort((a, b) => a.range - b.range)
    this.shadowCounts.clear()
    for (const { list, range } of active) {
      for (const e of list) {
        const dx = e.x - at.x, dz = e.z + at.z
        const d = this.streaming ? Math.sqrt(dx * dx + dz * dz) : Math.hypot(dx, dz)
        // Keep the entire near shadow box. Cull rear cells only beyond it with
        // angular slack for camera damping. Drone views may face straight down.
        const low = e.kind === 'stone' || e.kind === 'scrub' || e.kind === 'outcrop' || e.kind === 'log'
        if (d > this.casterRange && horizontal && dx * this.view.x + dz * this.view.z < 0.24 * d) continue
        if (this.map.scenery?.features.geology && e.kind === 'stone' && d >= 115 + STEP + 4) continue
        if (d >= (low ? ROCK_RANGE_M : this.radius) + STEP + 4 || (e.reach && d > e.reach)) continue
        const far = d > 310 && this.distant.get(e.kind)
        const batch = far || this.meshes.get(e.kind)!
        if (batch.count >= batch.instanceMatrix.count) continue
        const m = e.matrix
        batch.setMatrixAt(batch.count, m)
        batch.setColorAt(batch.count++, e.tint)
        if (far) continue
        // Shadow coverage comes from the projected crown even behind the
        // camera. Skip only the added branches outside a generous view cone.
        const rear = this.branches.size > 0 && horizontal && d > 30 && dx * this.view.x + dz * this.view.z < -.12 * d
        if (!rear && d < (this.nearRanges.get(e.kind)?.value ?? this.frameRange) + STEP + 4) {
          for (const part of [this.frames.get(e.kind), this.near.get(e.kind)]) {
            if (!part || part.count >= part.instanceMatrix.count) continue
            part.setMatrixAt(part.count, m)
            part.setColorAt(part.count++, e.tint)
          }
        }
        if (e.shade && d < CONTACT_RANGE && this.contact.count < this.contact.instanceMatrix.count) {
          const strength = e.shade.elements[3]
          e.shade.elements[3] = 0
          this.contact.setMatrixAt(this.contact.count, e.shade)
          e.shade.elements[3] = strength
          this.contact.setColorAt(this.contact.count++, this.strength.setRGB(strength, 0, 0))
        }
        const casterRange = this.map.scenery?.features.geology && e.kind === 'stone' ? 45 : this.casterRange
        if (range <= casterRange) this.shadowCounts.set(e.kind, batch.count)
      }
    }
    for (const k of this.cells.keys()) if (!keep.has(k)) this.cells.delete(k)
    for (const child of this.group.children) {
      const mesh = child as THREE.InstancedMesh
      if (!mesh.count) {
        mesh.boundingSphere?.makeEmpty()
        continue
      }
      for (const attr of [mesh.instanceMatrix, mesh.instanceColor!]) {
        attr.clearUpdateRanges()
        attr.addUpdateRange(0, mesh.count * attr.itemSize)
        attr.needsUpdate = true
      }
      if (this.streaming && mesh.count > 200) {
        // Already culled by cell and range. Avoid another walk through thousands
        // of animated matrices to find a tight sphere that encloses the rider.
        mesh.boundingSphere ??= new THREE.Sphere()
        mesh.boundingSphere.center.set(at.x, at.elevationM, -at.z)
        mesh.boundingSphere.radius = RADIUS * 2
      } else {
        mesh.computeBoundingSphere()
        mesh.boundingSphere!.radius += 1
      }
    }
  }

  dispose() {
    for (const mesh of this.meshes.values()) {
      const material = mesh.material as THREE.MeshStandardMaterial
      material.normalMap?.dispose()
    }
    for (const mesh of this.frames.values()) (mesh.material as THREE.MeshLambertMaterial).map?.dispose()
    for (const mesh of [...this.meshes.values(), ...this.near.values()]) (mesh.material as THREE.MeshLambertMaterial).map?.dispose()
    for (const child of this.group.children) {
      const mesh = child as THREE.InstancedMesh
      mesh.geometry.dispose()
      // Distant panels share their parent material, atlas and wind uniforms.
      if (!mesh.name.endsWith('-distant')) (mesh.material as THREE.Material).dispose()
      mesh.customDepthMaterial?.dispose()
      mesh.dispose()
    }
  }
}
