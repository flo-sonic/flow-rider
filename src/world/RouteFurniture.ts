import * as THREE from 'three'
import { BuildingIndex, type XZ } from './buildings'
import { routeProjection, type RoutePoint } from '../route/RouteBuilder'
import { valueNoise } from './noise'
import { endOf } from './environment/Scenery'
import type { RoutePath } from './RoutePath'
import type { TerrainField } from './TerrainMesh'
import type { Barrier, Sign } from './roadside'

type Blocked = (x: number, z: number, margin: number) => boolean
type Part = { matrix: THREE.Matrix4; color: number }
type Cell = { x: number; z: number; parts: Part[]; mesh?: THREE.InstancedMesh }
const V = THREE.Vector3
function square(x: number, z: number, r: number) {
  return [{x:x-r,z:z-r}, {x:x+r,z:z-r}, {x:x+r,z:z+r}, {x:x-r,z:z+r}]
}

/** Reserve signs and verified anchors before the village pass. Other furniture
 * yields to buildings, walks and yards. Rebuild the latter on late footprint loads. */
export class RouteFurniture {
  readonly group = new THREE.Group()
  readonly reserved: BuildingIndex
  readonly hedge: { x: number; z: number; kind: 'scrub'; size: number }[] = []
  private cells: Cell[] = []
  private box?: THREE.BoxGeometry
  private material?: THREE.MeshLambertMaterial
  private obstacles = new BuildingIndex([])
  private anchors: { point: THREE.Vector3; heading: number }[] = []

  constructor(private path: RoutePath, private field: TerrainField, route: RoutePoint[], signs: Sign[], private barriers: Barrier[]) {
    const rings = signs.map(s => {
      const p = this.at(s.distanceM, s.side, 1.7)
      return square(p.x, p.z, 1.3)
    })
    const project = routeProjection(route)
    const scenery = field.landscape!.scenery!
    for (const l of scenery.landmarks) {
      const {x,z:north} = project(l.lat, l.lon)
      const z = -north
      const gap = field.distanceToEdge(x, z, 220)
      if (scenery.source.confidence !== 'verified' || gap < l.exclusionM + 1 || gap > 200 ||
          field.landscape!.water(x,z) > 0.3 || new BuildingIndex(rings).blocked(x,z,l.exclusionM)) continue
      rings.push(square(x,z,l.exclusionM))
      this.anchors.push({point:new V(x,field.surfaceAt(x,z),z), heading:l.heading * Math.PI / 180})
    }
    this.reserved = new BuildingIndex(rings)
  }

  private at(m: number, side: number, offset: number) {
    const p = new V(), t = new V()
    this.path.sample(m, p, t)
    return p.addScaledVector(new V(-t.z,0,t.x).normalize(),side * (this.field.landscape!.roadHalfWidth(m) + offset))
  }

  blocked(x: number, z: number, margin: number) {
    return this.reserved.blocked(x,z,margin) || this.obstacles.blocked(x,z,margin)
  }

