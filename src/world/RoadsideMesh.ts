import { channels, onDeck, trackEntry } from './venues/layout'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { TerrainField } from './TerrainMesh'
import { buildCircuit, outsideCircuit } from './CircuitMesh'
import type { BuildingIndex } from './buildings'
import { masonry } from './surfaceTextures'
import { rng } from './noise'
import { ROAD_STEP_M as STEP_M } from './roadBends'
import { ROAD_HALF_WIDTH } from './RoadMesh'
import type { RoutePath } from './RoutePath'
import type { Barrier, Paint, Side, Sign } from './roadside'

const CHUNK_M = 500 // the scene shows chunks near the rider, like the road's
const PIECE_M = 200 // long barriers are split so each piece belongs to one chunk
const RAIL_OFFSET = 0.7 // beyond the carriageway edge
const WALL_OFFSET = 0.5
const WALL_THICK = 0.45
const MAPPED_WALL_THICK = 0.85 // to just past the shoulder's ragged edge
const SIGN_OFFSET = 1.7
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
/** Half the carriageway width at d: narrower on mapped lanes that say so. */
const halfWidth = (field: TerrainField | undefined, d: number) => field?.landscape?.roadHalfWidth(d) ?? ROAD_HALF_WIDTH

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

/** Join the folded beam and its supports at the same cross sections, including both ends. */
function railGeometry(path: RoutePath, a: number, b: number, side: Side, field?: TerrainField): THREE.BufferGeometry {
  const spans = Math.max(1, Math.ceil((b - a) / 4))
  const profile = field ? [0.06, -0.045, 0.045, -0.045, 0.06] : [0, 0]
  const n = profile.length
  const pos: number[] = []
  const idx: number[] = []
  const parts: THREE.BufferGeometry[] = []
  for (let i = 0; i <= spans * 2; i++) {
    const d = a + (b - a) * i / (spans * 2)
    const f = frameAt(path, d)
    const edge = halfWidth(field, d) + RAIL_OFFSET
    const at = (offset: number) => f.pos.clone().addScaledVector(f.right, side * (edge + offset))
    profile.forEach((offset, j) => {
      const p = at(offset)
      pos.push(p.x, p.y + 0.5 + 0.32 * j / (n - 1), p.z)
      if (i && j) {
        const k = (i - 1) * n + j - 1
        idx.push(k, k + n, k + 1, k + 1, k + n, k + n + 1)
      }
    })
    if (i % 2 === 0) {
      const p = at(field ? 0.08 : 0.04)
      const foot = field ? Math.min(p.y - 0.3, field.surfaceAt(p.x, p.z) - 0.2) : p.y - 0.3
      const top = p.y + 0.8
      parts.push(new THREE.BoxGeometry(0.13, top - foot, 0.13).translate(p.x, (top + foot) / 2, p.z).toNonIndexed())
    }
  }
  const beam = new THREE.BufferGeometry()
  beam.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  beam.setIndex(idx)
  parts.push(beam.toNonIndexed())
  for (const g of parts) g.deleteAttribute('uv')
  for (const g of parts) g.deleteAttribute('normal')
  const merged = mergeGeometries(parts)!
  merged.computeVertexNormals()
  return merged
}

