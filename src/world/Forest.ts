import { canopyImpostor } from './canopyImpostor'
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
import type { Wind } from './sway'
import type { TerrainField } from './TerrainMesh'

// Stable world cells prevent overlapping roads on hairpins from multiplying density.
const CELL = 60
const GRID = 7
// Trees reach across the valley. Each has its own horizon in the last FADE
// metres, so the forest thins with distance rather than growing in as a band.
const RADIUS = 1000
const PRELOAD_RADIUS = 1200
const STEP = 5
const FADE = 300
// Cells nearer than this are generated at once; farther ones (and those behind
// the rider, ready for the next hairpin) in slices of SLICE_MS per frame.
const SYNC = 240
const SLICE_MS = 2
const HALF_DIAGONAL = CELL / Math.SQRT2
// 45 m look-ahead + 113 m from shadow centre to corner, plus caster and movement margin.
const SHADOW_RANGE = 176
const kinds = ['spruce', 'larch', 'broadleaf', 'scrub', 'stone', 'outcrop', 'log'] as const
type Kind = typeof kinds[number]
type Entry = { x: number; z: number; kind: Kind; matrix: THREE.Matrix4; tint: THREE.Color; shade?: THREE.Matrix4 }
/** A tree or shrub put there by people: fruit trees and hedges in the village gardens. */
export type Planted = { x: number; z: number; kind: 'broadleaf' | 'scrub'; size: number }
// Share of the near wood and foliage, by distance from the rider.
// The distant crown takes the complementary share.
const NEAR_ALBEDO = { spruce: 1.75, larch: 1.4, broadleaf: 1.6 }
const NEAR_SHARE = `
  float nearM = length(instanceMatrix[3].xz + modelMatrix[3].xz);
  vNear = 1.0 - smoothstep(uNearRange - uNearFade, uNearRange, nearM);
  `
