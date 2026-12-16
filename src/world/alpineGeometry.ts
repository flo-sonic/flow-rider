import * as THREE from 'three'
import { rng } from './noise'

/** One jointed block or a small outcrop, long axis along the contour.
 * Keep deep roots so the downhill faces intersect the terrain. */
export function schist(outcrop = false) {
  const pos: number[] = [], colors: number[] = []
  const random = rng(outcrop ? 715 : 209)
  const base = new THREE.Color(outcrop ? 0xddd8cc : 0xb9ac98)
  const uv: number[] = []
  type Point = [number, number, number]
  function face(a: Point, b: Point, c: Point, tone: number) {
    for (const p of [a, b, c]) {
      pos.push(...p)
      if (outcrop) uv.push(p[0] * 0.62 + p[2] * 0.34, p[1] * 0.51 - p[0] * 0.16 - p[2] * 0.33)
      const light = tone * Math.max(0.28, 0.78 + 0.24 * p[1])
      colors.push(base.r * light, base.g * light, base.b * light)
    }
  }
  function block(x: number, z: number, width: number, height: number, depth: number) {
    const rings: Point[][] = []
    const sides = 6
    const radius = Array.from({ length: sides }, () => 0.79 + random() * 0.26)
    for (const y of [-1.3, 0.22, 1]) {
      const row: Point[] = []
      for (let j = 0; j < sides; j++) {
        const angle = j * 2 * Math.PI / sides
        const r = radius[j] * (y === 1 ? 0.27 + 0.39 * random() : 1)
        const u = r * Math.cos(angle), v = r * Math.sin(angle)
        row.push([x + width * (u + 0.31 * y), height * (y + u * 0.34 - v * 0.39 + random() * 0.19), z + v * depth])
      }
      rings.push(row)
    }
    for (let j = 0; j < sides; j++) {
      const k = (j + 1) % sides
      for (let i = 0; i < 2; i++) {
        const [a, b] = [rings[i], rings[i + 1]]
        const tone = 0.73 + random() * 0.32
        face(a[j], b[j], a[k], tone)
        face(b[j], b[k], a[k], tone * 0.95)
      }
      face(rings[2][j], [x + width * 0.31, height * 1.14, z], rings[2][k], 1.08)
    }
  }
  if (outcrop) {
    block(-0.31, 0, 0.69, 0.96, 0.75)
    block(0.47, 0.04, 0.53, 0.72, 0.8)
    block(0.06, 0.56, 0.54, 0.42, 0.46)
    block(-0.54, 0.64, 0.34, 0.26, 0.36)
  } else block(0, 0, 0.53, 0.53, 0.44)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  if (outcrop) geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.computeVertexNormals()
  return geo
}

export type Species = 'spruce' | 'larch' | 'broadleaf'

/** Actual wood inside the painted crown. Keep the same 11 m reference height,
 * rotation, gust phase and branch envelope in both representations. */
