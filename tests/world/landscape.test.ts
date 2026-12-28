import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { buildRoute, routeProjection } from '../../src/route/RouteBuilder'
import { PRESETS } from '../../src/route/presets'
import file from '../../src/route/presets/stelvio.json'
import buildings from '../../src/route/presets/buildings/stelvio.json'
import { buildBuildings, disposeBuildings } from '../../src/world/BuildingMesh'
import { decodeBuildings, insideRing, regionAt } from '../../src/world/buildings'
import { hasLandscape, loadLandscape } from '../../src/world/Landscape'
import { roundRoadBends, ROAD_STEP_M } from '../../src/world/roadBends'
import { buildRoadside } from '../../src/world/RoadsideMesh'
import { buildRoadMesh, ROAD_HALF_WIDTH } from '../../src/world/RoadMesh'
import { RoutePath, smoothRoutePoints } from '../../src/world/RoutePath'
import { TerrainField, TerrainMesh } from '../../src/world/TerrainMesh'
import { GroundDetail } from '../../src/world/GroundDetail'
import { Forest } from '../../src/world/Forest'
import { RouteFurniture } from '../../src/world/RouteFurniture'
import { Wind } from '../../src/world/sway'

// Exercise the real geometry in Node without requiring a browser canvas.
vi.mock('../../src/world/surfaceTextures', () => ({
  meadow: () => new THREE.Texture(),
  masonry: () => new THREE.Texture(),
  passAsphalt: () => new THREE.Texture(),
  shoulder: () => new THREE.Texture(),
  groundGrain: () => new THREE.Texture(),
  openings: () => new THREE.Texture(),
  buildingSurfaces: () => new THREE.Texture(),
}))

const raw = buildRoute(file.points)
const original = new RoutePath(smoothRoutePoints(raw))
const points = roundRoadBends(original)
const path = new RoutePath(points)
const map = (await loadLandscape('stelvio', raw))!
const field = new TerrainField(path.densify(5, 100), map)

describe.each(['sa-calobra', 'alpe-dhuez', 'stelvio', 'zoncolan', 'mont-ventoux', 'tourmalet'])('mountain pass %s', id => {
  it('keeps exposed cuts outside all road legs, including stacked switchbacks', async () => {
    const route = PRESETS.find(p => p.id === id)!
    const landscape = (await loadLandscape(id, route.points))!
    expect(landscape.mountainPass).toBe(true)
    expect(landscape.east[49] - landscape.east[48]).toBe(60)
    landscape.cliff = new THREE.Texture()
    const ride = new RoutePath(roundRoadBends(new RoutePath(smoothRoutePoints(route.points))))
    const terrain = new TerrainField(ride.densify(5, 100), landscape)
    const road = buildRoadMesh(ride.densify(ROAD_STEP_M, 100), [], 1, terrain)
    const paint = (road.children[0].children[0] as THREE.Mesh).geometry.attributes.marking
    expect(paint.getZ(0)).toBe(id === 'zoncolan' ? 0 : 1)
    expect(paint.getW(0)).toBe(['sa-calobra', 'zoncolan'].includes(id) ? 0 : 1)
    let closest = Infinity
    road.traverse(mesh => {
      if (!(mesh instanceof THREE.Mesh) || mesh.name !== 'rock-cut') return
      const { position, uv } = mesh.geometry.attributes
      expect(uv.array.every(Number.isFinite)).toBe(true)
      for (const i of new Set<number>(mesh.geometry.index.array)) {
        const x = position.getX(i), y = position.getY(i), z = position.getZ(i)
        if (y >= terrain.surfaceAt(x, z)) closest = Math.min(closest, terrain.distanceToEdge(x, z, 25))
      }
    })
    expect(closest).toBeGreaterThan(.8)
    expect(closest).toBeLessThan(12)
  }, 20000)
})

describe('Regional houses', () => {
  it.each(PRESETS)('recesses residential glazing and retains regional finishes on $id', async route => {
    const { id } = route
    const landscape = (await loadLandscape(id, route.points))!
    // Use real route profiles on the same flat lot, with the texture layers enabled.
    const flat = Object.assign(Object.create(field) as TerrainField, {
      surfaceAt: () => 0, distanceToRoad: () => 30, distanceToEdge: () => 25,
      landscape: Object.assign(Object.create(landscape), { water: () => 0, houseSurfaces: {} }),
    })
    const ring = [{ x: -9, z: -6 }, { x: 9, z: -6 }, { x: 9, z: 6 }, { x: -9, z: 6 }]
    const built = buildBuildings([{ ring, tag: 'house', levels: 2, roof: 'gabled', heightM: 0, seed: 952, lat: 0, lon: 0 }], flat, landscape.architecture)
    const mesh = built.group.children[0] as THREE.Mesh
    const { position, uv, surface } = mesh.geometry.attributes
    const patterns = new Set<number>()
    let panes = 0
    for (let i = 0; i < position.count; i++) {
      patterns.add(surface.getZ(i))
      if (uv.getY(i) >= 0.95 || uv.getX(i) >= 0.75 || position.getY(i) > 2.2 || position.getZ(i) < 5.8) continue
      expect(position.getZ(i)).toBeCloseTo(5.84, 2)
      if (id === 'richmond-park') expect(uv.getX(i)).toBeLessThan(0.25)
      panes++
    }
    expect(panes).toBeGreaterThan(0)
    if (['flanders', 'paris-roubaix'].includes(id)) expect(patterns.has(10)).toBe(true) // brick
    if (['tourmalet', 'alpe-dhuez', 'mosel'].includes(id)) expect(patterns.has(5)).toBe(true) // slate
    if (['chianti', 'sa-calobra', 'mont-ventoux'].includes(id)) expect(patterns.has(15)).toBe(true) // clay
    if (['chianti', 'tourmalet', 'sa-calobra'].includes(id)) expect(patterns.has(11)).toBe(true)
    if (id === 'richmond-park') expect(patterns.has(11)).toBe(false)
    disposeBuildings(built.group)
    landscape.disposeRelief()
  })
})

