import { racingLine, tyreWear } from './trackWear'
import { RockCut } from './RockCut'
import { onDeck } from './venues/layout'
import * as THREE from 'three'
import type { TerrainField } from './TerrainMesh'
import { groundGrain, passAsphalt, shoulder } from './surfaceTextures'
import { roadSection, transferRoute } from './environment/Scenery'
import { filterSetts, settTextures } from './setts'
import { rng, valueNoise } from './noise'
import type { RoutePoint } from '../route/RouteBuilder'
import type { Surface, SurfaceRun } from '../route/RouteStore'

export const ROAD_HALF_WIDTH = 3.5 // 7 m road
const VERGE_WIDTH = 1
const TEXTURE_LENGTH_M = 8 // one dash cycle of the centre line

/** Tileable tarmac with edge lines and a dashed centre line, drawn on a canvas (no assets). */
function tarmacTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 512
  const g = c.getContext('2d')!
  g.fillStyle = '#4a4c50'
  g.fillRect(0, 0, 256, 512)
  for (let i = 0; i < 9000; i++) {
    const v = 60 + Math.floor(Math.random() * 40)
    g.fillStyle = `rgb(${v},${v},${v + 3})`
    g.fillRect(Math.random() * 256, Math.random() * 512, 1.5, 1.5)
  }
  g.fillStyle = '#e8e8e0'
  g.fillRect(8, 0, 6, 512) // edge lines
  g.fillRect(242, 0, 6, 512)
  g.fillRect(125, 0, 6, 256) // dash: half of the 8 m cycle
  return roadTexture(c)
}

function roadTexture(c: HTMLCanvasElement, color = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  if (color) tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/**
 * Flemish cobbles (setts): rows of grey-brown stones across the road, joints full of dirt,
 * no road markings. Returns the colour map and a matching bump map (stones domed, joints low).
 * One tile is the road's 7 m width by TEXTURE_LENGTH_M, with 50 rows of ~16 cm setts.
 */
function cobbleTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const W = 512
  const H = 1024
  const ROWS = 50
  const pxPerM = W / (2 * ROAD_HALF_WIDTH)
  const rowH = H / ROWS
  const c = document.createElement('canvas')
  const b = document.createElement('canvas')
  c.width = b.width = W
  c.height = b.height = H
  const g = c.getContext('2d')!
  const h = b.getContext('2d')!
  g.fillStyle = '#3b3630' // joints
  g.fillRect(0, 0, W, H)
  h.fillStyle = '#000'
  h.fillRect(0, 0, W, H)
  for (let row = 0; row < ROWS; row++) {
    const y = row * rowH
    let x = -Math.random() * 0.2 * pxPerM // stagger the joints row to row
    while (x < W) {
      const w = (0.16 + Math.random() * 0.12) * pxPerM
      const gap = 1.5
      const tone = 92 + Math.random() * 40
      const warm = Math.random() * 10
      g.fillStyle = `rgb(${tone + warm},${tone + warm * 0.6},${tone - 4})`
      g.beginPath()
      g.roundRect(x + gap, y + gap, w - 2 * gap, rowH - 2 * gap, 3)
      g.fill()
      g.fillStyle = 'rgba(255,255,255,0.07)' // worn, polished top
      g.fillRect(x + w * 0.25, y + rowH * 0.3, w * 0.5, rowH * 0.35)
      h.fillStyle = '#8a8a8a'
      h.beginPath()
      h.roundRect(x + gap, y + gap, w - 2 * gap, rowH - 2 * gap, 3)
      h.fill()
      h.fillStyle = '#d0d0d0'
      h.beginPath()
      h.roundRect(x + w * 0.2, y + rowH * 0.25, w * 0.6, rowH * 0.5, 3)
      h.fill()
      x += w
    }
  }
  return { map: roadTexture(c), bump: roadTexture(b, false) }
}