export function treeFrame(species: Species,
  branch?: (root: THREE.Vector3, tip: THREE.Vector3, t: number, light: number) => void, natural = false) {
  const broad = species === 'broadleaf', sparse = species === 'larch'
  const random = rng(broad ? 91 : sparse ? 73 : 13)
  const pos: number[] = [], colors: number[] = []
  const bark = new THREE.Color(0x876745)
  function vertex(v: THREE.Vector3, color: THREE.Color, light: number) {
    pos.push(v.x, v.y, v.z)
    colors.push(color.r * light, color.g * light, color.b * light)
  }
  // Tapered stem extends into the ground even on steep slopes.
  const trunk = new THREE.CylinderGeometry(0.035, broad ? 0.21 : 0.156, 10.1, 7, 1, true)
    .translate(0, 4.65, 0).toNonIndexed()
  const v = new THREE.Vector3()
  for (let i = 0; i < trunk.attributes.position.count; i++) {
    v.fromBufferAttribute(trunk.attributes.position, i)
    vertex(v, bark, 0.78 + random() * 0.35)
  }
  const count = broad ? 24 : sparse ? 30 : 46
  for (let i = 0; i < count; i++) {
    const t = (i + random()) / count
    const h = (broad ? 3.2 : sparse ? 2.85 : natural ? 3.05 : 2.05) + t * (broad ? 5.3 : natural ? 7.25 : 7.5)
    const angle = 2.4 * i + random() * 0.45
    const reach = (broad ? 3.05 * Math.sin(0.53 + t * 2.22) : 2.24 * (1 - 0.86 * t)) * (0.65 + random() * 0.35)
    const fall = broad ? 1.65 : -0.45 * reach + random() * 0.53
    const point = (r: number, side: number, y: number) => new THREE.Vector3(
      reach * (r * Math.cos(angle) - side * Math.sin(angle)), h + fall * r + y,
      reach * (r * Math.sin(angle) + side * Math.cos(angle)))
    const root = point(0, 0, 0), tip = point(1, 0, 0)
    const joint = point(0.56, 0, 0.12)
    const light = 0.65 + 0.45 * random()
    branch?.(root, tip, t, light)
    vertex(root, bark, 0.65)
    vertex(point(0, 0, -0.075), bark, 0.48)
    vertex(joint, bark, 0.91)
    // Thin outer twig; the foliage itself is in crownCards.
    vertex(joint, bark, 0.8)
    vertex(point(0.56, 0, 0.06), bark, 0.6)
    vertex(tip, bark, 0.9)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  return geo
}

/** Foliage sprays on the branches of treeFrame for trees near the rider,
 * each lying along its bough and tilted up, around two lit core panels.
 * A third panel or a standing card per spray cost 2–4 ms per frame at 8 km. Normals point away from the crown's core
 * for soft volume shading; the vertex colour carries the inner shade. */
export function crownCards(species: Species, natural = false, includeCore = true) {
  const centres: number[] = []
  const broad = species === 'broadleaf', sparse = species === 'larch'
  const random = rng(broad ? 17 : sparse ? 29 : 37)
  const pos: number[] = [], normal: number[] = [], uv: number[] = [], colors: number[] = []
  const core = new THREE.Vector3(0, broad ? 6.1 : 5.2, 0)
  const top = broad ? 9.6 : 10.9
  const up = new THREE.Vector3(0, 1, 0)
  const outward = new THREE.Vector3(), corner = new THREE.Vector3()
  function card(centre: THREE.Vector3, along: THREE.Vector3, across: THREE.Vector3, length: number, width: number, light: number) {
    const quad = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]
    for (const [a, b] of quad) {
      corner.copy(centre).addScaledVector(along, a * length / 2).addScaledVector(across, b * width / 2)
      if (!includeCore) centres.push(centre.x, centre.y, centre.z)
      pos.push(corner.x, corner.y, corner.z)
      uv.push(0.5 + (a + 1) / 4, 0.5 + (b + 1) / 4)
      outward.subVectors(corner, core)
      outward.y *= broad ? 0.8 : 0.45
      outward.y += broad ? 0.9 : 1.1
      outward.normalize()
      normal.push(outward.x, outward.y, outward.z)
      // Darker toward the trunk and under the crown.
      const radial = Math.hypot(corner.x, corner.z) / (broad ? 3.6 : 2.6)
      const shade = light * (0.42 + 0.5 * Math.min(1, radial)) * (0.8 + 0.32 * Math.min(1, corner.y / top))
      colors.push(shade, shade, shade)
    }
  }
  const dir = new THREE.Vector3(), flat = new THREE.Vector3(), centre = new THREE.Vector3()
  treeFrame(species, (root, tip, t, light) => {
    dir.subVectors(tip, root)
    const reach = dir.length()
    dir.normalize()
    flat.crossVectors(dir, up).normalize()
    const stops = broad ? [0.55, 0.82, 1.02] : sparse ? [0.38, 0.7, 0.98] : [0.32, 0.64, 0.94]
    for (const u of stops) {
      centre.copy(root).lerp(tip, u)
      if (broad) {
        for (let k = 0; k < 2; k++) {
          const a = new THREE.Vector3(random() - 0.5, random() - 0.3, random() - 0.5).normalize()
          const b = new THREE.Vector3().crossVectors(a, dir).normalize()
          const size = 1.5 + random() * 0.9
          card(centre.clone().addScaledVector(a, 0.3), a, b, size, size, light)
        }
        continue
      }
      const length = (sparse ? 0.95 : 0.85) + reach * (sparse ? 0.45 : 0.5) * (1.1 - u * 0.3)
      const width = length * (sparse ? 0.62 : 0.72)
      const tilt = 0.32 + random() * 0.3
      const lying = flat.clone().lerp(up, tilt).normalize()
      card(centre, dir, lying, length, width, light * (1.02 + 0.1 * t))
    }
  }, natural)
  // Only the offline bake needs these. Runtime trees already have a persistent crown.
  // Core: two lit panels with the painted crown (left half of the atlas),
  // slightly inside the far planes' outline, so the crown stays dense.
  if (includeCore) for (let k = 0; k < 2; k++) {
    const angle = k * Math.PI / 2 + 0.3
    const ca = Math.cos(angle), sa = Math.sin(angle)
    const rows = 4, cols = 4
    const at = (i: number, j: number) => {
      const v = j / rows, x = (i / cols - 0.5)
      const width = broad ? 8 : (v > 0.75 ? 0.19 + (1 - v) * 4 * 0.56 : v > 0.5 ? 0.75 + (0.75 - v) * 4 * 0.25 : 1) * 5.7
      return { v, x, p: new THREE.Vector3(x * width * 0.9 * ca, v * 11, x * width * 0.9 * sa) }
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      for (const [di, dj] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
        const { v, x, p } = at(i + di, j + dj)
        pos.push(p.x, p.y, p.z)
        uv.push((0.5 + x) * 0.5, v)
        outward.set(p.x, (p.y - core.y) * 0.4 + 1.2, p.z).normalize()
        normal.push(outward.x, outward.y, outward.z)
        const shade = 0.62 + 0.38 * Math.min(1, Math.abs(x) * 2.4)
        colors.push(shade, shade, shade)
      }
    }
  }
  // Leader and the youngest whorls at the top.
  for (let k = 0; k < 3; k++) {
    const a = new THREE.Vector3(Math.cos(k * 2.1), 0, Math.sin(k * 2.1))
    if (broad) card(new THREE.Vector3(a.x * 0.5, top - 1.1, a.z * 0.5), a.clone().add(up).normalize(),
      new THREE.Vector3(-a.z, 0, a.x), 2.4, 2.2, 1.05)
    else card(new THREE.Vector3(0, top - 1.35, 0), up, a, 2.6, 1.15 - k * 0.15, 1.08)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  if (!includeCore) geo.setAttribute('sprayCentre', new THREE.Float32BufferAttribute(centres, 3))
  return geo
}

/** A fallen trunk 1 m long along x, radius 0.2 m, half sunk, with two broken
 * branch stubs. Scaled per instance to length and girth. */
export function fallenLog() {
  const bark = new THREE.Color(0x8a7a66), wood = new THREE.Color(0xb59a74), moss = new THREE.Color(0x6f7d3c)
  const parts = [
    new THREE.CylinderGeometry(0.17, 0.21, 1, 9, 1).rotateZ(Math.PI / 2),
    new THREE.CylinderGeometry(0.03, 0.05, 0.5, 5, 1).rotateZ(-0.9).translate(0.12, 0.25, 0.06),
    new THREE.CylinderGeometry(0.025, 0.04, 0.4, 5, 1).rotateX(0.8).rotateZ(0.4).translate(-0.22, 0.18, -0.1),
  ].map(g => g.toNonIndexed())
  const pos: number[] = [], colors: number[] = []
  const v = new THREE.Vector3()
  parts.forEach((g, k) => {
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i)
      pos.push(v.x, v.y - 0.06, v.z)
      // Cut faces at both ends of the trunk show pale wood; moss darkens the top.
      const end = k === 0 && Math.abs(v.x) > 0.49 && Math.hypot(v.y, v.z) < 0.16
      const c = end ? wood.clone() : bark.clone().lerp(moss, k === 0 && v.y > 0.1 ? 0.7 : 0)
        .multiplyScalar(0.75 + 0.35 * Math.sin(i * 1.7) ** 2)
      colors.push(c.r, c.g, c.b)
    }
  })
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  return geo
}