describe('Stelvio corridor', () => {
  it('retains the flower petal mask when wind and distance fading are both active', () => {
    const ground = new GroundDetail(points, field, new Wind())
    const flowers = ground.group.getObjectByName('flower') as THREE.InstancedMesh
    const material = flowers.material as THREE.MeshLambertMaterial
    const shader = { ...THREE.ShaderLib.lambert, uniforms: {} } as THREE.WebGLProgramParametersWithUniforms
    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer)
    expect(shader.vertexShader).toContain('uSwayHeight')
    expect(shader.vertexShader).toContain('instanceColor, petalMask')
    expect(shader.fragmentShader).toContain('vGroundOpacity')
    expect(material.side).toBe(THREE.DoubleSide)
    ground.dispose()
  })

  it('keeps every Stelvio asphalt and gravel triangle facing up, including the tightest hairpins', () => {
    const road = buildRoadMesh(path.densify(ROAD_STEP_M, 100), [], 1, field)
    let minimum = Infinity
    let banks = 0
    road.traverse(mesh => {
      if (!(mesh instanceof THREE.Mesh)) return
      const pos = mesh.geometry.attributes.position
      if (mesh.name === 'bank') {
        // Vertical by design: each top above its foot, rows of [top, foot] pairs.
        for (let i = 0; i < pos.count; i += 2) expect(pos.getY(i)).toBeGreaterThanOrEqual(pos.getY(i + 1))
        banks++
        return
      }
      const index = mesh.geometry.index.array
      for (let i = 0; i < index.length; i += 3) {
        const a = index[i], b = index[i + 1], c = index[i + 2]
        const area = (pos.getZ(b) - pos.getZ(a)) * (pos.getX(c) - pos.getX(a))
          - (pos.getX(b) - pos.getX(a)) * (pos.getZ(c) - pos.getZ(a))
        minimum = Math.min(minimum, area)
      }
    })
    expect(minimum).toBeGreaterThan(0)
    expect(Number.isFinite(minimum)).toBe(true)
    expect(banks).toBeGreaterThan(0)
  })

  it('preserves stations and heights while leaving clearance between switchback legs', () => {
    const base = original.densify(ROAD_STEP_M)
    let gap = Infinity, drift = 0
    points.forEach((p, i) => {
      drift = Math.max(drift, Math.abs(p.distanceFromStartM - base[i].distanceFromStartM), Math.abs(p.elevationM - base[i].elevationM))
      for (let j = i + 10; j < points.length && j < i + 400; j++) {
        const q = points[j]
        gap = Math.min(gap, (p.x - q.x) ** 2 + (p.z - q.z) ** 2)
      }
    })
    expect(drift).toBe(0)
    expect(Math.sqrt(gap)).toBeGreaterThan(9.6)
  })

  it('anchors every support on the outside of turn 48, including both ends', () => {
    const rails = buildRoadside(path, [{ kind: 'rail', fromM: 8240, toM: 8264, side: -1 }], [], [], field)
    const mesh = rails.children[0].children[0] as THREE.Mesh
    const pos = mesh.geometry.attributes.position
    for (let d = 8240; d <= 8264; d += 4) {
      const centre = new THREE.Vector3(), tangent = new THREE.Vector3()
      path.sample(d, centre, tangent)
      const normal = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize()
      const post = centre.clone().addScaledVector(normal, -4.28)
      let bottom = Infinity, top = -Infinity
      for (let i = 0; i < pos.count; i++) {
        if (Math.hypot(pos.getX(i) - post.x, pos.getZ(i) - post.z) > 0.1) continue
        bottom = Math.min(bottom, pos.getY(i))
        top = Math.max(top, pos.getY(i))
      }
      expect(bottom).toBeLessThan(field.surfaceAt(post.x, post.z))
      expect(top).toBeGreaterThan(centre.y + 0.7)
    }
  })

  it('only enables matching maps, projected around the route midpoint', async () => {
    expect(hasLandscape('stelvio')).toBe(true)
    expect(hasLandscape('alpe-dhuez')).toBe(true)
    expect(hasLandscape('tourmalet')).toBe(true)
    expect(hasLandscape(undefined)).toBe(false)
    // Imported routes' landscapes are made through the Electron bridge only.
    expect(hasLandscape('gpx-somewhere.gpx-100')).toBe(false)
    expect(await loadLandscape('stelvio', raw.slice(200))).toBeUndefined()
    expect(map.ridges.length).toBe(map.east.length * map.south.length)
    expect(Math.abs(map.elevation(0, 0) - raw[Math.floor(raw.length / 2)].elevationM)).toBeLessThan(35)
    expect(path.length).toBeCloseTo(24717.46489, 4)
    for (const p of raw.filter((_, i) => i % 64 === 0)) {
      expect(Math.abs(map.elevation(p.x, -p.z) - p.elevationM)).toBeLessThan(65)
      expect(map.forest(p.x, -p.z) + map.built(p.x, -p.z) + map.bare(p.x, -p.z)).toBeLessThanOrEqual(1.00001)
    }
  })

  it('shares relief textures during a ride and rebuilds the same detail after disposal', async () => {
    const landscape = (await loadLandscape('stelvio', raw))!
    landscape.relief = { width: 2048, height: 2048 } as HTMLImageElement
    const terrain = new TerrainMesh(new TerrainField(path.densify(5, 100), landscape))
    const colour = landscape.reliefMap!, face = landscape.faceMap
    const dispose = vi.fn()
    for (const texture of [colour, face]) texture.addEventListener('dispose', dispose)
    expect(landscape.reliefMap).toBe(colour)
    expect(landscape.faceMap).toBe(face)
    expect(colour.colorSpace).toBe(THREE.SRGBColorSpace)
    terrain.dispose()
    expect(dispose).toHaveBeenCalledTimes(2)
    expect(landscape.faceMap).not.toBe(face)
    expect(landscape.faceMap.image.data).toEqual(face.image.data)
    landscape.disposeRelief()
  })

  it('keeps the sampled crest offsets inside their cells with no inverted ridge faces', () => {
    const offsets = map.offsets!
    const cols = map.east.length, rows = map.south.length
    expect(offsets.length).toBe(2 * cols * rows)
    let moved = 0, smallest = Infinity
    function point(i: number) {
      return new THREE.Vector2(map.east[i % cols] + offsets[i * 2],
        map.south[Math.floor(i / cols)] + offsets[i * 2 + 1])
    }
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
      const i = r * cols + c
      const a = point(i), b = point(i + 1), d = point(i + cols), e = point(i + cols + 1)
      if (offsets[2 * i] || offsets[2 * i + 1]) moved++
      // Mesh rows run south to north. Shared diagonal joins NW and SE.
      smallest = Math.min(smallest, b.clone().sub(a).cross(e.clone().sub(a)), e.sub(a).cross(d.sub(a)))
    }
    expect(moved).toBeGreaterThan(1000)
    expect(smallest).toBeGreaterThan(0)
  })

  it('uses the parent transforms for nearby wood and restores canopy counts after the shadow pass', () => {
    const forest = new Forest(points, field, map, new Wind(), 54)
    // Load distant cells too. The synchronous ring alone can fit entirely
    // inside the caster budget, leaving no distant crowns to exclude.
    forest.update(8100, new THREE.PerspectiveCamera(), Infinity)
    const batches = forest.group.children as THREE.InstancedMesh[]
    const crown = batches.find(o => o.name === 'spruce')!
    const wood = batches.find(o => o.name === 'spruce-frame')!
    expect(wood.count).toBeGreaterThan(0)
    const matrices = new Set<string>()
    const m = new THREE.Matrix4()
    for (let i = 0; i < crown.count; i++) {
      crown.getMatrixAt(i, m)
      matrices.add(m.elements.join(','))
    }
    const foliage = batches.find(o => o.name === 'spruce-near')!
    expect(foliage.count).toBe(wood.count)
    for (let i = 0; i < wood.count; i++) {
      wood.getMatrixAt(i, m)
      expect(matrices.has(m.elements.join(','))).toBe(true)
      const branches = m.clone()
      foliage.getMatrixAt(i, m)
      expect(m.equals(branches)).toBe(true)
    }
    expect(wood.castShadow).toBe(false)
    expect(foliage.castShadow).toBe(false)
    const total = crown.count
    Reflect.apply(crown.onBeforeShadow, crown, [])
    expect(crown.count).toBeGreaterThanOrEqual(wood.count)
    expect(crown.count).toBeLessThan(total)
    Reflect.apply(crown.onAfterShadow, crown, [])
    expect(crown.count).toBe(total)
    forest.dispose()
  })

  it('keeps the same rock transforms while approaching through the forest', () => {
    const ground = new GroundDetail(points, field)
    const forest = new Forest(points, field, map, new Wind())
    const camera = new THREE.PerspectiveCamera()
    const meshes = [ground.group.getObjectByName('boulder'),
      forest.group.getObjectByName('stone')] as THREE.InstancedMesh[]
    function snapshot(distance: number) {
      ground.update(distance)
      forest.update(distance, camera)
      return meshes.map(mesh => {
        const transforms = new Map<string, number[]>()
        for (let i = 0; i < mesh.count; i++) {
          const m = new THREE.Matrix4()
          mesh.getMatrixAt(i, m)
          transforms.set(m.elements.slice(12, 15).join(','), m.elements)
        }
        return transforms
      })
    }
    const before = snapshot(8000), after = snapshot(8070)
    for (const [i, rocks] of before.entries()) {
      let shared = 0
      for (const [key, transform] of rocks) {
        if (!after[i].has(key)) continue
        expect(after[i].get(key)).toEqual(transform)
        shared++
      }
      expect(shared).toBeGreaterThan(0)
    }
    ground.dispose()
    forest.dispose()
  })

  it('lays one ground-aligned contact patch under each nearby plant or rock', () => {
    const forest = new Forest(points, field, map, new Wind())
    const camera = new THREE.PerspectiveCamera()
    const at = new THREE.Vector3()
    path.sample(8100, at, new THREE.Vector3())
    forest.update(8100, camera)
    const batches = forest.group.children as THREE.InstancedMesh[]
    const contact = batches.find(o => o.name === 'contact')!
    expect(contact.count).toBeGreaterThan(100)
    expect(contact.count).toBeLessThan(contact.instanceMatrix.count)
    const m = new THREE.Matrix4(), position = new THREE.Vector3(), rotation = new THREE.Quaternion(), scale = new THREE.Vector3()
    const color = new THREE.Color()
    for (let i = 0; i < contact.count; i++) {
      contact.getMatrixAt(i, m)
      m.decompose(position, rotation, scale)
      contact.getColorAt(i, color)
      expect(color.r).toBeGreaterThan(0)
      expect(color.r).toBeLessThanOrEqual(1)
      // Within the contact range, on the ground surface and facing up the slope normal.
      expect(Math.hypot(position.x - at.x, position.z - at.z)).toBeLessThan(140)
      expect(Math.abs(position.y - field.surfaceAt(position.x, position.z) - 0.04)).toBeLessThan(0.01)
      expect(new THREE.Vector3(0, 1, 0).applyQuaternion(rotation).y).toBeGreaterThan(0.5)
    }
    forest.dispose()
  })

  it('preserves the ordering of village, woods and open upper traverse', () => {
    function coverAt(distanceM: number) {
      const centre = new THREE.Vector3()
      path.sample(distanceM, centre, new THREE.Vector3())
      let forest = 0, built = 0, count = 0
      for (let x = -240; x <= 240; x += 24) for (let z = -240; z <= 240; z += 24) {
        if (Math.hypot(x, z) > 240) continue
        forest += map.forest(centre.x + x, centre.z + z)
        built += map.built(centre.x + x, centre.z + z)
        count++
      }
      return { forest: forest / count, built: built / count }
    }
    expect(coverAt(180).built).toBeGreaterThan(0.45)
    expect(coverAt(8100).forest).toBeGreaterThan(0.75)
    expect(coverAt(16140).forest).toBeGreaterThan(0.65)
    expect(coverAt(22140).forest).toBeLessThan(0.02)
  })

  it('keeps the terrain triangles under the asphalt across the entire route', () => {
    const pos = new THREE.Vector3(), tan = new THREE.Vector3()
    let worst = -Infinity, where = 0
    for (let d = 0; d < path.length; d += 1.25) {
      path.sample(d, pos, tan)
      const length = Math.hypot(tan.x, tan.z)
      for (const off of [-3.5, 0, 3.5]) {
        const h = field.surfaceAt(pos.x - tan.z * off / length, pos.z + tan.x * off / length)
        if (h - pos.y > worst) {
          worst = h - pos.y
          where = d
        }
      }
    }
    expect(worst, 'height over road at ' + where).toBeLessThan(0)
  }, 20000)

  it('blends distant terrain over the drawn skyline without exposing the page behind the canvas', () => {
    const terrain = new TerrainMesh(field)
    terrain.update(0, 0, Infinity)
    const tiles = terrain.group.children as THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>[]
    const material = tiles[0].material
    expect(material.alphaToCoverage).toBe(false)
    expect(material.transparent).toBe(false)
    expect(material.blending).toBe(THREE.CustomBlending)
    expect(material.blendSrcAlpha).toBe(THREE.OneFactor)
    expect(material.blendDstAlpha).toBe(THREE.OneMinusSrcAlphaFactor)
    const shader = { ...THREE.ShaderLib.lambert, uniforms: {} } as THREE.WebGLProgramParametersWithUniforms
    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer)
    expect(shader.fragmentShader).toContain('gl_FragColor.a = coverage')
    expect(shader.fragmentShader).not.toContain('float dither')
    for (const x of [0, 310]) {
      terrain.update(x, 0, 0)
      let early = 0, late = 0
      for (const tile of tiles) {
        tile.geometry.computeBoundingBox()
        const { min, max } = tile.geometry.boundingBox!
        const end = Math.hypot(Math.max(Math.abs(min.x - x), Math.abs(max.x - x)), Math.max(Math.abs(min.z), Math.abs(max.z)))
        if (end > 650) {
          expect(tile.renderOrder).toBeGreaterThan(20)
          late++
        } else if (end < 400) {
          expect(tile.renderOrder).toBeLessThan(10)
          early++
        }
      }
      expect(early * late).toBeGreaterThan(0)
    }
    terrain.dispose()
  })

  it('joins terrain tiles with the same height, shading and texture coordinates', () => {
    const terrain = new TerrainMesh(field)
    terrain.update(0, 0, Infinity)
    const edges = new Map<string, number[]>()
    let pairs = 0
    for (const tile of terrain.group.children) {
      const { position, normal, color, uv } = (tile as THREE.Mesh).geometry.attributes
      const size = Math.sqrt(position.count)
      for (let k = 0; k < position.count; k++) {
        if (k >= size && k < position.count - size && k % size !== 0 && k % size !== size - 1) continue
        const key = position.getX(k) + ',' + position.getZ(k)
        const values = [position.getY(k), normal.getX(k), normal.getY(k), normal.getZ(k),
          color.getX(k), color.getY(k), color.getZ(k), uv.getX(k), uv.getY(k)]
        if (edges.has(key)) {
          expect(values, key).toEqual(edges.get(key))
          pairs++
        } else edges.set(key, values)
      }
    }
    expect(pairs).toBeGreaterThan(1000)
    terrain.dispose()
  })

  it('sets the glass behind the wall and keeps the dormers above the roof plane', () => {
    const flat = Object.assign(Object.create(field) as TerrainField, {
      surfaceAt: () => 0, distanceToRoad: () => 30, distanceToEdge: () => 25,
      landscape: Object.assign(Object.create(map), { water: () => 0 }),
    })
    const ring = [{ x: -9, z: -6 }, { x: 9, z: -6 }, { x: 9, z: 6 }, { x: -9, z: 6 }]
    const built = buildBuildings([{ ring, tag: 'house', levels: 2, roof: 'gabled', heightM: 0, seed: 952, lat: 0, lon: 0 }], flat, 'alpine')
    const mesh = built.group.children[0] as THREE.Mesh
    const { position, uv } = mesh.geometry.attributes
    let panes = 0, dormers = 0
    for (let i = 0; i < position.count; i += 3) {
      if (uv.getY(i) >= 0.95) continue
      const y = position.getY(i), z = position.getZ(i)
      if (y > 6.1 && Math.abs(z) > 5) dormers++
      if (y > 2.2 || z < 5.8) continue
      // A ray to each pane must reach the glass without hitting a solid facade first.
      const x = (position.getX(i) + position.getX(i + 1) + position.getX(i + 2)) / 3
      const ray = new THREE.Raycaster(new THREE.Vector3(x, 1.5, 8), new THREE.Vector3(0, 0, -1))
      const [hit] = ray.intersectObject(mesh)
      expect(hit.point.z).toBeCloseTo(5.84, 2)
      panes++
    }
    expect(panes).toBeGreaterThan(0)
    expect(dormers).toBe(4 * 2)
    disposeBuildings(built.group)
  })

  it('retains the mapped settlement after checking road and slope clearance', () => {
    const mid = raw[Math.floor(raw.length / 2)]
    const footprints = decodeBuildings(buildings, raw)
    const built = buildBuildings(footprints, field, regionAt(mid.lat, mid.lon))
    expect(built.count).toBeGreaterThan(footprints.length * 0.7)
    // Mapped settlements are dressed: every vertex carries a surface pattern,
    // and some walls get plaster, stone plinths, timber, roofs and balconies.
    const patterns = new Set<number>()
    for (const child of built.group.children) {
      const surface = (child as THREE.Mesh).geometry.getAttribute('surface')
      expect(surface).toBeDefined()
      for (let i = 0; i < surface.count; i++) patterns.add(surface.getZ(i))
    }
    for (const pattern of [1, 2, 3, 6, 7, 8, 11]) expect(patterns).toContain(pattern)
    expect(patterns.has(4) || patterns.has(5)).toBe(true)
    disposeBuildings(built.group)
  }, 20000)

  it('separates painted trim, panes and doors from the wall without moving their shadow geometry', () => {
    const mid = raw[Math.floor(raw.length / 2)]
    const built = buildBuildings(decodeBuildings(buildings, raw), field, regionAt(mid.lat, mid.lon))
    const levels = new Set<number>()
    for (const child of built.group.children) {
      const { uv, facadeLayer, position } = (child as THREE.Mesh).geometry.attributes
      expect(facadeLayer.count).toBe(position.count)
      for (let i = 0; i < facadeLayer.count; i++) {
        const layer = facadeLayer.getX(i)
        levels.add(layer)
        if (uv.getY(i) < .95 && layer !== (uv.getX(i) < .75 ? 2 : 3)) {
          throw Error('Opening at wrong depth')
        }
        if (i % 3 && facadeLayer.getX(i - 1) !== layer) throw Error('Split depth within a triangle')
      }
    }
    expect(levels).toEqual(new Set([0, 1, 2, 3]))
    const shader = { ...THREE.ShaderLib.lambert, uniforms: {} } as THREE.WebGLProgramParametersWithUniforms
    const mat = (built.group.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>).material
    mat.onBeforeCompile(shader, {} as THREE.WebGLRenderer)
    expect(shader.vertexShader).toContain('gl_Position.z -= facadeLayer * gl_Position.w')
    disposeBuildings(built.group)
  }, 20000)

  it('paves and reserves the mapped summit approaches', () => {
    const project = routeProjection(raw)
    const walks = map.scenery!.accessWalks!.map(walk => ({ width: walk.width,
      points: walk.points.map(([lat, lon]) => { const p = project(lat, lon); return { x: p.x, z: -p.z } }) }))
    const mid = raw[Math.floor(raw.length / 2)]
    const built = buildBuildings(decodeBuildings(buildings, raw), field, regionAt(mid.lat, mid.lon), undefined, walks)
    const [a, b] = walks[0].points
    expect(built.walks!.blocked((a.x + b.x) / 2, (a.z + b.z) / 2)).toBe(true)
    disposeBuildings(built.group)
  }, 20000)

  it('fences gardens beside the houses, clear of the road, the houses and each other', () => {
    const mid = raw[Math.floor(raw.length / 2)]
    const built = buildBuildings(decodeBuildings(buildings, raw), field, regionAt(mid.lat, mid.lon))
    const { gardens } = built
    expect(gardens.length).toBeGreaterThan(40)
    let trees = 0, hedges = 0, beds = 0
    for (const g of gardens) {
      const [A, B, C, D] = g.ring
      // Points a little inside the plot, away from its own house's wall.
      for (const [s, t] of [[0.05, 0.2], [0.95, 0.2], [0.05, 0.95], [0.95, 0.95], [0.5, 0.6]]) {
        const x = A.x + (B.x - A.x) * s + (D.x - A.x) * t, z = A.z + (B.z - A.z) * s + (D.z - A.z) * t
        expect(field.distanceToRoad(x, z, 20)).toBeGreaterThan(ROAD_HALF_WIDTH + 2)
        expect(built.index.blocked(x, z)).toBe(false)
        expect(gardens.filter((o) => o !== g && insideRing(o.ring, x, z))).toHaveLength(0)
      }
      expect(Math.hypot(C.x - B.x, C.z - B.z)).toBeGreaterThan(4)
      for (const tree of g.trees) expect(insideRing(g.ring, tree.x, tree.z)).toBe(true)
      expect(g.boundaries.some((b) => b.gate !== undefined)).toBe(true)
      trees += g.trees.length
      hedges += g.hedge.length
      beds += g.beds.length
    }
    expect(trees).toBeGreaterThan(gardens.length)
    expect(hedges).toBeGreaterThan(0)
    expect(beds).toBeGreaterThan(0)
    // Fences and vegetable beds are drawn with the houses' fine dressing.
    const fine = built.group.children.filter((c) => c.userData.radius)
    const soil = fine.some((c) => {
      const surface = (c as THREE.Mesh).geometry.getAttribute('surface')
      for (let i = 0; i < surface.count; i++) if (surface.getZ(i) === 9) return true
      return false
    })
    expect(soil).toBe(true)

    // The forest plants the fruit trees and hedges where the gardens put them.
    const forest = new Forest(points, field, map, new Wind())
    const planted = gardens.flatMap((g) => [
      ...g.trees.map((t) => ({ ...t, kind: 'broadleaf' as const })),
      ...g.hedge.map((h) => ({ ...h, kind: 'scrub' as const })),
    ])
    forest.setBuildings((x, z, m) => built.index.blocked(x, z, m), planted)
    const camera = new THREE.PerspectiveCamera()
    const at = new THREE.Vector3(), tangent = new THREE.Vector3()
    path.sample(150, at, tangent)
    camera.lookAt(tangent)
    forest.update(150, camera)
    const shown: [number, number][] = []
    for (const name of ['broadleaf', 'scrub']) {
      const mesh = forest.group.getObjectByName(name) as THREE.InstancedMesh
      const m = new THREE.Matrix4()
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m)
        shown.push([m.elements[12], m.elements[14]])
      }
    }
    const near = planted.filter((p) => Math.hypot(p.x - at.x, p.z - at.z) < 90)
    expect(near.length).toBeGreaterThan(5)
    for (const p of near) expect(shown.some(([x, z]) => Math.hypot(x - p.x, z - p.z) < 0.01)).toBe(true)
    forest.dispose()
    disposeBuildings(built.group)
  }, 20000)

  it('keeps all branch and trunk batches registered with their shadow crowns while approaching', () => {
    const forest = new Forest(points, field, map, new Wind())
    const camera = new THREE.PerspectiveCamera()
    const at = new THREE.Vector3(), tangent = new THREE.Vector3()
    const batch = (name: string) => forest.group.getObjectByName(name) as THREE.InstancedMesh
    const seen = new Set<string>()
    for (const distance of [7650, 7700, 8000, 8050, 8100]) {
      path.sample(distance, at, tangent)
      camera.lookAt(tangent)
      forest.update(distance, camera, 0)
      for (const kind of ['spruce', 'larch', 'broadleaf']) {
        const crown = batch(kind), wood = batch(kind + '-frame'), foliage = batch(kind + '-near')
        const roots = new Set<string>()
        const m = new THREE.Matrix4()
        for (let i = 0; i < crown.count; i++) {
          crown.getMatrixAt(i, m)
          roots.add(m.elements.join(','))
        }
        expect(wood.count).toBe(foliage.count)
        for (let i = 0; i < wood.count; i++) {
          wood.getMatrixAt(i, m)
          const key = m.elements.join(',')
          foliage.getMatrixAt(i, m)
          expect(m.elements.join(',')).toBe(key)
          expect(roots.has(key)).toBe(true)
          seen.add(kind)
        }
      }
    }
    expect(seen.size).toBe(3)
    forest.dispose()
  })

  it('keeps individual tree geometry and scale across the former 74–110 m switch', () => {
    const forest = new Forest(points, field, map, new Wind())
    const camera = new THREE.PerspectiveCamera()
    const at = new THREE.Vector3(), tangent = new THREE.Vector3()
    function trees(d: number) {
      path.sample(d, at, tangent)
      camera.lookAt(tangent)
      forest.update(d, camera)
      const visible = new Map<string, { geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, range: number }>()
      for (const child of forest.group.children) {
        const mesh = child as THREE.InstancedMesh
        // All three layers now use MeshBasicMaterial. Track the persistent
        // crown by name so a nearby spray cannot overwrite the same root.
        if (!['spruce', 'larch', 'broadleaf'].includes(mesh.name)) continue
        for (let i = 0; i < mesh.count; i++) {
          const matrix = new THREE.Matrix4()
          mesh.getMatrixAt(i, matrix)
          const x = matrix.elements[12], z = matrix.elements[14]
          const range = Math.hypot(x - at.x, z - at.z)
          if (range < 150) visible.set(x + ',' + z, { geometry: mesh.geometry, matrix, range })
        }
      }
      return visible
    }
    const far = trees(8000), near = trees(8100)
    let crossings = 0
    for (const [id, tree] of near) {
      const previous = far.get(id)
      if (!previous || previous.range <= 110 || tree.range >= 74) continue
      expect(tree.geometry).toBe(previous.geometry)
      expect(tree.matrix.equals(previous.matrix)).toBe(true)
      crossings++
    }
    expect(crossings).toBeGreaterThan(10)
    forest.dispose()
  })

  it('adds newly generated distant trees without waiting for the whole queue or rider movement', () => {
    const forest = new Forest(points, field, map, new Wind())
    const camera = new THREE.PerspectiveCamera()
    forest.update(8100, camera, 0)
    const count = () => forest.group.children
      .filter(o => ['spruce', 'larch', 'broadleaf'].includes(o.name))
      .reduce((n, o) => n + (o as THREE.InstancedMesh).count, 0)
    const before = count()
    let now = 0
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now += 0.1)
    try {
      forest.update(8100, camera, 1)
      expect(count()).toBeGreaterThan(before)
    } finally {
      clock.mockRestore()
      forest.dispose()
    }
  })

  it('preloads terrain beyond the visible edge with room for forward travel', () => {
    const terrain = new TerrainMesh(field)
    const at = new THREE.Vector3(), tangent = new THREE.Vector3()
    path.sample(8100, at, tangent)
    terrain.update(at.x, at.z, Infinity)
    const centres = terrain.group.children.map(o => {
      const mesh = o as THREE.Mesh
      mesh.geometry.computeBoundingBox()
      return mesh.geometry.boundingBox!.getCenter(new THREE.Vector3())
    })
    // Any 200 m tile touching the 900 m transition must already exist,
    // even after 80 m of travel in any direction before streaming catches up.
    for (let dx = -1000; dx <= 1000; dx += 200) for (let dz = -1000; dz <= 1000; dz += 200) {
      const x = (Math.floor(at.x / 200) + Math.round(dx / 200) + 0.5) * 200
      const z = (Math.floor(at.z / 200) + Math.round(dz / 200) + 0.5) * 200
      if (Math.hypot(x - at.x, z - at.z) > 900 + Math.SQRT2 * 100 + 80) continue
      expect(centres.some(c => c.x === x && c.z === z)).toBe(true)
    }
    terrain.dispose()
  })

  it('recreates identical trees after streaming out and returning', () => {
    // Infinity: every cell in range, not just what fits in one frame's slice.
    const forest = new Forest(points, field, map, new Wind())
    const camera = new THREE.PerspectiveCamera()
    const sample = (d: number) => {
      forest.update(d, camera, Infinity)
      return forest.group.children.map(o => {
        const mesh = o as THREE.InstancedMesh
        return [mesh.count, ...mesh.instanceMatrix.array.slice(0, Math.min(64, mesh.count * 16))]
      })
    }
    const before = sample(8100)
    expect(before[0][0]).toBeGreaterThan(30)
    expect(sample(22140)[0][0]).toBe(0)
    expect(sample(8100)).toEqual(before)
    // Accelerated cache and instance stress. This exercises the placement code,
    // not the render loop, at 100 m intervals over two complete climbs.
    const counts: number[][] = []
    for (let lap = 0; lap < 2; lap++) {
      const series: number[] = []
      for (let d = 0; d < path.length; d += 100) {
        forest.update(d, camera, Infinity)
        for (const o of forest.group.children) {
          const mesh = o as THREE.InstancedMesh
          if (mesh.count >= mesh.instanceMatrix.count) throw Error('Instance budget exhausted at ' + d)
          series.push(mesh.count)
        }
      }
      counts.push(series)
    }
    expect(counts[1]).toEqual(counts[0])
    forest.dispose()
  }, 60000)
})

