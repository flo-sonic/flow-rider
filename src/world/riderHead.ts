import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// The rider's head, sculpted as a signed distance field (cranium, jaw, brow, eye sockets, nose,
// lips, chin) and sampled along rays from a centre inside it, so every surface point has a direction:
// straps and hair follow the surface by projection. Head frame: +z forward, +y up, metres; the
// origin is where the neck meets the head.

/** Rays start here; the surface is sampled along them. */
export const HEAD_CENTRE = new THREE.Vector3(0, -0.005, 0.03)

type T3 = readonly [number, number, number]

const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - h * h * k * 0.25
}
const smax = (a: number, b: number, k: number) => -smin(-a, -b, k)

/** Approximate distance to an ellipsoid (exact on its surface, which is all the sampling needs). */
function ell(x: number, y: number, z: number, c: T3, r: T3) {
  const px = (x - c[0]) / r[0], py = (y - c[1]) / r[1], pz = (z - c[2]) / r[2]
  const qx = px / r[0], qy = py / r[1], qz = pz / r[2]
  const k0 = Math.sqrt(px * px + py * py + pz * pz), k1 = Math.sqrt(qx * qx + qy * qy + qz * qz)
  return k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(...r)
}

/** Capsule from a to b whose radius goes from r1 to r2. */
function cone(x: number, y: number, z: number, a: T3, b: T3, r1: number, r2: number) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2]
  const px = x - a[0], py = y - a[1], pz = z - a[2]
  const h = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)))
  const dx = px - bx * h, dy = py - by * h, dz = pz - bz * h
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - (r1 + (r2 - r1) * h)
}

/** Negative inside the head. Symmetric features use |x|. */
// Feature centres and radii, hoisted so the field allocates nothing per evaluation.
const K0 = [0, 0.025, 0.02] as const
const K1 = [0.074, 0.08, 0.096] as const
const K2 = [0, -0.04, 0.05] as const
const K3 = [0.055, 0.06, 0.068] as const
const K4 = [0.047, -0.058, 0.005] as const
const K5 = [0.02, 0.028, 0.035] as const
const K6 = [0, -0.085, 0.097] as const
const K7 = [0.024, 0.017, 0.02] as const
const K8 = [0.045, -0.002, 0.083] as const
const K9 = [0.02, 0.014, 0.02] as const
const K10 = [0, 0.032, 0.105] as const
const K11 = [0.052, 0.013, 0.016] as const
const K12 = [0.03, 0.014, 0.122] as const
const K13 = [0.017, 0.011, 0.014] as const
const K14 = [0.03, 0.013, 0.106] as const
const K15 = [0.013, 0.0095, 0.01] as const
const K16 = [0, 0.022, 0.113] as const
const K17 = [0, -0.016, 0.133] as const
const K18 = [0.0115, -0.026, 0.121] as const
const K19 = [0.0075, 0.0062, 0.0095] as const
const K20 = [0, -0.04, 0.115] as const
const K21 = [0.0175, 0.006, 0.009] as const
const K22 = [0, -0.053, 0.112] as const
const K23 = [0.016, 0.0065, 0.009] as const
const K24 = [0, -0.0465, 0.123] as const
const K25 = [0.018, 0.0014, 0.0095] as const
const K26 = [0, -0.05, -0.02] as const
const K27 = [0, -0.08, -0.034] as const
const K28 = [0, -0.021, 0.1355] as const // nose tip
const K29 = [0.0085, 0.0075, 0.0078] as const
const K30 = [0.03, -0.033, 0.098] as const // cheek pads beside the mouth
const K31 = [0.015, 0.015, 0.012] as const
const K32 = [0.0175, -0.047, 0.115] as const // mouth corners
const K33 = [0.0035, 0.0035, 0.0045] as const
const K34 = [0, -0.066, 0.119] as const // groove under the lower lip
const K35 = [0.014, 0.0038, 0.006] as const
const K36 = [0, -0.081, 0.109] as const // point of the chin
const K37 = [0.013, 0.01, 0.008] as const
const K40 = [0, -0.012, 0.114] as const // body of the nose, joining it to the face
const K41 = [0.012, 0.021, 0.017] as const
const K42 = [0, -0.027, 0.128] as const // columella, under the tip
const K43 = [0.0065, 0.0048, 0.01] as const
const K44 = [0, 0.01, 0.114] as const // root of the nose between the eyes
const K45 = [0.009, 0.02, 0.012] as const
const K38 = [0.05, -0.072, 0.012] as const // jawline, angle to chin
const K39 = [0.017, -0.092, 0.094] as const

