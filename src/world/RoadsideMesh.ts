import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { ROAD_HALF_WIDTH } from './RoadMesh'
import type { RoutePath } from './RoutePath'
import type { Barrier, Paint, Side, Sign } from './roadside'

const CHUNK_M = 500 // the scene shows chunks near the rider, like the road's
const STEP_M = 2.5
const PIECE_M = 200 // long barriers are split so each piece belongs to one chunk
const RAIL_OFFSET = ROAD_HALF_WIDTH + 0.7
const WALL_OFFSET = ROAD_HALF_WIDTH + 0.5
const WALL_THICK = 0.45
const SIGN_OFFSET = ROAD_HALF_WIDTH + 1.7
const PX_PER_M = 256

interface Frame { pos: THREE.Vector3; fwd: THREE.Vector3; right: THREE.Vector3 }

function frameAt(path: RoutePath, d: number): Frame {
  const pos = new THREE.Vector3()
  const tan = new THREE.Vector3()
  path.sample(d, pos, tan)
  const fwd = tan.setY(0).normalize()
  return { pos, fwd, right: new THREE.Vector3(-fwd.z, 0, fwd.x) }
}

/** Distances from a to b every STEP_M, ends included. */
function steps(a: number, b: number): number[] {
  const out: number[] = []
  for (let d = a; d < b; d += STEP_M) out.push(d)
  out.push(b)
  return out
}

const hash = (x: number) => {
  const s = Math.sin(x * 127.1) * 43758.5453
  return s - Math.floor(s)
}

/** Steel guard rail: a beam on posts every 4 m. */
function railGeometry(path: RoutePath, a: number, b: number, side: Side): THREE.BufferGeometry {
  const ds = steps(a, b)
  const pos: number[] = []
  const idx: number[] = []
  ds.forEach((d, i) => {
    const f = frameAt(path, d)
    const p = f.pos.clone().addScaledVector(f.right, side * RAIL_OFFSET)
    pos.push(p.x, p.y + 0.5, p.z, p.x, p.y + 0.82, p.z)
    if (i > 0) {
      const k = (i - 1) * 2
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
    }
  })
  const beam = new THREE.BufferGeometry()
  beam.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  beam.setIndex(idx)
  const parts = [beam.toNonIndexed()]
  for (let d = a; d <= b; d += 4) {
    const f = frameAt(path, d)
    const p = f.pos.clone().addScaledVector(f.right, side * (RAIL_OFFSET + 0.12))
    parts.push(new THREE.BoxGeometry(0.1, 0.9, 0.1).translate(p.x, p.y + 0.35, p.z).toNonIndexed())
  }
  for (const g of parts) g.deleteAttribute('uv')
  for (const g of parts) g.deleteAttribute('normal')
  const merged = mergeGeometries(parts)!
  merged.computeVertexNormals()
  return merged
}