/** Low dry-stone wall along a drop: inner face, top and a tall outer face down the slope. */
function wallGeometry(path: RoutePath, a: number, b: number, side: Side, mapped: boolean, field?: TerrainField,
  ends?: { fromM: number; toM: number }): THREE.BufferGeometry {
  const ds = steps(a, b)
  const feet: number[] = []
  const features = field?.landscape?.scenery?.features
  // Fitted walls: the Stelvio treatment with geology, or the `walls` switch on other passes.
  const fit = !!(features?.geology || features?.walls)
  // With `walls`, tall drops keep 2.6–3.2 m of masonry under the coping and continue as rock
  // fill to the ground: two more vertices per step, the bank's top and toe.
  const bank = !!features?.walls || !!field?.landscape?.mountainPass
  const V = bank ? 6 : 4
  const drains: number[] = []
  const pos: number[] = []
  const col: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  const c = new THREE.Color()
  ds.forEach((d, i) => {
    const f = frameAt(path, d)
    const wallAt = halfWidth(field, d) + WALL_OFFSET
    const inner = f.pos.clone().addScaledVector(f.right, side * wallAt)
    // On mapped routes the coping covers the shoulder edge and the outer face is a
    // battered retaining wall all the way down to the ground.
    const taper = ends ? THREE.MathUtils.smoothstep(Math.min(d - ends.fromM, ends.toM - d), 0, 5) : 1
    const thick = field ? MAPPED_WALL_THICK * (0.72 + 0.28 * taper) : WALL_THICK
    const outer = f.pos.clone().addScaledVector(f.right, side * (wallAt + thick))
    const y = f.pos.y
    let foot = outer
    let footY = y - 3
    if (field) {
      const drop = Math.max(3, y - field.surfaceAt(outer.x, outer.z))
      const batter = Math.min(ends ? 1.1 : Infinity, 0.1 * drop)
      const toe = f.pos.clone().addScaledVector(f.right, side * (wallAt + thick + batter))
      foot = ends && field.distanceToEdge(toe.x, toe.z, 7) < 0.9 ? outer : toe
      footY = field.surfaceAt(foot.x, foot.z) - 0.3
    }
    // Four vertices across: inner foot, inner top, outer top, outer foot (well down the drop).
    // With `walls`, each pour of about 20–34 m has its own coping height and stone tone.
    const pour = bank ? Math.floor((d + 37 * hash(side)) / (20 + 14 * hash(Math.floor(d / 34)))) : 0
    const cap = y + 0.65 + (fit ? 0.035 * hash(Math.floor(d / 5)) : 0) + (bank ? 0.07 * hash(pour * 3 + 1) - 0.035 : 0) - 0.97 * (1 - taper)
    const base = fit ? Math.min(y - 0.3, cap - 0.04, field!.surfaceAt(inner.x, inner.z) - 0.12) : y - 0.3
    let wallFoot = foot, wallFootY = footY, toe = foot, toeY = footY
    const masonryM = 2.6 + 0.6 * hash(pour * 5 + 3)
    if (bank && cap - footY > masonryM + 0.8) {
      wallFoot = outer.clone().lerp(foot, masonryM / (cap - footY))
      wallFootY = cap - masonryM
      toe = wallFoot
      // A 40–50° fill slope where it lands clear of a road below, steeper otherwise.
      for (const ratio of [1.1, 0.7, 0.4]) {
        const candidate = wallFoot.clone().addScaledVector(f.right, side * (wallFootY - footY) * ratio)
        if (field!.distanceToEdge(candidate.x, candidate.z, 9) < 0.9) continue
        toe = candidate
        break
      }
      toeY = Math.min(wallFootY - 0.1, field!.surfaceAt(toe.x, toe.z) - 0.2)
    }
    feet.push(wallFootY)
    pos.push(inner.x, base, inner.z, inner.x, cap, inner.z, outer.x, cap, outer.z, wallFoot.x, wallFootY, wallFoot.z)
    if (bank) pos.push(wallFoot.x, wallFootY, wallFoot.z, toe.x, toeY, toe.z)
    const shade = 0.82 + hash(d) * 0.3
    c.setRGB(0.55 * shade, 0.53 * shade, 0.49 * shade)
    if (mapped) {
      const u = field?.landscape?.masonry ? d / 2.45 : ends ? d / 9 + 0.18 * Math.sin(d / 11) : d / 4
      // Courses at the same scale on every face: half a unit per metre.
      uv.push(u, fit ? 0.475 - (cap - base) * 0.5 : 0, u, 0.475, u, 0.7, u, 0.7 + (cap - wallFootY) * 0.5)
      // Rock fill: the same stones at three times the size.
      if (bank) uv.push(u * 0.35, 0.1, u * 0.35, 0.1 + (wallFootY - toeY) * 0.17)
      const chalk = (fit ? 0.78 + 0.16 * hash(Math.floor(d / 11)) : 1) * (bank ? 0.9 + 0.16 * hash(pour * 7 + 2) : 1)
      const damp = fit && hash(Math.floor(d / 3)) < 0.19 ? chalk * 0.46 : chalk
      // Weep holes every 4–6 m through retaining walls with a real drop.
      if (bank && cap - wallFootY > 1.8 && taper === 1 && Math.floor(d / 5) !== Math.floor((d - STEP_M) / 5)) {
        const t = 0.55 / (cap - wallFootY)
        drains.push(wallFoot.x + (outer.x - wallFoot.x) * t + side * f.right.x * 0.03, wallFootY + 0.55,
          wallFoot.z + (outer.z - wallFoot.z) * t + side * f.right.z * 0.03, f.fwd.x, f.fwd.z)
      }
      col.push(0.52 * damp, 0.5 * damp, 0.47 * damp, chalk, chalk, chalk, 1, 1, 1, 0.4, 0.39, 0.38)
      if (bank) col.push(0.36 * shade, 0.35 * shade, 0.3 * shade, 0.27, 0.3, 0.2)
    } else for (let k = 0; k < 4; k++) col.push(c.r, c.g, c.b)
    if (i > 0) {
      const p0 = (i - 1) * V
      const p1 = i * V
      for (const s of bank ? [0, 1, 2, 4] : [0, 1, 2]) idx.push(p0 + s, p1 + s, p0 + s + 1, p0 + s + 1, p1 + s, p1 + s + 1)
    }
  })
  if (mapped) {
    // Close the visible cut ends with separate UVs so the courses wrap.
    const cuts = []
    if (!ends || a === ends.fromM) cuts.push(0)
    if (!ends || b === ends.toM) cuts.push((ds.length - 1) * V)
    for (const offset of cuts) {
      const start = pos.length / 3
      pos.push(...pos.slice(3 * offset, 3 * offset + 12))
      col.push(...col.slice(3 * offset, 3 * offset + 12))
      const end = offset / V
      const drop = pos[3 * offset + 4] - feet[end]
      uv.push(0, 0, 0, 0.475, WALL_THICK / 4, 0.475, WALL_THICK / 4, 0.475 - drop * 0.5)
      idx.push(start, start + 1, start + 2, start + 2, start + 3, start)
    }
  }
  for (let k = 0; k < drains.length; k += 5) {
    // A dark square outlet on the outer face, 15 cm across.
    const [x, y, z, fx, fz] = drains.slice(k, k + 5)
    const start = pos.length / 3
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push(x + fx * u * 0.075, y + v * 0.075, z + fz * u * 0.075)
      col.push(0.08, 0.075, 0.07)
      uv.push(0.5, 0.5)
    }
    idx.push(start, start + 1, start + 2, start + 2, start + 3, start)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  if (mapped) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  if (field?.landscape?.masonry) {
    // Keep the end caps and drains on masonry and use a separate material
    // weight on the two fill vertices of each section.
    const weights = new Float32Array(pos.length / 3)
    if (bank) for (let i = 0; i < ds.length; i++) weights.fill(1, i * V + 4, i * V + 6)
    g.setAttribute('fillWeight', new THREE.BufferAttribute(weights, 1))
  }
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
    case 'hairpin': return { w: 0.82, h: 0.74, bg: '#f4f4f0', fg: '#182126', height: 1.6, border: '#182126' }
    case 'summit': return { w: 2.0, h: 0.8, bg: '#6b3f22', fg: '#f4efe6', height: 2.0, border: '#f4efe6' }
    case 'town': return { w: 2.3, h: 0.62, bg: '#f4f4f0', fg: '#1b1b1b', height: 1.9, border: sign.language === 'fr' ? '#b12820' : '#202422' }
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
    g.lineWidth = H * (sign.kind === 'town' ? 0.055 : 0.034)
    const inset = H * 0.055
    g.beginPath()
    g.roundRect(inset, inset, W - 2 * inset, H - 2 * inset, H * 0.055)
    g.stroke()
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
    fitFont(g, first, H * 0.29, W * 0.83)
    g.fillText(first, W / 2, H * 0.29)
    const pct = parseFloat(second)
    g.fillStyle = GRADE_COLOURS.find(([max]) => pct < max)![1]
    g.fillRect(W * 0.10, H * 0.47, W * 0.80, H * 0.42)
    g.fillStyle = '#fff'
    // Slope pictogram in the lower band.
    g.beginPath()
    g.moveTo(W * 0.15, H * 0.79)
    g.lineTo(W * 0.34, H * 0.79)
    g.lineTo(W * (pct < 0 ? 0.15 : 0.34), H * 0.57)
    g.fill()
    fitFont(g, second, H * 0.28, W * 0.46)
    g.fillText(second, W * 0.61, H * 0.70)
  } else if (sign.kind === 'km') {
    fitFont(g, first, H * 0.48, W * 0.8)
    g.fillText(first, W / 2, H * 0.66)
  } else if (sign.kind === 'hairpin') {
    const labels = first.toUpperCase().split(' / ')
    const bilingual = labels.length === 2
    for (const [i, label] of labels.entries()) {
      fitFont(g, label, H * (bilingual ? 0.15 : 0.19), W * 0.85)
      g.fillText(label, W / 2, H * (bilingual ? 0.18 + i * 0.155 : 0.23))
    }
    fitFont(g, second, H * (bilingual ? 0.55 : 0.61), W * 0.8)
    g.fillText(second, W / 2, H * (bilingual ? 0.69 : 0.65))
  } else {
    // Tall condensed capitals keep long place names readable on approach.
    const name = first.toUpperCase()
    fitFont(g, name, H * (second ? 0.36 : 0.52), W * 1.22)
    g.fillText(name, W / 2, H * (second ? 0.36 : 0.54), W * 0.89)
    if (second) {
      fitFont(g, second, H * 0.26, W * 0.85)
      g.fillText(second, W / 2, H * 0.71)
    }
  }
  // Folded rim and dirt collecting on the lower edge.
  const wash = g.createLinearGradient(0, 0, 0, H)
  wash.addColorStop(0, '#ffffffaa')
  wash.addColorStop(0.018, '#ffffff10')
  wash.addColorStop(0.73, '#52432d00')
  wash.addColorStop(0.98, '#52432d23')
  wash.addColorStop(1, '#201e19aa')
  g.fillStyle = wash
  g.fillRect(0, 0, W, H)
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function signObject(path: RoutePath, sign: Sign, postMat: THREE.Material, field?: TerrainField): THREE.Group {
  const st = signStyle(sign)
  const deck = field?.landscape?.scenery?.features.crossing && onDeck(sign.distanceM)
  if (deck && sign.kind === 'km') st.height = 1.65
  const f = frameAt(path, sign.distanceM)
  const at = f.pos.clone().addScaledVector(f.right, sign.side * (halfWidth(field, sign.distanceM) + SIGN_OFFSET))
  const group = new THREE.Group()
  group.position.copy(at)
  group.lookAt(at.clone().sub(f.fwd)) // +z faces the oncoming rider
  const { w, h, height } = st
  const r = Math.min(0.065, h * 0.1)
  const outline = new THREE.Shape()
  outline.moveTo(r, 0)
  outline.lineTo(w - r, 0)
  outline.quadraticCurveTo(w, 0, w, r)
  outline.lineTo(w, h - r)
  outline.quadraticCurveTo(w, h, w - r, h)
  outline.lineTo(r, h)
  outline.quadraticCurveTo(0, h, 0, h - r)
  outline.lineTo(0, r)
  outline.quadraticCurveTo(0, 0, r, 0)
  // ShapeGeometry UVs are in metres. Only the front carries reflective sheeting.
  const map = signTexture(sign, st)
  map.repeat.set(1 / w, 1 / h)
  const face = new THREE.Mesh(new THREE.ShapeGeometry(outline, 4), new THREE.MeshLambertMaterial({ map, polygonOffset: true, polygonOffsetUnits: -2 }))
  face.position.set(-w / 2, height - h / 2, 0.003)
  face.receiveShadow = true
  const metal: THREE.BufferGeometry[] = [new THREE.ExtrudeGeometry(outline, { depth: 0.032, bevelEnabled: false, curveSegments: 4 })
    .translate(-w / 2, height - h / 2, -0.032)]
  const posts = w > 1.2 ? [-w * 0.32, w * 0.32] : [0]
  for (const y of [height - h * 0.29, height + h * 0.29]) {
    metal.push(new THREE.BoxGeometry(w * 0.88, 0.046, 0.028).translate(0, y, -0.046).toNonIndexed())
    for (const x of posts) metal.push(new THREE.CylinderGeometry(0.046, 0.046, 0.055, 10).translate(x, y, -0.095).toNonIndexed())
  }
  for (const x of posts) {
    const foot = field && !deck ? Math.min(-0.3, field.surfaceAt(at.x + x * f.right.x, at.z + x * f.right.z) - at.y - 0.2) : -0.3
    const top = height + h * 0.39
    metal.push(new THREE.CylinderGeometry(0.035, 0.035, top - foot, 12).translate(x, (top + foot) / 2, -0.095).toNonIndexed())
  }
  const frame = new THREE.Mesh(mergeGeometries(metal), postMat)
  frame.castShadow = frame.receiveShadow = true
  group.add(frame, face)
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
  fitFont(g, text, 300, 920, 800)
  g.save()
  g.translate(512, 512)
  const m = g.measureText(text)
  g.scale(1, 760 / Math.max(1, m.actualBoundingBoxAscent + m.actualBoundingBoxDescent))
  g.fillText(text, 0, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2)
  g.restore()
  const random = rng(text.length * 31 + text.charCodeAt(0))
  g.globalCompositeOperation = 'destination-out'
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(0,0,0,${0.15 + random() * 0.4})`
    g.beginPath()
    g.arc(random() * 1024, random() * 1024, 2 + random() * 9, 0, Math.PI * 2)
    g.fill()
  }
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  paintCache.set(text, tex)
  return tex
}

function paintObject(path: RoutePath, paint: Paint, field?: TerrainField): THREE.Mesh {
  const mapped = !!field
  // Copy the road's cross sections and triangle diagonals. Transparent margins
  // outside the right lane keep the lettering off the middle and edge lines.
  const centre = Math.round(paint.distanceM / STEP_M) * STEP_M
  const pos: number[] = [], uv: number[] = [], idx: number[] = []
  for (let i = 0; i <= 4; i++) {
    const d = centre + (i - 2) * STEP_M
    const f = frameAt(path, d)
    const chord = frameAt(path, d + STEP_M).pos.sub(frameAt(path, d - STEP_M).pos)
    const right = new THREE.Vector3(-chord.z, 0, chord.x).normalize()
    // Lettering fills the right lane, or the whole width of a narrow lane.
    const half = halfWidth(field, d)
    const lo = mapped && half < 3 ? -half : 0
    for (const offset of [mapped ? lo : -ROAD_HALF_WIDTH, half]) {
      const p = f.pos.clone().addScaledVector(right, offset)
      pos.push(p.x, p.y + 0.025, p.z)
      uv.push((offset - lo - 0.3) / (half - lo - 0.6), i / 4)
    }
    const a = i * 2
    if (i < 4) idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
  }
  // Fit the painted word to a few metres of road and let the aggregate show through.
  const pass = field?.landscape?.mountainPass
  if (pass) for (let i = 1; i < uv.length; i += 2) uv[i] = 0.5 + (uv[i] - 0.5) * 2.1
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  const mat = new THREE.MeshStandardMaterial({
    opacity: pass ? 0.36 + hash(centre) * 0.26 : 1,
    map: paintTexture(paint.text), transparent: true, depthWrite: false, roughness: 0.85, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.receiveShadow = true
  return mesh
}

/**
 * Rails, walls, signs and road paint, grouped in ~500 m chunks along the route (each with
 * `userData.center`), so the scene can hide the ones far from the rider like the road.
 */
export function buildRoadside(path: RoutePath, barriers: Barrier[], signs: Sign[], paint: Paint[], field?: TerrainField, reserved?: BuildingIndex): THREE.Group {
  const mapped = !!field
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
  // Pick up diffuse sky on upward-facing corrugations. The existing
  // surface grain gives the metal a mottled zinc finish at riding range.
  const grain = field?.landscape?.detailed && field.landscape.surfaceMap
  if (grain) {
    railMat.customProgramCacheKey = () => 'galvanized-rail'
    railMat.onBeforeCompile = shader => {
      shader.uniforms.zinc = { value: grain }
      shader.vertexShader = 'varying vec3 vMetal;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\n vMetal = position;')
      shader.fragmentShader = 'uniform sampler2D zinc; varying vec3 vMetal;\n' +
        shader.fragmentShader.replace('#include <normal_fragment_maps>', `
          #include <normal_fragment_maps>
          float fleck = texture2D(zinc, vMetal.xz * .38 + vMetal.y * vec2(.15, .55)).g;
          float sky = .5 + .5 * dot(normal, viewMatrix[1].xyz);
          diffuseColor.rgb *= mix(vec3(.48,.43,.37), vec3(.90,1.,1.14), sky) * (.63 + .63 * fleck);
        `)
    }
  }
  const fitWall = !!(field?.landscape?.scenery?.features.geology || field?.landscape?.scenery?.features.walls)
  const stone = field?.landscape?.masonry
  const cliff = field?.landscape?.cliff
  const wallMat = new THREE.MeshLambertMaterial({
    map: stone?.clone() ?? (mapped ? masonry(fitWall) : null), vertexColors: true, side: THREE.DoubleSide, flatShading: true,
  })
  if (stone) {
    // Mute the warm mortar and lighten the limestone on Mallorca.
    wallMat.color.setHex(field?.landscape?.karst ? 0xfff9ef : 0xe7efff)
    wallMat.bumpMap = wallMat.map
    wallMat.bumpScale = 0.045
    wallMat.customProgramCacheKey = () => cliff ? 'pass-masonry' : 'masonry'
    wallMat.onBeforeCompile = shader => {
      if (cliff) shader.uniforms.cliff = { value: cliff }
      shader.vertexShader = 'attribute float fillWeight; varying float vFill;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vFill = fillWeight;')
      shader.fragmentShader = 'varying float vFill;\n' + (cliff ? 'uniform sampler2D cliff;\n' : '') +
        shader.fragmentShader.replace('#include <map_fragment>', `
          #include <map_fragment>
          diffuseColor.rgb = diffuseColor.rgb * .81 + vec3(.064, .067, .071);
          ${cliff ? `
          // The fill below the retaining wall is fractured rock. The top
          // has a lighter coping.
          vec3 mineral = texture2D(cliff, vMapUv).rgb * vec3(1.0, 1.39, 2.);
          diffuseColor.rgb = mix(diffuseColor.rgb, mineral * 1.65, vFill);
          float cap = smoothstep(.91, .99, min(vColor.b, vColor.r));
          diffuseColor.rgb = mix(diffuseColor.rgb, .18 + .55 * mineral, cap);
          ` : ''}
        `)
    }
  }
  const postMat = new THREE.MeshStandardMaterial({ color: 0xb3b6b5, metalness: 0.27, roughness: 0.56 })

  const scenery = field?.landscape?.scenery
  if (field && reserved && scenery?.features.circuit) {
    buildCircuit(root, path, field, reserved)
    barriers = outsideCircuit(barriers, scenery, path.length)
  }
  const gaps = scenery?.features.crossing ? channels : scenery?.features.velodrome ? [{ from: trackEntry, to: Infinity }] : []
  for (const { from, to } of gaps) {
    barriers = barriers.flatMap(bar => [
      { ...bar, toM: Math.min(bar.toM, from) }, { ...bar, fromM: Math.max(bar.fromM, to) },
    ].filter(b => b.toM > b.fromM))
  }
  for (const bar of barriers) {
    for (let a = bar.fromM; a < bar.toM; a += PIECE_M) {
      const pieceEnd = a + PIECE_M
      const b = fitWall && bar.kind === 'wall' && bar.toM - pieceEnd < STEP_M ? bar.toM : Math.min(bar.toM, pieceEnd)
      if (b - a < STEP_M) continue
      const mesh = bar.kind === 'rail' && !field?.landscape?.karst
        ? new THREE.Mesh(railGeometry(path, a, b, bar.side, field), railMat)
        : new THREE.Mesh(wallGeometry(path, a, b, bar.side, mapped, field, fitWall ? bar : undefined), wallMat)
      mesh.castShadow = mesh.receiveShadow = true
      chunk((a + b) / 2).add(mesh)
    }
  }
  for (const s of signs) chunk(s.distanceM).add(signObject(path, s, postMat, field))
  for (const p of paint) if (!scenery?.features.velodrome || p.distanceM < trackEntry - 5) chunk(p.distanceM).add(paintObject(path, p, field))
  return root
}

export function disposeRoadside(root: THREE.Group) {
  const mats = new Set<THREE.Material>()
  const geometries = new Set<THREE.BufferGeometry>()
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    if (o instanceof THREE.InstancedMesh) o.dispose()
    geometries.add(o.geometry)
    for (const m of [o.material].flat() as THREE.Material[]) mats.add(m)
  })
  for (const g of geometries) g.dispose()
  for (const m of mats) {
    const map = (m as THREE.MeshStandardMaterial).map
    if (map && ![...paintCache.values()].includes(map as THREE.CanvasTexture)) map.dispose()
    m.dispose()
  }
}