/** Concrete slabs: pale grey, a joint across every 4 m and one down the middle, no markings. */
function concreteTexture(regional: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 512
  const g = c.getContext('2d')!
  g.fillStyle = '#9a9890'
  g.fillRect(0, 0, 256, 512)
  const random = regional ? rng(919) : Math.random
  for (let i = 0; i < 7000; i++) {
    const v = 135 + Math.floor(random() * 35)
    g.fillStyle = `rgb(${v},${v},${v - 6})`
    g.fillRect(random() * 256, random() * 512, 1.5, 1.5)
  }
  g.fillStyle = '#5c5a55'
  g.fillRect(0, 0, 256, 2) // joints: half of the 8 m texture cycle apart
  g.fillRect(0, 256, 256, 2)
  g.fillStyle = '#7d7b75' // the joint down the middle is a fainter saw cut
  g.fillRect(127.5, 0, 1, 512)
  if (!regional) return roadTexture(c)
  // Dust accumulates at slab boundaries and abrasion exposes aggregate.
  const pixels = g.getImageData(0,0,256,512)
  for (let y = 0; y < 512; y++) for (let x = 0; x < 256; x++) {
    const stain = valueNoise(x/34, y/48, 37) * 11 + valueNoise(x/6, y/9, 73) * 8
    const joint = Math.min(y % 256, 256 - y % 256)
    const tone = stain + (random() - .5) * 24 - 18 * Math.max(0, 1 - joint / 11)
    for (let i = 0; i < 3; i++) pixels.data[(256*y+x)*4+i] += tone
  }
  g.putImageData(pixels,0,0)
  return roadTexture(c)
}

const SURFACES: Surface[] = ['asphalt', 'cobbles', 'concrete']

/** The surface at distance `d` along the route (asphalt outside the given runs). */
export function surfaceAt(runs: SurfaceRun[], d: number): Surface {
  return runs.find((r) => d >= r.fromM && d < r.toM)?.surface ?? 'asphalt'
}

/**
 * Procedural road ribbon along the route, built once on route load. Per route point we
 * offset left/right along the horizontal normal. The scene passes the smooth path sampled
 * every 2.5 m, so every point is used (sampling coarser would make corners polygonal).
 */
const CHUNK_POINTS = 200 // ~500 m per chunk at 2.5 m spacing

/**
 * The road is split into ~500 m chunks so the scene can hide the parts beyond the streamed
 * terrain (otherwise distant switchbacks float, fogged, against the sky).
 */