/** Low dry-stone wall along a drop: inner face, top and a tall outer face down the slope. */
function wallGeometry(path: RoutePath, a: number, b: number, side: Side): THREE.BufferGeometry {
  const ds = steps(a, b)
  const pos: number[] = []
  const col: number[] = []
  const idx: number[] = []
  const c = new THREE.Color()
  ds.forEach((d, i) => {
    const f = frameAt(path, d)
    const inner = f.pos.clone().addScaledVector(f.right, side * WALL_OFFSET)
    const outer = f.pos.clone().addScaledVector(f.right, side * (WALL_OFFSET + WALL_THICK))
    const y = f.pos.y
    // Five vertices across: inner foot, inner top, outer top, outer foot (well down the drop).
    pos.push(inner.x, y - 0.3, inner.z, inner.x, y + 0.65, inner.z, outer.x, y + 0.65, outer.z, outer.x, y - 3, outer.z)
    const shade = 0.82 + hash(d) * 0.3
    c.setRGB(0.55 * shade, 0.53 * shade, 0.49 * shade)
    for (let k = 0; k < 4; k++) col.push(c.r, c.g, c.b)
    if (i > 0) {
      const p0 = (i - 1) * 4
      const p1 = i * 4
      for (let s = 0; s < 3; s++) idx.push(p0 + s, p1 + s, p0 + s + 1, p0 + s + 1, p1 + s, p1 + s + 1)
    }
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

interface SignStyle { w: number; h: number; bg: string; border?: string; fg: string; height: number; stripe?: string }

const GRADE_COLOURS: [number, string][] = [[4, '#3aa655'], [7, '#2f6fd6'], [9, '#d63a3a'], [Infinity, '#1b1b1b']]

function signStyle(sign: Sign): SignStyle {
  switch (sign.kind) {
    case 'km': return { w: 0.4, h: 0.45, bg: '#f4f4f0', fg: '#1b1b1b', height: 0.75, stripe: '#e8c21a' }
    case 'climb-km': return { w: 1.0, h: 0.7, bg: '#f4f4f0', fg: '#1b1b1b', height: 1.7, border: '#1b1b1b' }
    case 'hairpin': return { w: 0.8, h: 0.6, bg: '#f4f4f0', fg: '#163d7a', height: 1.6, border: '#163d7a' }
    case 'summit': return { w: 2.0, h: 0.8, bg: '#6b3f22', fg: '#f4efe6', height: 2.0, border: '#f4efe6' }
    case 'town': return { w: 1.9, h: 0.55, bg: '#f4f4f0', fg: '#1b1b1b', height: 1.9, border: '#c8241c' }
  }
}

/** Fits a line of text into `maxW` pixels, starting at `size` px. */
function fitFont(g: CanvasRenderingContext2D, text: string, size: number, maxW: number, weight = 700) {
  let s = size
  do g.font = `${weight} ${s}px "DM Sans", "Helvetica Neue", Arial, sans-serif`
  while (g.measureText(text).width > maxW && --s > 8)
}

function signTexture(sign: Sign, st: SignStyle): THREE.CanvasTexture {
  const cv = document.createElement('canvas')
  cv.width = Math.round(st.w * PX_PER_M)
  cv.height = Math.round(st.h * PX_PER_M)
  const g = cv.getContext('2d')!
  const W = cv.width
  const H = cv.height
  g.fillStyle = st.bg
  g.fillRect(0, 0, W, H)
  if (st.border) {
    g.strokeStyle = st.border
    g.lineWidth = H * 0.07
    g.strokeRect(H * 0.06, H * 0.06, W - H * 0.12, H - H * 0.12)
  }
  if (st.stripe) {
    g.fillStyle = st.stripe
    g.fillRect(0, 0, W, H * 0.3)
  }
  g.fillStyle = st.fg
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const [first, second] = sign.lines
  if (sign.kind === 'climb-km') {
    // Distance to the summit on top, the next kilometre's gradient in a coloured box below.
    fitFont(g, first, H * 0.26, W * 0.84)
    g.fillText(first, W / 2, H * 0.32)
    const pct = parseFloat(second)
    g.fillStyle = GRADE_COLOURS.find(([max]) => pct < max)![1]
    g.fillRect(W * 0.2, H * 0.52, W * 0.6, H * 0.34)
    g.fillStyle = '#ffffff'
    fitFont(g, second, H * 0.26, W * 0.55)
    g.fillText(second, W / 2, H * 0.7)
  } else if (sign.kind === 'km') {
    fitFont(g, first, H * 0.45, W * 0.8)
    g.fillText(first, W / 2, H * 0.66)
  } else if (second !== undefined) {
    fitFont(g, first, H * 0.3, W * 0.85)
    g.fillText(first, W / 2, H * 0.36)
    fitFont(g, second, sign.kind === 'hairpin' ? H * 0.38 : H * 0.24, W * 0.85)
    g.fillText(second, W / 2, H * 0.7)
  } else {
    fitFont(g, first, H * 0.42, W * 0.86)
    g.fillText(first, W / 2, H * 0.52)
  }
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function signObject(path: RoutePath, sign: Sign, postMat: THREE.Material): THREE.Group {
  const st = signStyle(sign)
  const f = frameAt(path, sign.distanceM)
  const at = f.pos.clone().addScaledVector(f.right, sign.side * SIGN_OFFSET)
  const group = new THREE.Group()
  group.position.copy(at)
  group.lookAt(at.clone().sub(f.fwd)) // +z faces the oncoming rider
  const face = new THREE.MeshLambertMaterial({ map: signTexture(sign, st) })
  const back = new THREE.MeshLambertMaterial({ color: 0x9a9da2 })
  const board = new THREE.Mesh(new THREE.BoxGeometry(st.w, st.h, 0.04), [back, back, back, back, face, back])
  board.position.y = st.height
  const posts = st.w > 1.2 ? [-st.w * 0.35, st.w * 0.35] : [0]
  for (const x of posts) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, st.height + 0.3, 6), postMat)
    post.position.set(x, (st.height - 0.3) / 2, -0.04)
    post.castShadow = true
    group.add(post)
  }
  board.castShadow = true
  group.add(board)
  return group
}

const paintCache = new Map<string, THREE.CanvasTexture>()

/** White road paint, slightly uneven like fans' brushwork. */
function paintTexture(text: string): THREE.CanvasTexture {
  const cached = paintCache.get(text)
  if (cached) return cached
  const cv = document.createElement('canvas')
  cv.width = 1024
  cv.height = 1024
  const g = cv.getContext('2d')!
  g.fillStyle = 'rgba(245, 245, 240, 0.92)'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  // Stretched along the road, as painted letters are, so they read from a low, shallow view.
  fitFont(g, text, 300, 960, 800)
  g.save()
  g.translate(512, 512)
  g.scale(1, 5)
  g.fillText(text, 0, 0)
  g.restore()
  // Worn patches.
  g.globalCompositeOperation = 'destination-out'
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(0,0,0,${0.15 + Math.random() * 0.4})`
    g.beginPath()
    g.arc(Math.random() * 1024, Math.random() * 1024, 2 + Math.random() * 9, 0, Math.PI * 2)
    g.fill()
  }
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  paintCache.set(text, tex)
  return tex
}

function paintObject(path: RoutePath, paint: Paint): THREE.Mesh {
  const f = frameAt(path, paint.distanceM)
  const at = f.pos.clone().addScaledVector(f.right, 0.4)
  at.y += 0.045
  const mat = new THREE.MeshStandardMaterial({
    map: paintTexture(paint.text), transparent: true, depthWrite: false, roughness: 0.85, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  })
  // Lies flat; the top of the lettering points along the road, so it reads while approaching.
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 12).rotateX(-Math.PI / 2), mat)
  mesh.position.copy(at)
  mesh.lookAt(at.clone().sub(f.fwd))
  mesh.receiveShadow = true
  return mesh
}

/**
 * Rails, walls, signs and road paint, grouped in ~500 m chunks along the route (each with
 * `userData.center`), so the scene can hide the ones far from the rider like the road.
 */
export function buildRoadside(path: RoutePath, barriers: Barrier[], signs: Sign[], paint: Paint[]): THREE.Group {
  const root = new THREE.Group()
  const chunks = new Map<number, THREE.Group>()
  const chunk = (d: number) => {
    const k = Math.max(0, Math.floor(d / CHUNK_M))
    let g = chunks.get(k)
    if (!g) {
      g = new THREE.Group()
      g.userData.center = frameAt(path, Math.min(path.length, (k + 0.5) * CHUNK_M)).pos
      chunks.set(k, g)
      root.add(g)
    }
    return g
  }
  const railMat = new THREE.MeshStandardMaterial({ color: 0xb9bdc2, metalness: 0.6, roughness: 0.4, side: THREE.DoubleSide })
  const wallMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true })
  const postMat = new THREE.MeshStandardMaterial({ color: 0x8e9297, metalness: 0.5, roughness: 0.5 })

  for (const bar of barriers) {
    for (let a = bar.fromM; a < bar.toM; a += PIECE_M) {
      const b = Math.min(bar.toM, a + PIECE_M)
      if (b - a < STEP_M) continue
      const mesh = bar.kind === 'rail'
        ? new THREE.Mesh(railGeometry(path, a, b, bar.side), railMat)
        : new THREE.Mesh(wallGeometry(path, a, b, bar.side), wallMat)
      mesh.castShadow = mesh.receiveShadow = true
      chunk((a + b) / 2).add(mesh)
    }
  }
  for (const s of signs) chunk(s.distanceM).add(signObject(path, s, postMat))
  for (const p of paint) chunk(p.distanceM).add(paintObject(path, p))
  return root
}

export function disposeRoadside(root: THREE.Group) {
  const mats = new Set<THREE.Material>()
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    o.geometry.dispose()
    for (const m of [o.material].flat() as THREE.Material[]) mats.add(m)
  })
  for (const m of mats) {
    const map = (m as THREE.MeshStandardMaterial).map
    if (map && ![...paintCache.values()].includes(map as THREE.CanvasTexture)) map.dispose()
    m.dispose()
  }
}