// Both representations must test the same pixel. Independent object-space
// patterns leave holes where both meshes discard during the transition.
const DISSOLVE = `varying float vNear;
float dissolve() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }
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
        vShade = instanceColor.r * (1.0 - smoothstep(${CONTACT_RANGE - 35}.0, ${CONTACT_RANGE}.0, range));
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

/** Trim transparent sky and lower trunk space using the offline canopy envelope. */
function canopyShape(data: { dimensions: number[]; outline: number[] }) {
  const width = data.dimensions[0] * 11 / data.dimensions[1]
  const rows = (data.outline.length - 1) / 2
  const geometry = new THREE.PlaneGeometry(width, 11, 1, rows).translate(0, 5.5, 0)
  const { position, uv } = geometry.attributes
  for (let i = 0; i < position.count; i++) {
    const row = Math.floor(i / 2) * 2
    // Both ends of each larger band enclose its full source envelope.
    // This halves vertex work while retaining every opaque canopy pixel.
    const extent = Math.max(...data.outline.slice(Math.max(0, row - 1), row + 2))
    position.setX(i, position.getX(i) * extent)
    uv.setX(i, 0.5 + (uv.getX(i) - 0.5) * extent)
  }
  return geometry
}

export class Forest {
  readonly group = new THREE.Group()
  private crowns: THREE.MeshBasicMaterial[] = []
  private cells = new Map<number, Entry[]>()
  private blocked: ((x: number, z: number, margin: number) => boolean) | null = null
  private planted = new Map<number, Planted[]>()
  private last = NaN
  private meshes = new Map<Kind, THREE.InstancedMesh>()
  private frames = new Map<Kind, THREE.InstancedMesh>()
  private near = new Map<Kind, THREE.InstancedMesh>()
  /** Outer distance (m) of the legacy near-tree transition. */
  readonly nearRange: { value: number }
  private nearRanges = new Map<Kind, { value: number }>()
  private shadowCounts = new Map<Kind, number>()
  private contact = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), contactMaterial(), 3000)
  private scale = new THREE.Vector3()
  private scratch = new THREE.Matrix4()
  private strength = new THREE.Color()

  constructor(private points: RoutePoint[], private field: TerrainField, private map: Landscape, wind: Wind, private frameRange = 72) {
    this.nearRange = { value: frameRange }
    for (const kind of kinds) {
      const natural = !!this.canopy(kind)
      const model = kind === 'spruce' && map.firViews ? map.firModel : undefined
      this.nearRanges.set(kind, model ? { value: map.assets.closeConiferM } : this.nearRange)
      const rock = kind === 'stone' ? map.rock : undefined
      const geo = rock ? rock.geometry.clone().scale(2, 2, 2) : natural ? canopyShape(kind === 'spruce' ? firDimensions : broadleafDimensions) : shape(kind)
      const tree = kind === 'broadleaf' || kind === 'spruce' || kind === 'larch'
      const mat = rock ? rock.createMaterial() : tree || kind === 'scrub'
        ? new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, alphaTest: 0.32 })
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
      // Near cells occupy a contiguous prefix. Reuse its matrices for the depth
      // pass without duplicating buffers or splitting each species into draws.
      let visible = 0
      mesh.onBeforeShadow = () => {
        visible = mesh.count
        mesh.count = this.shadowCounts.get(kind) ?? 0
      }
      mesh.onAfterShadow = () => { mesh.count = visible }
      mesh.receiveShadow = !tree && kind !== 'scrub'
      // Submit even empty batches once so their wind and shadow shaders are
      // ready before this species first enters the rider's view.
      mesh.frustumCulled = false
      mesh.onAfterRender = () => { mesh.frustumCulled = true }
      if (tree || kind === 'scrub') wind.sway(mesh, kind === 'scrub' ? 1.7 : 10, kind === 'scrub' ? 0.09 : 0.32)
      if (tree) {
        const nearRange = this.nearRanges.get(kind)!
        const nearFade = { value: model ? map.assets.closeConiferFadeM : 20 }
        // Near the rider, wood and foliage replace the distant crown. Matching
        // screen-space masks exchange their coverage over 12 m for the authored
        // model, or 20 m for the legacy cards.
        const wood = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })
        if (model) { wood.map = model.bark.clone(); wood.color.setScalar(3.5) }
        const detail = new THREE.InstancedMesh(model?.wood.clone() ?? treeFrame(kind, undefined, natural), wood, 512)
        detail.name = kind + '-frame'
        detail.receiveShadow = true
        // Lit sprays: brighter albedo to match the painted crowns' baked light.
        const volume = model ? canopyVolume(firDimensions) : undefined
        const foliage = model
          ? new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.FrontSide, alphaTest: 0.2, color: new THREE.Color().setScalar(3.5) })
          : new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.42, color: new THREE.Color().setScalar(NEAR_ALBEDO[kind]) })
        if (natural && kind === 'spruce') foliage.alphaTest = 0.28
        if (model) {
          foliage.alphaTest = 0.2
          foliage.map = new THREE.Texture(map.firViews!)
          foliage.map.colorSpace = THREE.SRGBColorSpace
          foliage.map.needsUpdate = true
          this.crowns.push(foliage as THREE.MeshBasicMaterial)
          foliage.userData.canopyExposure = 3.5
        }
        const near = new THREE.InstancedMesh(volume?.geometry ?? crownCards(kind, natural), foliage, 512)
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
            shader.vertexShader = 'uniform float uNearRange; uniform float uNearFade;\nvarying float vNear;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
              #include <begin_vertex>
              ${NEAR_SHARE}
              if (vNear < 0.001) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
            `)
            shader.fragmentShader = DISSOLVE + shader.fragmentShader
              .replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\nif (vNear < 1.0 && dissolve() >= vNear) discard;')
              // Keep the outward normals on both faces of each spray.
              .replace('#include <normal_fragment_begin>', (model ? THREE.ShaderChunk.normal_fragment_begin : THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', '')) + (part !== near || model ? '' : `
                // A spray seen edge-on smears into streaks: dissolve it, the others fill in.
                float facing = abs(dot(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), normalize(vViewPosition)));
                if (facing < 0.12 + 0.3 * fract(dissolve() * 7.13)) discard;
              `))
          }
          part.frustumCulled = false
          part.onAfterRender = () => { part.frustumCulled = true }
        }
        if (volume) canopyImpostor(near, volume)
        this.frames.set(kind, detail)
        this.near.set(kind, near)
        // The entire world is translated by -riderPos. Evaluate the distant
        // fade in that frame on every draw instead of jumping every 5 m.
        const sway = mat.onBeforeCompile
        mat.customProgramCacheKey = () => 'alpine-crown'
        mat.onBeforeCompile = function (shader, renderer) {
          sway.call(this, shader, renderer)
          shader.uniforms.uNearRange = nearRange
          shader.uniforms.uNearFade = nearFade
          shader.vertexShader = 'uniform float uNearRange; uniform float uNearFade;\nvarying float vNear;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
            #include <begin_vertex>
            vec2 relative = instanceMatrix[3].xz + modelMatrix[3].xz;
            vec2 seed = mod(floor(instanceMatrix[3].xz), 997.0);
            float horizon = ${RADIUS - FADE}.0 + ${FADE}.0 * fract(sin(dot(seed, vec2(12.9898, 78.233))) * 43758.5453);
            float worldShare = 1.0 - smoothstep(horizon - 140.0, horizon, length(relative));
            transformed *= worldShare;
            ${NEAR_SHARE}
            if (vNear > 0.999 || worldShare < 0.001) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          `)
          shader.fragmentShader = DISSOLVE + shader.fragmentShader
            .replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\nif (vNear > 0.0 && dissolve() < vNear) discard;')
        }
      }
      if (natural) canopyImpostor(mesh)
      this.meshes.set(kind, mesh)
      this.group.add(mesh)
    }
    this.group.add(...this.frames.values(), ...this.near.values())
    this.contact.name = 'contact'
    this.contact.count = 0
    this.contact.setColorAt(0, new THREE.Color())
    this.contact.renderOrder = 2
    this.contact.frustumCulled = false
    this.contact.onAfterRender = () => { this.contact.frustumCulled = true }
    this.group.add(this.contact)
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
        mat.map ??= kind === 'outcrop' ? strata() : underbrush()
        continue
      }
      if (kind === 'stone' || kind === 'log') continue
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

  setLight(intensity: number) {
    for (const mat of this.crowns) mat.color.setScalar(intensity * (mat.userData.canopyExposure ?? 1))
  }

  setBuildings(blocked: typeof this.blocked, planted: Planted[] = []) {
    this.blocked = blocked
    this.planted.clear()
    for (const p of planted) {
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
    const up = new THREE.Vector3(0, 1, 0)
    for (let a = 0; a < GRID; a++) for (let b = 0; b < GRID; b++) {
      const random = rng(Math.floor(hash2(i * GRID + a, j * GRID + b, 41) * 4294967296))
      const x = (i + (a + random()) / GRID) * CELL
      const z = (j + (b + random()) / GRID) * CELL
      const h = this.map.elevation(x, z)
      const forest = this.map.forest(x, z) * edgeScale(h, this.map.style.treeline, this.map.style.treelineFade)
      const bare = this.map.bare(x, z)
      const patch = valueNoise(x / 33, z / 33, 54)
      // Exposed cuts and scree, aligned to the actual gradient. Keep the
      // complete footprint outside every switchback, including the return leg.
      if (h > this.map.style.outcropStart && forest < 0.42 && patch > -0.06 && this.map.built(x, z) < 0.1) {
        const gap = this.field.distanceToRoad(x, z, 45)
        if (gap > 13 && gap < 42 && !this.blocked?.(x, z, 8)) {
          const dx = this.field.heightAt(x + 3, z) - this.field.heightAt(x - 3, z)
          const dz = this.field.heightAt(x, z + 3) - this.field.heightAt(x, z - 3)
          const slope = Math.hypot(dx, dz) / 6
          if (slope > 0.64 - 0.26 * bare - 0.15 * patch) {
            const span = 2.1 + 4.1 * random()
            const matrix = new THREE.Matrix4().compose(
              new THREE.Vector3(x, this.field.surfaceAt(x, z) - 0.32, z),
              new THREE.Quaternion().setFromAxisAngle(up, Math.atan2(-dx, -dz) + (random() - 0.5) * 0.42),
              new THREE.Vector3(span, span * (0.19 + Math.min(1, slope) * random() * 0.42), span * (0.29 + random() * 0.32)),
            )
            entries.push({ x, z, kind: 'outcrop', matrix, tint: new THREE.Color(0xe4e1df).multiplyScalar(0.9 + random() * 0.38),
              shade: this.shade(x, z, span * 0.95, 0.62, x * 0.7 + z * 1.3) })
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
      if (random() < forest * (0.95 + patch * 0.2) * (1 - glade)) {
        if (h < this.map.style.broadleafBelow + random() * 240) kind = 'broadleaf'
        else kind = random() + patch * 0.3 > this.map.style.larchThreshold - (h - this.map.style.larchStart) / this.map.style.larchSpan ? 'larch' : 'spruce'
      } else if (this.map.style.scatterRocks && bare > 0.1 && random() < bare * (0.10 + patch * 0.36)) kind = 'stone'
      else if (random() < (1 - bare) * (0.02 + 0.2 * forest + 0.22 * glade * forest) && h < this.map.style.scrubLimit) kind = 'scrub'
      else continue
      // Leave irregular sunlit gaps along the road, retain closed forest behind.
      const clearance = this.field.distanceToRoad(x, z, 34)
      const edge = clearance < 19 + patch * 14 && random() < 0.94
      if (edge) {
        if (forest < 0.24 || patch < -0.08 || random() > 0.62) continue
        if (random() < 0.68) kind = 'scrub'
      }
      if (this.map.built(x, z) > 0.35 || clearance < 7 || this.blocked?.(x, z, 2)) continue
      const y = this.field.surfaceAt(x, z)
      const stone = kind === 'stone'
      const tree = !stone && kind !== 'scrub'
      const size = stone ? 0.5 + 1.9 * random() ** 2
        : (0.55 + 0.88 * random()) * (edge ? 0.61 : 1) * (tree ? 1 - 0.38 * young + 0.24 * mature : 1)
      const aspect = 0.77 + random() * 0.48
      // Broadleaf crowns spread unevenly; a hash keeps the random sequence unchanged.
      const spread = kind === 'broadleaf' ? 0.24 * hash2(x * 10, z * 10, 11) - 0.12 : 0
      const matrix = new THREE.Matrix4().compose(
        new THREE.Vector3(x, y - (stone ? 0.12 : 0.06), z),
        new THREE.Quaternion().setFromAxisAngle(up, random() * 6.28),
        new THREE.Vector3(size * (1 + spread), size * (stone ? 0.63 : aspect), size * (1 - spread)),
      )
      const tint = new THREE.Color(1 + patch * 0.14, 1, 1 - patch * 0.12).multiplyScalar(0.55 + random() * 0.53)
      if (tree) {
        // Darker interiors and warmer, brighter trees at meadow boundaries.
        // Young stands are a lighter green, old ones darker.
        tint.multiplyScalar((0.36 + (1 - forest) * 0.33 + patch * 0.17 + (clearance < 24 ? 0.13 : 0)) * (1 + 0.14 * young - 0.1 * mature))
      }
      const half = stone ? 1.25 : kind === 'scrub' ? 1.45 : kind === 'broadleaf' ? 3.4 : 2.5
      entries.push({ x, z, kind, matrix, tint,
        shade: this.shade(x, z, half * size, stone ? 0.62 : kind === 'scrub' ? 0.42 : 0.72, x * 0.7 + z * 1.3) })
      if (tree && young > 0.4) {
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
        entries.push({ x: u, z: v, kind: 'scrub', matrix: bush, tint: tint.clone().multiplyScalar(2.15),
          shade: this.shade(u, v, 1.45 * width, 0.4, u * 0.7 + v * 1.3) })
      }
    }
    for (const p of this.planted.get(i * 65536 + j) ?? []) {
      // Kept trees: brighter than the forest, pruned round; hedges a dense dark green.
      const tree = p.kind === 'broadleaf'
      const n = hash2(p.x, p.z, 5)
      const matrix = new THREE.Matrix4().compose(
        new THREE.Vector3(p.x, this.field.surfaceAt(p.x, p.z) - 0.06, p.z),
        new THREE.Quaternion().setFromAxisAngle(up, n * 6.28),
        new THREE.Vector3(p.size * (tree ? 0.88 + 0.24 * hash2(p.x * 10, p.z * 10, 11) : 1), p.size * (tree ? 0.69 + 0.27 * n : 0.76 + 0.08 * n), p.size),
      )
      const tint = tree ? new THREE.Color(0.86 + n * 0.15, 0.96, 0.79 + 0.21 * n).multiplyScalar(0.43 + 0.18 * n) : new THREE.Color(0.8, 0.95, 0.75).multiplyScalar(0.62 + 0.1 * n)
      entries.push({ x: p.x, z: p.z, kind: p.kind, matrix, tint,
        shade: this.shade(p.x, p.z, (tree ? 3.4 : 1.45) * p.size, tree ? 0.6 : 0.42, p.x * 0.7 + p.z * 1.3) })
    }
    return entries
  }

  private forward = new THREE.Vector3()
  private view = new THREE.Vector3()

  private queue: { i: number; j: number; view: boolean; range: number }[] = []

  /** Generate queued cells for up to `budgetMs`; redraw once the ones in view are in. */
  private drain(budgetMs: number) {
    const deadline = performance.now() + budgetMs
    let fresh = 0
    while (this.queue.length && performance.now() < deadline) {
      const { i, j, view } = this.queue.shift()!
      const key = i * 65536 + j
      if (this.cells.has(key)) continue
      this.cells.set(key, this.cell(i, j))
      if (view) fresh++
    }
    if (fresh) this.last = NaN
  }

  /** `budgetMs` bounds the time spent generating distant cells; Infinity generates every cell in range. */
  update(distanceM: number, camera: THREE.Camera, budgetMs = SLICE_MS) {
    camera.getWorldDirection(this.view)
    this.drain(budgetMs)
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
    const reach = Math.ceil((PRELOAD_RADIUS + HALF_DIAGONAL) / CELL)
    for (let i = cx - reach; i <= cx + reach; i++) for (let j = cz - reach; j <= cz + reach; j++) {
      const x = (i + 0.5) * CELL - at.x, z = (j + 0.5) * CELL + at.z
      const range = Math.hypot(x, z) - HALF_DIAGONAL
      if (range > PRELOAD_RADIUS) continue
      const key = i * 65536 + j
      keep.add(key)
      const view = !(range > SHADOW_RANGE && horizontal &&
          x * this.view.x + z * this.view.z + HALF_DIAGONAL < 0.24 * range)
      let list = this.cells.get(key)
      if (!list && (range < SYNC || budgetMs === Infinity)) this.cells.set(key, list = this.cell(i, j))
      if (!list) this.queue.push({ i, j, view, range })
      else if (view && range < RADIUS + STEP + 1) active.push({ list, range })
    }
    this.queue.sort((a, b) => Number(b.view) - Number(a.view) || a.range - b.range)
    // Front-to-back also helps reject fragments behind nearer branches.
    active.sort((a, b) => a.range - b.range)
    this.shadowCounts.clear()
    for (const { list, range } of active) {
      for (const e of list) {
        const dx = e.x - at.x, dz = e.z + at.z
        const d = Math.hypot(dx, dz)
        // Keep the entire near shadow box. Cull rear cells only beyond it with
        // angular slack for camera damping. Drone views may face straight down.
        const low = e.kind === 'stone' || e.kind === 'scrub' || e.kind === 'outcrop' || e.kind === 'log'
        const rearLimit = low ? 95 : SHADOW_RANGE
        if (d > rearLimit && horizontal && dx * this.view.x + dz * this.view.z < 0.24 * d) continue
        const scale = low ? edgeScale(d, 170, 55) : Number(d < RADIUS + STEP + 1)
        if (!scale) continue
        const batch = this.meshes.get(e.kind)!
        if (batch.count >= batch.instanceMatrix.count) continue
        const m = this.scratch.copy(e.matrix)
        if (scale < 1) m.scale(this.scale.setScalar(scale))
        batch.setMatrixAt(batch.count, m)
        batch.setColorAt(batch.count++, e.tint)
        if (d < (this.nearRanges.get(e.kind)?.value ?? this.frameRange) + STEP + 4) {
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
          this.contact.setColorAt(this.contact.count++, this.strength.setRGB(strength * scale, 0, 0))
        }
        if (range <= SHADOW_RANGE) this.shadowCounts.set(e.kind, batch.count)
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
      mesh.computeBoundingSphere()
      mesh.boundingSphere!.radius += 1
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
      ;(mesh.material as THREE.Material).dispose()
      mesh.customDepthMaterial?.dispose()
      mesh.dispose()
    }
  }
}