describe('flagship rendering on the rounded route', () => {
  it('uses physical offsets at four widths and identical paint and UVs on both sides of a chunk join', () => {
    const points = path.densify(ROAD_STEP_M).slice(0, 255)
    const widths = [3, 4.5, 7, 9]
    const width = vi.spyOn(map, 'roadHalfWidth').mockImplementation(d =>
      widths[Math.min(3, Math.floor(d / 100))] / 2)
    const scenery = map.scenery!
    try {
      map.scenery = { ...scenery, roads: [{ ...scenery.roads[0], kind: 'circuit', paint: 'edge' }] }
      const road = buildRoadMesh(points, [], 1, field)
      const [a, b] = road.children.map(group => (group.children[0] as THREE.Mesh).geometry.attributes)
      for (const i of [0, 45, 85, 130, 200]) {
        const d = points[i].distanceFromStartM
        const half = map.roadHalfWidth(d)
        const k = i * 3
        expect(a.marking.getX(k)).toBe(-half)
        expect(a.marking.getX(k + 1)).toBe(0)
        expect(a.marking.getX(k + 2)).toBe(half)
        expect(a.marking.getY(k)).toBe(half)
        expect(a.marking.getZ(k)).toBe(1)
        expect(a.marking.getW(k)).toBe(0)
        expect(a.uv.getY(k) * 8).toBeCloseTo(d)
        expect((a.uv.getX(k + 2) - a.uv.getX(k)) * 7).toBeCloseTo(half * 2)
      }
      for (const key of ['uv', 'position', 'marking']) {
        const count = 3 * a[key].itemSize
        expect(a[key].array.slice(-count)).toEqual(b[key].array.slice(0, count))
      }
      map.scenery = undefined
      const ordinary = buildRoadMesh(points, [], 1, field)
      expect((ordinary.children[0].children[0] as THREE.Mesh).geometry.attributes.marking).toBeUndefined()
    } finally { map.scenery = scenery; width.mockRestore() }
  })

  it('streams identical placements after a seek, with clearance on every leg and no duplicate planting', () => {
    const furniture = new RouteFurniture(path, field, raw, [], [])
    const rider = new THREE.Vector3()
    const snapshot = (d: number) => {
      path.sample(d, rider, new THREE.Vector3())
      furniture.update(rider.x, rider.z, Infinity)
      const locations: string[] = []
      const matrix = new THREE.Matrix4()
      for (const mesh of furniture.group.children as THREE.InstancedMesh[]) {
        for (let i = 0; i < mesh.count; i++) {
          mesh.getMatrixAt(i, matrix)
          const [x, , z] = matrix.elements.slice(12)
          expect(field.distanceToEdge(x, z, 14)).toBeGreaterThan(1.19)
          locations.push(matrix.elements.join(','))
        }
      }
      return locations.sort()
    }
    furniture.build(() => false)
    const first = snapshot(8100)
    const hedges = furniture.hedge.length
    expect(first.length).toBeGreaterThan(50)
    expect(hedges).toBeGreaterThan(0)
    expect(snapshot(22140).length).toBeGreaterThan(0)
    expect(snapshot(8100)).toEqual(first)
    furniture.build(() => false)
    expect(furniture.hedge).toHaveLength(hedges)
    expect(snapshot(8100)).toEqual(first)
    furniture.build(() => true)
    expect(snapshot(8100)).toEqual([])
    furniture.dispose()
    expect(furniture.group.children).toHaveLength(0)
  })
})