export function buildRoadMesh(points: RoutePoint[], surfaces: SurfaceRun[] = [], stride = 1, field?: TerrainField): THREE.Group {
  const pts = points.filter((_, i) => i % stride === 0 || i === points.length - 1)
  // Polygon offset keeps the road on top of terrain that comes close to it.
  const surfaceMat = (params: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({
    metalness: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...params,
  })
  // In SURFACES order; a texture is only drawn when the route has that surface.
  const used = new Set(surfaces.map((r) => r.surface))
  const scenery = field?.landscape?.scenery
  const regional = used.has('cobbles') && scenery?.features.setts && transferRoute(scenery.id)
    ? settTextures(scenery.id) : undefined
  const cobbles = regional ?? (used.has('cobbles') ? cobbleTextures() : null)
  // The pass asphalt tile spans 32 m; the cobble and concrete tiles keep TEXTURE_LENGTH_M.
  const custom = !!field?.landscape?.metricRoad
  const asphalt = field ? passAsphalt(custom) : null
  asphalt?.repeat.set(1, TEXTURE_LENGTH_M / 32)
  const roadMat = [
    asphalt
      ? new THREE.MeshLambertMaterial({ map: asphalt, vertexColors: true, side: THREE.DoubleSide })
      : surfaceMat({ map: tarmacTexture(), roughness: 0.92 }),
    surfaceMat(cobbles ? { map: cobbles.map, bumpMap: cobbles.bump, bumpScale: regional?.bumpScale ?? 3, roughness: 0.8 } : {}),
    surfaceMat(used.has('concrete') ? { map: concreteTexture(!!field?.landscape?.region), roughness: 0.95 } : {}),
  ]
  if (custom) metricPaint(roadMat[0], field?.landscape?.asphalt, field?.landscape?.karst)
  if (regional) filterSetts(roadMat[1], regional.weathering)
  const vergeMat = new THREE.MeshLambertMaterial({
    color: custom ? 0xb9ac94 : field ? 0xffffff : 0x8b8a6a, map: field ? shoulder() : null, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  })
  if (field?.landscape?.scenery?.features.verge) alpineShoulder(vergeMat)
  if (field?.landscape?.scenery?.features.circuit) {
    tyreWear(roadMat[0])
    if (used.has('concrete')) tyreWear(roadMat[2])
    vergeMat.customProgramCacheKey = () => 'circuit-turf'
    vergeMat.onBeforeCompile = shader => {
      shader.vertexShader = 'attribute float turf; varying float vTurf;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvTurf = turf;')
      shader.fragmentShader = 'varying float vTurf;\n' +
        shader.fragmentShader.replace('#include <color_fragment>', `
          #include <color_fragment>
          float cut = 0.97 + 0.055 * sin(vMapUv.y * 3.14159);
          cut *= 1.0 - 0.29 * smoothstep(.73, .93, vMapUv.x);
          cut *= .94 + .06 * sin(1.7 * vMapUv.y + .24 * sin(vMapUv.y * 3.9));
          vec3 grass = vec3(.126, .175, .058) * (0.66 + 2.3 * diffuseColor.g) * cut;
          diffuseColor.rgb = mix(diffuseColor.rgb, grass, vTurf * smoothstep(0., .1, vMapUv.x));`)
    }
  }
  // Earth and rock where the ground falls away beside the shoulder, tiled in metres.
  const map = field?.landscape
  const bankMat = field && new THREE.MeshLambertMaterial({
    map: groundGrain(), side: THREE.DoubleSide,
    color: map?.style.architecture === 'lowlands' ? map.meadowColour.clone().multiplyScalar(0.92) : map?.rockColour.clone().multiplyScalar(1.12) ?? 0x8a8378,
  })
  const cliff = map?.cliff
  const cutMat = cliff && new THREE.MeshLambertMaterial({
    map: cliff.clone(), side: THREE.DoubleSide, vertexColors: true, flatShading: true,
  })
  const group = new THREE.Group()
  for (let start = 0; start < pts.length - 1; start += CHUNK_POINTS) {
    const chunk = buildChunk(pts, start, Math.min(pts.length - 1, start + CHUNK_POINTS), surfaces, roadMat, vergeMat, field, bankMat, cutMat)
    const mid = pts[Math.min(pts.length - 1, start + CHUNK_POINTS / 2)]
    chunk.userData.center = new THREE.Vector3(mid.x, mid.elevationM, -mid.z)
    group.add(chunk)
  }
  if (regional) {
    group.userData.settChunks = group.children.filter(chunk =>
      (chunk.children[0] as THREE.Mesh).geometry.groups.some(g => g.materialIndex === SURFACES.indexOf('cobbles'))).length
  }
  return group
}

