import * as THREE from 'three'
import type { RoutePoint } from '../route/RouteBuilder'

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
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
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
export function buildRoadMesh(points: RoutePoint[], stride = 1): THREE.Group {
  const pts = points.filter((_, i) => i % stride === 0 || i === points.length - 1)
  // Polygon offset keeps the road on top of terrain that comes close to it.
  const roadMat = new THREE.MeshStandardMaterial({
    map: tarmacTexture(), roughness: 0.92, metalness: 0, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  })
  const vergeMat = new THREE.MeshLambertMaterial({
    color: 0x8b8a6a, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  })
  const group = new THREE.Group()
  for (let start = 0; start < pts.length - 1; start += CHUNK_POINTS) {
    const chunk = buildChunk(pts, start, Math.min(pts.length - 1, start + CHUNK_POINTS), roadMat, vergeMat)
    const mid = pts[Math.min(pts.length - 1, start + CHUNK_POINTS / 2)]
    chunk.userData.center = new THREE.Vector3(mid.x, mid.elevationM, -mid.z)
    group.add(chunk)
  }
  return group
}

function buildChunk(
  all: RoutePoint[], from: number, to: number, roadMat: THREE.Material, vergeMat: THREE.Material,
): THREE.Group {
  const pts = all.slice(from, to + 1)
  const n = pts.length
  const road = new Float32Array(n * 2 * 3)
  const roadUv = new Float32Array(n * 2 * 2)
  const verge = new Float32Array(n * 4 * 3)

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
    set(road, i * 2, -ROAD_HALF_WIDTH, y)
    set(road, i * 2 + 1, ROAD_HALF_WIDTH, y)
    const v = p.distanceFromStartM / TEXTURE_LENGTH_M
    roadUv.set([0, v, 1, v], i * 4)

    const outer = ROAD_HALF_WIDTH + VERGE_WIDTH
    set(verge, i * 4, -outer, y - 0.12)
    set(verge, i * 4 + 1, -ROAD_HALF_WIDTH, y - 0.01)
    set(verge, i * 4 + 2, ROAD_HALF_WIDTH, y - 0.01)
    set(verge, i * 4 + 3, outer, y - 0.12)
  }

  const roadIdx: number[] = []
  const vergeIdx: number[] = []
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2
    roadIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    for (const s of [0, 2]) {
      const b = i * 4 + s
      vergeIdx.push(b, b + 1, b + 4, b + 1, b + 5, b + 4)
    }
  }

  const roadGeo = new THREE.BufferGeometry()
  roadGeo.setAttribute('position', new THREE.BufferAttribute(road, 3))
  roadGeo.setAttribute('uv', new THREE.BufferAttribute(roadUv, 2))
  roadGeo.setIndex(roadIdx)
  roadGeo.computeVertexNormals()

  const vergeGeo = new THREE.BufferGeometry()
  vergeGeo.setAttribute('position', new THREE.BufferAttribute(verge, 3))
  vergeGeo.setIndex(vergeIdx)
  vergeGeo.computeVertexNormals()

  const group = new THREE.Group()
  const roadMesh = new THREE.Mesh(roadGeo, roadMat)
  const vergeMesh = new THREE.Mesh(vergeGeo, vergeMat)
  roadMesh.receiveShadow = vergeMesh.receiveShadow = true
  group.add(roadMesh, vergeMesh)
  return group
}