  build(blocked: Blocked) {
    this.dispose()
    const field = this.field, map = field.landscape!
    const rings: XZ[][] = []
    const cells = new Map<string, Cell>()
    const up = new V(0,1,0)
    function beam(a: THREE.Vector3, b: THREE.Vector3, width: number, color: number) {
      const dir = b.clone().sub(a)
      const center = a.clone().lerp(b, 0.5)
      const key = Math.floor(center.x / 160) + ',' + Math.floor(center.z / 160)
      const scale = new V(width,dir.length(),width)
      const matrix = new THREE.Matrix4().compose(center,new THREE.Quaternion().setFromUnitVectors(up,dir.normalize()),scale)
      if (!cells.has(key)) cells.set(key, { x: center.x, z: center.z, parts: [] })
      cells.get(key)!.parts.push({matrix,color})
    }
    const lift = (p: THREE.Vector3, y: number) => p.clone().addScaledVector(up,y)
    for (const {point,heading} of this.anchors) {
      const arm = new V(Math.cos(heading),0,Math.sin(heading))
      beam(lift(point,-0.2),lift(point,2.4),0.17,0x684732)
      beam(lift(point,1.8).addScaledVector(arm,-0.65),lift(point,1.8).addScaledVector(arm,0.65),0.14,0x684732)
    }
    for (const line of map.scenery!.lines) {
      const timber = line.asset === 'timber'
      const clear = (p: THREE.Vector3) => field.distanceToEdge(p.x,p.z,14) > (timber ? 2 : 1.2) &&
        map.water(p.x,p.z) < 0.3 && !blocked(p.x,p.z,1) && !this.reserved.blocked(p.x,p.z,1)
      let last: THREE.Vector3 | undefined
      for (let m = line.from; m < endOf(line,this.path.length); m += line.spacing) {
        const p = this.at(m,line.side,line.offset)
        const y = field.surfaceAt(p.x,p.z)
        if (!clear(p) || Math.abs(y-p.y) > 1.2 ||
            this.barriers.some(b => b.side === line.side && m >= b.fromM-3 && m <= b.toM+3)) {
          last = undefined
          continue
        }
        p.y = y
        if (line.asset === 'hedge') {
          const patch = valueNoise(p.x / 7, p.z / 7, 45)
          if (patch < -0.23 || map.bare(p.x,p.z) > 0.3 || field.distanceToEdge(p.x,p.z,14) < 3) continue
          this.hedge.push({ x: p.x, z: p.z, kind: 'scrub', size: 0.68 + patch * 0.34 })
          rings.push(square(p.x,p.z,0.85))
          continue
        }
        rings.push(square(p.x,p.z,0.18))
        if (timber) {
          beam(lift(p,-0.2),lift(p,1.04),0.13,0x654b36)
          if (last && last.distanceTo(p) <= 5 && [0.25,0.5,0.75].every(f=>clear(p.clone().lerp(last!,f)))) {
            for (const h of [0.41,0.83]) beam(lift(last,h),lift(p,h),0.105,0x957052)
            rings.push(square((last.x+p.x)/2,(last.z+p.z)/2,1.1))
          }
          last = p
        } else if (line.asset === 'snowPole') {
          beam(lift(p,-0.2),lift(p,1.7),0.07,0xe8a139)
          beam(lift(p,1.7),lift(p,2.05),0.075,0xd94725)
        } else {
          beam(lift(p,-0.2),lift(p,0.95),0.135,0xe6e1d4)
          beam(lift(p,0.95),lift(p,1.24),0.14,0x23252a)
          beam(lift(p,1.04),lift(p,1.15),0.145,line.side===1 ? 0xdf4823 : 0xf2eed9)
        }
      }
    }
    this.obstacles = new BuildingIndex(rings)
    if (!cells.size) return
    this.cells = [...cells.values()]
    this.box = new THREE.BoxGeometry()
    this.material = new THREE.MeshLambertMaterial()
  }

  // Keep the compact placement plan for exclusions. Upload only nearby cells.
  update(x: number, z: number, budget = 2) {
    for (const cell of this.cells) {
      const distance = Math.hypot(cell.x - x, cell.z - z)
      if (cell.mesh && distance > 850) {
        this.group.remove(cell.mesh)
        cell.mesh.dispose()
        cell.mesh = undefined
      }
      if (cell.mesh || distance > 730 || (distance > 360 && budget <= 0)) continue
      budget--
      const { parts } = cell
      const mesh = cell.mesh = new THREE.InstancedMesh(this.box!,this.material!,parts.length)
      parts.forEach(({matrix,color},i) => { mesh.setMatrixAt(i,matrix); mesh.setColorAt(i,new THREE.Color(color)) })
      mesh.computeBoundingSphere()
      mesh.userData.center = mesh.boundingSphere!.center
      mesh.userData.radius = 380 + mesh.boundingSphere!.radius
      mesh.castShadow = mesh.receiveShadow = true
      this.group.add(mesh)
    }
  }

  dispose() {
    this.box?.dispose()
    this.material?.dispose()
    for (const cell of this.cells) cell.mesh?.dispose()
    this.cells = []
    this.hedge.length = 0
    this.obstacles = new BuildingIndex([])
    this.group.clear()
  }
}