function buildChunk(
  all: RoutePoint[], from: number, to: number, surfaces: SurfaceRun[], roadMat: THREE.Material[], vergeMat: THREE.Material, field?: TerrainField,
  bankMat?: THREE.Material, cutMat?: THREE.Material,
): THREE.Group {
  const pts = all.slice(from, to + 1)
  const n = pts.length
  const cutFace = field && cutMat && new RockCut(field, cutMat)
  const style = field?.landscape?.scenery
  // Split the ribbon at the preset metres, even for a run shorter than one
  // mesh step. Interpolate the existing cross-sections below so a cut can't
  // rotate an adjacent row, move the shoulder or change chunk boundaries.
  const cuts = style?.features.setts ? [...new Set(surfaces.flatMap(s => [s.fromM, s.toM]))]
    .filter(d => d > pts[0].distanceFromStartM && d < pts[n - 1].distanceFromStartM &&
      !pts.some(p => p.distanceFromStartM === d)).sort((a,b) => a - b) : []
  // A vertex on the centre line keeps the dashes from zigzagging across tight turns.
  const columns = field ? 3 : 2
  const vertices = (n + cuts.length) * columns
  const road = new Float32Array(vertices * 3)
  const paint = field?.landscape?.metricRoad && new Float32Array(vertices * 4)
  const roadUv = new Float32Array(vertices * 2)
  const verge = new Float32Array(n * 4 * 3)
  const turf = style?.features.circuit && new Float32Array(n * 4)
  const wheels = turf && new Float32Array(vertices * 3)
  const vergeMix = style?.features.verge && new Float32Array(n * 4 * 2)
  const tint = field && new Float32Array(vertices * 3)
  const gravel = field && new Float32Array(n * 8)
  // Per row: top and foot of the bank on the left, then on the right.
  const bank = field && new Float32Array(n * 4 * 3)
  const bankUv = field && new Float32Array(n * 4 * 2)

  const surfaceRow = (i: number, distanceM: number, half: number) => {
    const v = distanceM / TEXTURE_LENGTH_M
    // Narrow lanes keep the texture scale: they show the middle of the 7 m tile.
    const section = style?.features.road ? roadSection(style, Math.max(0, distanceM)) : undefined
    // Finish the paint inside the wider road before reaching an unmarked lane.
    const strength = section?.kind === 'public' ? THREE.MathUtils.smoothstep(half, 2.65, 3) : 1
    for (let j = 0; j < columns; j++) {
      const k = i * columns + j
      const u = j / (columns - 1)
      roadUv.set([0.5 + (u - 0.5) * half / ROAD_HALF_WIDTH, v], k * 2)
      if (paint) {
        // Presets without surveyed sections keep the original centred dash.
        // Narrow lanes only show edge lines where the full width permits them.
        const lines = section?.paint ?? 'dashed'
        const edge = section ? strength : THREE.MathUtils.smoothstep(half, 3.1, 3.4)
        paint.set([(2 * u - 1) * half, half, lines === 'none' ? 0 : edge, lines === 'dashed' ? strength : 0], 4 * k)
      }
      if (tint) {
        const tone = (section?.kind === 'circuit' ? 0.72 : 1) + (paint ? 0.2 : 0.13) * valueNoise(distanceM / 14, u, 7)
        tint.fill(tone, 3 * k, 3 * k + 3)
      }
    }
    return section
  }

  for (let i = 0; i < n; i++) {
    // Neighbours from the full route, so chunk seams line up exactly.
    const prev = all[Math.max(0, from + i - 1)]
    const next = all[Math.min(all.length - 1, from + i + 1)]
    let tx = next.x - prev.x
    let tz = -(next.z - prev.z)
    const len = Math.hypot(tx, tz) || 1
    tx /= len
    tz /= len
    // Right-hand normal in three.js xz (forward = (tx, tz)).
    const nx = -tz
    const nz = tx
    const p = pts[i]
    const px = p.x
    const pz = -p.z
    const y = p.elevationM + 0.02

    const set = (arr: Float32Array, k: number, off: number, yy: number) => {
      arr[k * 3] = px + nx * off
      arr[k * 3 + 1] = yy
      arr[k * 3 + 2] = pz + nz * off
    }
    const half = field?.landscape?.roadHalfWidth(p.distanceFromStartM) ?? ROAD_HALF_WIDTH
    const section = surfaceRow(i, p.distanceFromStartM, half)
    if (wheels && section?.kind === 'circuit') {
      const centre = racingLine(all, p.distanceFromStartM, nx, nz, half)
      for (let j = 0; j < columns; j++) {
        wheels.set([(2 * j / (columns - 1) - 1) * half - centre, p.distanceFromStartM, 1], (i * columns + j) * 3)
      }
    }
    for (let j = 0; j < columns; j++) {
      set(road, i * columns + j, (2 * j / (columns - 1) - 1) * half, y)
    }

    const runoff = turf && section?.kind === 'circuit'
    if (turf && runoff) turf.fill(1, i * 4, i * 4 + 4)
    const outer = half + Math.min(section?.shoulder === 'grass' ? 0.58 : VERGE_WIDTH, 0.3 * half) // a thinner shoulder on narrow lanes
    // Extend into the rendered triangles. Sample the identical path and field on
    // both sides of each chunk boundary to avoid cracks in the gravel ribbon.
    const edge = (side: number) => {
      cutFace?.section(p.distanceFromStartM, px, pz, y, nx, nz, side, half)
      let offset = side * (outer + (field ? 0.16 + 0.11 * valueNoise(p.distanceFromStartM / 7, side) : 0))
      if (runoff) {
        const wide = side * (half + 3.55)
        if (field!.distanceToEdge(px + nx * wide, pz + nz * wide, 12) > 3.2) offset = wide
      }
      const ground = field ? field.surfaceAt(px + nx * offset, pz + nz * offset) - 0.07 : y - 0.12
      if (vergeMix) {
        const u = px + nx * side * 8, w = pz + nz * side * 8
        const built = field!.landscape!.built(u, w)
        const paved = THREE.MathUtils.smoothstep(built, 0.18, 0.6) * (1 - THREE.MathUtils.smoothstep(y, 1400, 1700))
        const map = field!.landscape!
        const rock = map.karst ? .63 : map.limestone ? THREE.MathUtils.smoothstep(y, map.style.bareStart, map.style.bareFull)
          : THREE.MathUtils.smoothstep(y, 1930, 2380)
        vergeMix.set([paved, rock, paved, rock], i * 8 + (side < 0 ? 0 : 4))
      }
      // The shoulder stays near road level; a bank (or a wall) drops to the ground.
      const top = Math.max(ground, y - 0.35)
      set(verge, i * 4 + (side < 0 ? 0 : 3), offset, top)
      if (bank && bankUv) {
        const k = i * 4 + (side < 0 ? 0 : 2)
        let toe = offset
        let toeY = ground
        if (style?.features.geology && top - ground > 0.2) {
          // Spread the cut into a bank where there is room beyond the gravel: a gentle
          // slope first, steeper only where stacked bends leave less room for the
          // other road's shoulder and rail.
          for (const ratio of [1.6, 0.78]) {
            const spread = Math.min(2.4, (top - ground) * ratio)
            const candidate = offset + side * spread
            const x = px + nx * candidate, z = pz + nz * candidate
            const middle = (offset + candidate) / 2
            if (field!.distanceToEdge(x, z, 12) > 1.15 &&
                field!.distanceToEdge(px + nx * middle, pz + nz * middle, 12) > 0.9) {
              toe = candidate
              toeY = Math.min(top, field!.surfaceAt(x, z) - 0.08)
              break
            }
          }
        }
        set(bank, k, offset, top)
        set(bank, k + 1, toe, toeY)
        const along = p.distanceFromStartM / 4
        bankUv.set([along, 0, along, Math.hypot(top - toeY, toe - offset) / 4], k * 2)
      }
    }
    edge(-1)
    set(verge, i * 4 + 1, -half, y - 0.01)
    set(verge, i * 4 + 2, half, y - 0.01)
    edge(1)
    if (gravel) {
      const along = p.distanceFromStartM / 6
      gravel.set([1, along, 0, along, 0, along, 1, along], i * 8)
    }
  }

  const roadIdx: number[][] = SURFACES.map(() => []) // per surface (material)
  const vergeIdx: number[] = []
  const bridge = (i: number) => style?.features.crossing && onDeck((pts[i].distanceFromStartM + pts[i+1].distanceFromStartM)/2)
  const span = (start: number, end: number, mid: number) => {
    const indices = roadIdx[SURFACES.indexOf(surfaceAt(surfaces, mid))]
    for (let j = 0; j < columns - 1; j++) {
      const a = start * columns + j, b = end * columns + j
      indices.push(a, a + 1, b, a + 1, b + 1, b)
    }
  }
  let cut = 0
  for (let i = 0; i < n - 1; i++) {
    const lo = pts[i].distanceFromStartM, hi = pts[i + 1].distanceFromStartM
    let start = i, d = lo
    while (cut < cuts.length && cuts[cut] < hi) {
      const row = n + cut, at = cuts[cut++], t = (at - lo) / (hi - lo)
      const size = columns * 3, left = row * size, right = left + size - 3
      for (let j = 0; j < size; j++) {
        const a = i * size + j
        road[left + j] = THREE.MathUtils.lerp(road[a], road[a + size], t)
      }
      // A chord on a bend can be shorter than the interpolated width.
      const width = Math.hypot(road[right] - road[left], road[right + 2] - road[left + 2])
      surfaceRow(row, at, width / 2)
      span(start, row, (d + at) / 2)
      start = row
      d = at
    }
    span(start, i + 1, (d + hi) / 2)
    if (bridge(i)) continue
    for (const s of [0, 2]) {
      const b = i * 4 + s
      vergeIdx.push(b, b + 1, b + 4, b + 1, b + 5, b + 4)
    }
  }

  const roadGeo = new THREE.BufferGeometry()
  roadGeo.setAttribute('position', new THREE.BufferAttribute(road, 3))
  roadGeo.setAttribute('uv', new THREE.BufferAttribute(roadUv, 2))
  if (wheels) roadGeo.setAttribute('wheelPath', new THREE.BufferAttribute(wheels, 3))
  if (paint) roadGeo.setAttribute('marking', new THREE.BufferAttribute(paint, 4))
  if (tint) roadGeo.setAttribute('color', new THREE.BufferAttribute(tint, 3))
  roadGeo.setIndex(roadIdx.flat())
  let offset = 0
  roadIdx.forEach((idx, material) => {
    if (idx.length) roadGeo.addGroup(offset, idx.length, material)
    offset += idx.length
  })
  roadGeo.computeVertexNormals()

  const vergeGeo = new THREE.BufferGeometry()
  vergeGeo.setAttribute('position', new THREE.BufferAttribute(verge, 3))
  if (turf) vergeGeo.setAttribute('turf', new THREE.BufferAttribute(turf, 1))
  if (vergeMix) vergeGeo.setAttribute('vergeMix', new THREE.BufferAttribute(vergeMix, 2))
  if (gravel) vergeGeo.setAttribute('uv', new THREE.BufferAttribute(gravel, 2))
  vergeGeo.setIndex(vergeIdx)
  vergeGeo.computeVertexNormals()

  const group = new THREE.Group()
  const roadMesh = new THREE.Mesh(roadGeo, roadMat)
  const vergeMesh = new THREE.Mesh(vergeGeo, vergeMat)
  roadMesh.receiveShadow = vergeMesh.receiveShadow = true
  group.add(roadMesh, vergeMesh)
  cutFace?.addTo(group)
  if (bank && bankUv && bankMat) {
    const bankIdx: number[] = []
    for (let i = 0; i < n - 1; i++)
      for (const s of [0, 2]) {
        const b = i * 4 + s
        if (!bridge(i)) bankIdx.push(b, b + 1, b + 4, b + 1, b + 5, b + 4)
      }
    const bankGeo = new THREE.BufferGeometry()
    bankGeo.setAttribute('position', new THREE.BufferAttribute(bank, 3))
    bankGeo.setAttribute('uv', new THREE.BufferAttribute(bankUv, 2))
    bankGeo.setIndex(bankIdx)
    bankGeo.computeVertexNormals()
    const bankMesh = new THREE.Mesh(bankGeo, bankMat)
    bankMesh.name = 'bank'
    bankMesh.receiveShadow = true
    group.add(bankMesh)
  }
  return group
}

