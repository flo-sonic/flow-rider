import * as THREE from 'three'
import { valueNoise } from './noise'
import type { TerrainField } from './TerrainMesh'

// The DEM spans the entire hillside, including the road. Reconstruct the
// exposed uphill face between the shoulder and the first intact slope.
// Consecutive road chunks evaluate the same section at their shared endpoint.
interface Section {
  d: number; x: number; z: number; y: number; u: number; v: number
  foot: number; patch: number; top: number; index?: number
}

export class RockCut {
  private positions: number[] = []
  private colours: number[] = []
  private uv: number[] = []
  private faces: number[] = []
  private previous = new Map<number, Section>()

  constructor(private field: TerrainField, private material: THREE.Material) {}

  section(d: number, x: number, z: number, y: number, nx: number, nz: number, side: number, half: number) {
    const map = this.field.landscape!
    const pale = map.karst || map.limestone
    const u = nx * side, v = nz * side
    const rise = map.elevation(x + 24 * u, z + 24 * v) - map.elevation(x, z)
    const patch = valueNoise(d / 29, side, 131)
    // Loose limestone forms low banks on shallower slopes above the
    // forest. Keep their height constrained by the actual terrain below.
    const scree = map.limestone && y > map.style.bareStart
    const exposure = THREE.MathUtils.smoothstep(rise + 4 * patch, map.karst || scree ? 4 : 7, scree ? 12 : 18)
    const start = this.previous.get(side)

    const foot = half + 1.65 + 1.1 * (1 + valueNoise(d / 12, side, 90))
    const back = foot + 11
    const bx = x + back * u, bz = z + back * v
    // Use the *rendered* hillside as a ceiling. A steep DEM on its own
    // may indicate a higher switchback on the other side of a flat bench.
    let top = 0
    if (exposure > 0 && map.built(bx, bz) < .16 && map.water(bx, bz) < .15) {
      const room = this.field.distanceToEdge(bx, bz, 26) - (back - foot)
      const height = this.field.surfaceAt(bx, bz) - y
      const taper = THREE.MathUtils.smoothstep(room, 1.5, 3.25)
      top = Math.min(7, Math.max(0, height - .45)) * exposure * taper
    }
    const row: Section = { d, x, z, y, u, v, foot, patch, top }
    this.previous.set(side, row)
    // Keep an unexposed section at each end to bury the cut. Skip flat
    // stretches entirely, including their geometry and height queries.
    if (!start || Math.max(start.top, top) < .45) return
    const a = start.index ?? this.emit(start, side, pale)
    const b = this.emit(row, side, pale)
    row.index = b
    for (let j = 0; j < 6; j++) {
      const p = a + j, q = b + j
      this.faces.push(p, q, p + 1, p + 1, q, q + 1)
    }
  }

  private emit(row: Section, side: number, pale: boolean) {
    const { d, x, z, y, u, v, foot, patch, top } = row
    const k = this.positions.length / 3
    let along = 0, lastOff = foot, lastY = y
    for (let j = 0; j <= 6; j++) {
      const t = j / 6
      const fracture = valueNoise(d / 3.9, j * .7, side * 713)
      const off = j === 6 ? foot + 11 : foot + 5.5 * t * t + .66 * fracture
      const a = x + off * u, b = z + off * v
      const level = j === 0 || j === 6 || top < .45 ? this.field.surfaceAt(a, b) - .65
        : y - .36 + top * t * 1.12 + Math.min(.95, top * .22) * fracture
      this.positions.push(a, level, b)
      // Follow the face over its lip. Using elevation as the second UV
      // coordinate stretches rock across the whole width of a flat ledge.
      along += Math.hypot(level - lastY, off - lastOff)
      this.uv.push(d / 6.7 + .13 * t, along / 5 + .18 * patch)
      lastOff = off
      lastY = level
      const shade = (.72 + .26 * t + .28 * fracture) * (pale ? 1.16 : .85)
      this.colours.push(shade * 1.28, shade * 1.65, shade * 2.15)
    }
    return k
  }

  addTo(group: THREE.Group) {
    if (!this.faces.length) return
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colours, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    geo.setIndex(this.faces)
    geo.computeVertexNormals()
    const mesh = new THREE.Mesh(geo, this.material)
    mesh.name = 'rock-cut'
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
  }
}