export function headSdf(x: number, y: number, z: number): number {
  const ax = Math.abs(x)
  let d = ell(x, y, z, K0, K1) // cranium
  d = smin(d, ell(x, y, z, K2, K3), 0.03) // face and jaw
  d = smin(d, ell(ax, y, z, K4, K5), 0.016) // angles of the jaw
  d = smin(d, cone(ax, y, z, K38, K39, 0.009, 0.008), 0.014) // jawline
  d = smin(d, ell(x, y, z, K6, K7), 0.015) // chin
  d = smin(d, ell(x, y, z, K36, K37), 0.008)
  d = smin(d, ell(ax, y, z, K8, K9), 0.012) // cheekbones
  d = smin(d, ell(x, y, z, K10, K11), 0.012) // brow ridge
  d = smax(d, -ell(ax, y, z, K12, K13), 0.008) // eye sockets
  d = smin(d, ell(ax, y, z, K14, K15), 0.004) // eyelids
  d = smin(d, cone(x, y, z, K16, K17, 0.005, 0.0065), 0.008) // bridge of the nose
  d = smin(d, ell(x, y, z, K40, K41), 0.008)
  d = smin(d, ell(x, y, z, K44, K45), 0.006)
  d = smin(d, ell(x, y, z, K28, K29), 0.004) // its tip
  d = smin(d, ell(ax, y, z, K18, K19), 0.007) // nostril wings
  d = smin(d, ell(x, y, z, K42, K43), 0.004)
  d = smin(d, ell(ax, y, z, K30, K31), 0.005) // cheeks, a crease where they meet the lips
  d = smin(d, ell(x, y, z, K20, K21), 0.006) // upper lip
  d = smin(d, ell(x, y, z, K22, K23), 0.006) // lower lip
  d = smax(d, -ell(x, y, z, K24, K25), 0.003) // mouth line
  d = smax(d, -ell(ax, y, z, K32, K33), 0.003)
  d = smax(d, -ell(x, y, z, K34, K35), 0.005)
  d = smin(d, cone(x, y, z, K26, K27, 0.045, 0.045), 0.025) // top of the neck: the nape, set back from the jaw
  return d
}

/** The head's surface in direction `dir` from HEAD_CENTRE, lifted `lift` m off it along the ray. */
export function headSurface(dir: THREE.Vector3, lift = 0): THREE.Vector3 {
  const d = dir.clone().normalize(), c = HEAD_CENTRE
  const at = (t: number) => headSdf(c.x + d.x * t, c.y + d.y * t, c.z + d.z * t)
  // March in from outside the head in steps finer than the thinnest feature, then bisect the
  // crossing: the outermost surface, so the nose and lips are kept where they overhang the face.
  let lo = 0.166, hi = 0.17
  while (at(lo) >= 0 && lo > 0.04) { hi = lo; lo -= 0.004 }
  for (let i = 0; i < 12; i++) {
    const m = (lo + hi) / 2
    if (at(m) < 0) lo = m
    else hi = m
  }
  return c.clone().addScaledVector(d, hi + lift)
}

/** Point on the surface nearest the direction of a head-frame point p. */
export const onHead = (p: THREE.Vector3, lift = 0) => headSurface(p.clone().sub(HEAD_CENTRE), lift)