// Reuse the shoulder draw and aggregate. Fade a jointed drain into soil
// along the village boundary and let pale chips break up the mountain verge.
function alpineShoulder(material: THREE.Material) {
  material.customProgramCacheKey = () => 'alpine-shoulder'
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute vec2 vergeMix; varying vec2 vVerge;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vVerge = vergeMix;')
    shader.fragmentShader = 'varying vec2 vVerge;\n' + shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      float across = vMapUv.x;
      float along = vMapUv.y * 6.;
      float grain = dot(diffuseColor.rgb, vec3(.32, .53, .15));
      float tuft = smoothstep(.31, .87, across + grain * .85 + .08 * sin(along * 2.3));
      vec3 soil = mix(vec3(.91,.97,1.06),vec3(.57,.84,.48),tuft);
      vec3 loose = diffuseColor.rgb * mix(soil, vec3(1.05,1.22,1.52),vVerge.y);
      float joint = abs(fract(along / 1.15) - .5);
      float line = 1. - smoothstep(.014,.028 + fwidth(along),joint);
      float kerb = smoothstep(.15,.19,across) - smoothstep(.33,.37,across);
      vec3 paving = vec3(.30,.28,.25) * (.8 + grain + .38 * kerb - .39 * line);
      paving *= .57 + .43 * smoothstep(.05,.16,across);
      diffuseColor.rgb = mix(loose, paving, vVerge.x);
    `)
  }
}

// Signed offset and half-width interpolate independently of the repeating aggregate UVs.
// Keep fragment widths in metres. fwidth attenuates subpixel paint at grazing angles.
function metricPaint(material: THREE.Material, asphalt?: THREE.Texture, coastal = false) {
  material.customProgramCacheKey = () => asphalt ? 'pass-asphalt' : 'metric-asphalt-v1'
  material.onBeforeCompile = shader => {
    if (asphalt) {
      shader.uniforms.aggregate = { value: asphalt }
      shader.uniforms.dust = { value: coastal ? 1 : 0 }
      shader.fragmentShader = 'uniform sampler2D aggregate; uniform float dust;\n' + shader.fragmentShader
    }
    shader.vertexShader = 'attribute vec4 marking; varying vec4 vMark;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vMark = marking;')
    shader.fragmentShader = 'varying vec4 vMark;\n' +
      shader.fragmentShader.replace('#include <map_fragment>', `
        #include <map_fragment>
        float centre = abs(vMark.x);
        float edge = vMark.y - centre;
        float px = max(.002, fwidth(vMark.x));
        float longitudinal = fwidth(vMapUv.y * 32.);
        ${asphalt ? `
        // The large tile carries repairs. Offset the scan in metres so its
        // longitudinal cracks drift independently of the wheel tracks.
        float metres = vMapUv.y * 32.;
        float drift = .12 * sin(metres * .13) + .043 * sin(metres * .47);
        vec2 uvRoad = vec2(vMark.x + drift, metres) / vec2(3.9, 4.7);
        float stone = texture2D(aggregate, uvRoad).g;
        float grit = texture2D(aggregate, uvRoad.yx * vec2(.37, -.68)).r;
        float wearBand = abs(abs(centre - vMark.y * .50) - .74 + drift * .55);
        float polish = 1. - smoothstep(.04, .42, wearBand);
        float repairs = smoothstep(.054, .112, grit);
        // Only expose open fissures in worn patches of pavement.
        float openSeam = smoothstep(.34, .82, repairs * .55 + .26 + .24 * sin(metres * .39 + centre));
        float chips = clamp(1. + (stone - .087) * mix(2.4, 5.6, openSeam), .69, 1.52);
        vec3 base = mix(diffuseColor.rgb, vec3(.115, .112, .108), .42);
        base *= mix(vec3(1.), vec3(1.42,1.33,1.18), dust);
        base *= (.93 + .14 * repairs - .13 * polish) * chips;
        float margin = 1. - smoothstep(.02, .38, edge + .075 * repairs);
        diffuseColor.rgb = mix(base, vec3(.18,.16,.13) * chips, margin * .62);
        ` : ''}
        float blur = clamp(longitudinal * .5, .05, 2.);
        float dash = 1. - smoothstep(2. - blur, 2. + blur, abs(mod(vMapUv.y * 32. + 2., 8.) - 4.));
        dash = mix(dash, .5, smoothstep(1., 5., longitudinal));
        float stripe = (1. - smoothstep(.045, .066 + px, abs(edge - .19))) * vMark.z;
        stripe = max(stripe, (1. - smoothstep(.045, .066 + px, centre)) * vMark.w * dash);
        float wear = clamp(.64 + diffuseColor.r * 1.8, .6, .94);
        ${asphalt ? 'wear *= clamp(.52 + 2.4 * stone + .16 * repairs, .45, 1.);' : ''}
        diffuseColor.rgb *= mix(vec3(1.24,1.14,1.04),vec3(1.),smoothstep(0.,.45,edge));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.76,.735,.66), stripe * wear * min(1., .11 / px));
      `)
  }
}