describe('Stelvio second pass', () => {
  it('reuses grid vertices while distinguishing distant and negative cells in the same cache slot', () => {
    const fresh = new TerrainField(path.densify(5, 100), map)
    const calls = vi.spyOn(fresh, 'heightAt')
    const sample = (x: number, z: number) => {
      const expected = field.heightAt(x, z)
      expect(fresh.surfaceAt(x, z)).toBeCloseTo(expected, 9)
    }
    sample(-5, -5)
    sample(-5, -5)
    expect(calls).toHaveBeenCalledTimes(3)
    sample(1275, 1275)
    sample(-5, -5)
    expect(calls).toHaveBeenCalledTimes(9)
  })

  it('shares distant crown materials, excludes them from shadows and releases the atlas once', () => {
    const previous = map.firViews
    map.firViews = {} as HTMLImageElement
    try {
      const forest = new Forest(points, field, map, new Wind())
      const near = forest.group.getObjectByName('spruce') as THREE.InstancedMesh
      const far = forest.group.getObjectByName('spruce-distant') as THREE.InstancedMesh
      expect(near.material).toBe(far.material)
      expect(far.castShadow).toBe(false)
      const mat = near.material as THREE.MeshBasicMaterial
      mat.map = new THREE.Texture()
      const dispose = vi.spyOn(mat, 'dispose'), disposeMap = vi.spyOn(mat.map, 'dispose')
      forest.dispose()
      expect(dispose).toHaveBeenCalledTimes(1)
      expect(disposeMap).toHaveBeenCalledTimes(1)
    } finally { map.firViews = previous }
  })

  it('keeps the shelf vertices out of the carriageway on the high pass', () => {
    const forest = new Forest(points, field, map, new Wind())
    const shelf = forest.group.getObjectByName('outcrop') as THREE.InstancedMesh
    const position = shelf.geometry.attributes.position
    let min = Infinity, peak = 0
    const m = new THREE.Matrix4(), p = new THREE.Vector3()
    for (const d of [19700, 22140, 23000]) {
      forest.update(d, new THREE.PerspectiveCamera(), 0)
      peak = Math.max(peak, shelf.count)
      for (let i = 0; i < shelf.count; i++) {
        shelf.getMatrixAt(i, m)
        for (let j = 0; j < position.count; j++) {
          p.fromBufferAttribute(position, j).applyMatrix4(m)
          min = Math.min(min, field.distanceToEdge(p.x, p.z, 20))
        }
      }
    }
    forest.dispose()
    expect(peak).toBeGreaterThan(0)
    expect(min).toBeGreaterThan(5)
  })
})