const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const near = (p: THREE.Vector3, x: number, y: number, z: number, r: number) =>
  Math.exp(-((p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2) / (r * r))

// Short cropped hair: the hairline as a height around the head (angle 0 at the front, π at the
// back): high on the forehead, down to short sideburns, up over the ears, low on the nape.
const HAIRLINE: [number, number][] = [
  [0, 0.075], [0.7, 0.068], [1.1, 0.048], [1.32, 0.03], [1.42, -0.004], [1.52, -0.008], [1.6, 0.028],
  [1.95, 0.03], [2.15, -0.03], [2.5, -0.085], [Math.PI, -0.105],
]

/** 0 bare skin .. 1 hair. */
export function hairAmount(p: THREE.Vector3): number {
  const a = Math.abs(Math.atan2(p.x, p.z - 0.01))
  let k = 0
  while (k < HAIRLINE.length - 2 && HAIRLINE[k + 1][0] < a) k++
  const [a0, h0] = HAIRLINE[k], [a1, h1] = HAIRLINE[k + 1]
  const h = h0 + (h1 - h0) * smoothstep(a0, a1, a) + 0.003 * Math.sin(a * 37) * Math.sin(a * 13 + 1)
  return smoothstep(h - 0.003, h + 0.005, p.y)
}

export const HAIR_COLOR = new THREE.Color(0x2e231c)
const FLUSH = new THREE.Color(0xa8604a)
const LIPS = new THREE.Color(0x9a5450)
const STUBBLE = new THREE.Color(0x5a4a40)

const lipsAt = (p: THREE.Vector3) =>
  smoothstep(0.0195, 0.0135, Math.abs(p.x)) * smoothstep(0.0115, 0.0085, Math.abs(p.y + 0.0465)) * smoothstep(0.105, 0.113, p.z)
/** Shaved jaw, upper lip and chin, where a day's stubble shows. */
const stubbleAt = (p: THREE.Vector3, lips: number) =>
  smoothstep(-0.012, -0.034, p.y) * smoothstep(0.02, 0.06, p.z) * (1 - lips) * (1 - near(p, 0, -0.015, 0.14, 0.014))

/** Skin colour across the face: warmer nose, cheeks and ears, lips, a day's stubble, eyebrows, hair. */
function headColor(p: THREE.Vector3, hair: number, skin: THREE.Color): THREE.Color {
  const c = skin.clone()
  const lips = lipsAt(p)
  const flush = 0.2 * near(p, 0, -0.012, 0.145, 0.02) + 0.14 * near(p, Math.abs(p.x) > 0 ? Math.sign(p.x) * 0.047 : 0.047, -0.018, 0.092, 0.024)
  c.lerp(FLUSH, Math.min(0.35, flush))
  c.lerp(LIPS, 0.6 * lips)
  // A faint shadow here; the shader adds the stubble itself as dark specks.
  c.lerp(STUBBLE, 0.18 * stubbleAt(p, lips))
  const brow = smoothstep(0.006, 0.002, Math.abs(p.y - 0.034 + 0.12 * (Math.abs(p.x) - 0.03) ** 2 * 10)) *
    smoothstep(0.01, 0.016, Math.abs(p.x)) * smoothstep(0.054, 0.046, Math.abs(p.x)) * smoothstep(0.095, 0.11, p.z)
  c.lerp(HAIR_COLOR, 0.75 * brow)
  return c.lerp(HAIR_COLOR, 0.92 * hair)
}

/** Oily nose and forehead, moist lips: (shine, stubble) for the skin shader. */
function faceMask(p: THREE.Vector3, hair: number): [number, number] {
  const lips = lipsAt(p)
  const shine = Math.min(1, 0.9 * near(p, 0, 0, 0.14, 0.03) + 0.6 * near(p, 0, 0.05, 0.11, 0.03) + lips) * (1 - hair)
  return [shine, stubbleAt(p, lips) * (1 - hair)]
}

function paint(geo: THREE.BufferGeometry, color: (i: number) => THREE.Color, hair: (i: number) => number, face?: (i: number) => [number, number]) {
  const n = geo.getAttribute('position').count
  const col = new Float32Array(n * 3), h = new Float32Array(n), fm = new Float32Array(n * 2)
  for (let i = 0; i < n; i++) { color(i).toArray(col, i * 3); h[i] = hair(i); if (face) fm.set(face(i), i * 2) }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  geo.setAttribute('hair', new THREE.BufferAttribute(h, 1))
  geo.setAttribute('face', new THREE.BufferAttribute(fm, 2))
}

/** A cupped ear with a narrower lobe, its back edge standing off the head. */
function ear(side: number, skin: THREE.Color) {
  const g = new THREE.SphereGeometry(1, 20, 14)
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const cup = x > 0 ? 0.55 * Math.max(0, 1 - (y * y + z * z) * 1.6) : 0
    const lobe = y < -0.4 ? 1 - (0.35 * (-0.4 - y)) / 0.6 : 1
    p.setXYZ(i, side * (x - cup) * 0.009, y * 0.031, z * 0.019 * lobe)
  }
  if (side < 0) { // mirrored: turn the faces back outwards
    const idx = g.getIndex()!
    for (let i = 0; i < idx.count; i += 3) { const b = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, b) }
  }
  g.rotateX(-0.2).rotateY(-side * 0.3).translate(side * 0.071, -0.006, -0.002)
  g.computeVertexNormals()
  const tone = skin.clone().lerp(FLUSH, 0.18)
  paint(g, () => tone, () => 0)
  return g
}

const built = new Map<number, THREE.BufferGeometry>()

/** Head with ears: vertex colours (skin, stubble, hair) and a `hair` attribute (0 skin .. 1 hair). */
export function riderHead(skin: THREE.Color): THREE.BufferGeometry {
  // Sampling the field takes a while: every rider with this skin shares one build (each gets a copy).
  const key = skin.getHex()
  if (!built.has(key)) built.set(key, buildHead(skin))
  return built.get(key)!.clone()
}

function buildHead(skin: THREE.Color): THREE.BufferGeometry {
  const W = 128, H = 88
  const g = new THREE.SphereGeometry(1, W, H)
  const p = g.getAttribute('position')
  const dir = new THREE.Vector3(), hair = new Float32Array(p.count), colors: THREE.Color[] = [], masks: [number, number][] = []
  for (let i = 0; i < p.count; i++) {
    dir.fromBufferAttribute(p, i)
    const base = headSurface(dir), h = hairAmount(base)
    const s = base.addScaledVector(dir, 0.0025 * h) // the crop stands a little off the scalp
    p.setXYZ(i, s.x, s.y, s.z)
    hair[i] = h
    colors.push(headColor(s, h, skin))
    masks.push(faceMask(s, h))
  }
  g.computeVertexNormals()
  // The sphere's seam has doubled vertices: share their normals so no line shows.
  const nrm = g.getAttribute('normal'), a = new THREE.Vector3(), b = new THREE.Vector3()
  for (let r = 0; r <= H; r++) {
    const i = r * (W + 1), j = i + W
    a.fromBufferAttribute(nrm, i).add(b.fromBufferAttribute(nrm, j)).normalize()
    nrm.setXYZ(i, a.x, a.y, a.z); nrm.setXYZ(j, a.x, a.y, a.z)
  }
  paint(g, i => colors[i], i => hair[i], i => masks[i])
  const parts = [g, ear(-1, skin), ear(1, skin)]
  const merged = mergeGeometries(parts)!
  parts.forEach(x => x.dispose())
  return merged
}

/** Short strands running down the head (along the sphere's v), as a tiling normal map. */
export function hairNormal() {
  const size = 128, height = new Float32Array(size * size), bytes = new Uint8Array(size * size * 4)
  const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s) }
  for (let x = 0; x < size; x++) {
    const off = hash(x) * size
    for (let y = 0; y < size; y++) {
      const strand = hash(x * 31 + Math.floor((y + off) / 14))
      height[y * size + x] = 0.6 * strand + 0.4 * Math.sin((2 * Math.PI * 37 * x) / size + 2 * Math.sin((2 * Math.PI * 3 * y) / size))
    }
  }
  const h = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)]
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = (h(x - 1, y) - h(x + 1, y)) * 0.6, ny = (h(x, y - 1) - h(x, y + 1)) * 0.15
    const l = Math.hypot(nx, ny, 1)
    bytes.set([128 + (127 * nx) / l, 128 + (127 * ny) / l, 128 + 127 / l, 255].map(Math.round), 4 * (y * size + x))
  }
  const map = new THREE.DataTexture(bytes, size, size)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.repeat.set(24, 12)
  map.generateMipmaps = true
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.magFilter = THREE.LinearFilter
  map.needsUpdate = true
  return map
}
