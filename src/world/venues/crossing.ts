import * as THREE from 'three'
import { routeProjection, type RoutePoint } from '../../route/RouteBuilder'
import { CONCRETE, WEATHERED, PIER_BELOW_M, PIER_TIDE_M, PIER_GROW_M, PIER_ABOVE_M } from '../piers'
import type { RoutePath } from '../RoutePath'
import type { TerrainField } from '../TerrainMesh'
import { channels, deckHeight } from './layout'
import { frame, Structure, Venue } from './structure'
import { turbines } from './turbines'

const zinc = 0xb5c2c5, steel = 0x455b68, oxide = 0xb34927

function machinery(site: Venue, parts: Structure, axis: ReturnType<typeof frame>, terminal: boolean) {
  const { at, yaw } = axis
  const side = terminal ? 19.75 : 21
  const length = terminal ? 10 : 9, width = 10
  // Allow for projections and the irregular end-house footprints.
  const a = length / 2 + 2.5, b = width / 2 + 1
  site.replace([at(-a,side-b), at(a,side-b), at(a,side+b), at(-a,side+b)])
  const bottom = -deckHeight - PIER_BELOW_M
  const base = -deckHeight + PIER_ABOVE_M
  const slab = (lo: number, hi: number, grow: number, color: number) =>
    parts.box(at(0,side,(lo+hi)/2), yaw, length+grow*2, hi-lo, width+grow*2, color)
  slab(bottom, base, PIER_GROW_M, CONCRETE)
  slab(bottom, -deckHeight + PIER_TIDE_M, PIER_GROW_M + 0.03, WEATHERED)
  slab(base, 1, 0, CONCRETE)
  slab(1, 6, 0, 0xd6d6c9)
  slab(4, 5.3, 0.04, 0x304350)
  slab(6, 6.35, 0.35, zinc)
  for (const i of [-3,-1,1,3]) parts.box(at(i,side-width/2-0.07,4.6), yaw, 0.13, 1.5, 0.12, zinc)
  // Cross head and paired legs beneath the road and service carriageway.
  parts.box(at(0,7,-2), yaw, 5, 1.6, 25, CONCRETE)
  for (const v of [0,10]) {
    parts.box(at(0,v,(bottom-2)/2), yaw, 4, -2-bottom, 4, CONCRETE)
    parts.box(at(0,v,bottom+(PIER_BELOW_M+PIER_TIDE_M)/2), yaw, 4.06, PIER_BELOW_M+PIER_TIDE_M, 4.06, WEATHERED)
  }
  if (!terminal) for (const s of [-1,1]) {
    parts.box(at(4*s,15.8,4.8), yaw, 1, 11, 1.1, steel)
    parts.box(at(4*s,15.8,9), yaw, 1.2, 6.2, 1.3, oxide)
    parts.box(at(4*s,15.8,12.2), yaw, 1.35, 0.4, 1.45, zinc)
  }
}

export function buildCrossing(site: Venue, path: RoutePath) {
  for (const c of channels) {
    const pitch = (c.last - c.first) / c.gates
    for (let first = 0; first < c.gates; first += 6) {
      const last = Math.min(first + 6, c.gates)
      const lo = first ? c.first + first * pitch : c.from
      const hi = last === c.gates ? c.to : c.first + last * pitch
      const group = site.chunk(frame(path, (lo+hi)/2).p, 1600)
      group.name = 'Oosterschelde'
      group.userData.gates = last - first
      const parts = new Structure()
      for (let d = lo; d < hi; d += 4) {
        const a = frame(path,d).at, b = frame(path,Math.min(hi,d+4)).at
        site.reserved.add([a(0,-6), b(0,-6), b(0,26), a(0,26)])
        parts.beam(a(0,4.6,-0.8), b(0,4.6,-0.8), 1.5, 18.6, CONCRETE)
        parts.beam(a(0,9.2,-0.05), b(0,9.2,-0.05), 0.06, 7.5, 0x686967)
        for (const side of [-4.18,4.18,13.4]) {
          parts.beam(a(0,side,0.12), b(0,side,0.12), 0.4, 0.42, CONCRETE)
          parts.beam(a(0,side,0.74), b(0,side,0.74), 0.25, 0.16, zinc)
          parts.beam(a(0,side,1.14), b(0,side,1.14), 0.09, 0.12, steel)
          parts.beam(a(0,side,0.3), a(0,side,1.15), 0.11, 0.13, steel)
        }
      }
      if (!first && c !== channels[0]) machinery(site, parts, frame(path,c.from), true)
      if (last === c.gates) {
        machinery(site, parts, frame(path,c.to), true)
        machinery(site, parts, frame(path,c.last), false)
      }
      for (let i = first; i < last; i++) {
        const d = c.first + pitch*i
        machinery(site, parts, frame(path,d), false)
        const { at, yaw } = frame(path, d + pitch/2)
        const span = pitch - 7
        parts.box(at(0,19,0.2), yaw, span, 8, 1.1, 0x425968)
        for (const y of [-3,0,4]) parts.box(at(0,18.3,y), yaw, span, 0.45, 0.8, steel)
        for (let j = 0; j < 8; j++) {
          const u = span * (j/8 - 0.5)
          parts.beam(at(u,18,j%2*4), at(u+span/8,18,4-j%2*4), 0.34, 0.4, zinc)
          parts.box(at(u,18,4.6), yaw, 0.08, 1.15, 0.08, 0xd39738)
        }
        parts.box(at(0,18,5.15), yaw, span, 0.09, 0.1, 0xd39738)
      }
      parts.addTo(group)
    }
  }
}

export function buildTurbines(site: Venue, points: RoutePoint[], field: TerrainField) {
  const project = routeProjection(points)
  const mid = points[Math.floor(points.length/2)]
  const group = site.chunk(new THREE.Vector3(mid.x, mid.elevationM, -mid.z), 6500)
  group.name = 'Wind farms'
  const mat = new THREE.MeshLambertMaterial({ color: 0xe9ebe9, side: THREE.DoubleSide })
  const towers = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.7,3,1,10), mat, turbines.length)
  const vertices: number[] = []
  for (let blade = 0; blade < 3; blade++) {
    const angle = 2*Math.PI*blade/3
    for (const [x,y] of [[-0.022,0],[0.06,0.23],[0.025,0],[-0.022,0],[0,1],[0.06,0.23]]) {
      vertices.push(x*Math.cos(angle)-y*Math.sin(angle), x*Math.sin(angle)+y*Math.cos(angle), 0)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices,3))
  geo.computeVertexNormals()
  const rotors = new THREE.InstancedMesh(geo, mat, turbines.length)
  const nacelles = new Structure()
  const hubs = turbines.map(([,lat,lon,height,diameter],i) => {
    const {x,z} = project(lat,lon)
    const y = field.surfaceAt(x,-z)
    towers.setMatrixAt(i, new THREE.Matrix4().makeScale(1,height+4,1).setPosition(x,y+height/2-2,-z))
    nacelles.box(new THREE.Vector3(x,y+height,-z), 0, 4,4,9,0xdddddc)
    site.reserved.add([{x:x-4,z:-z-4},{x:x+4,z:-z-4},{x:x+4,z:-z+4},{x:x-4,z:-z+4}])
    return { position: new THREE.Vector3(x,y+height,-z+4.6), radius: diameter/2, scale: new THREE.Vector3().setScalar(diameter/2) }
  })
  nacelles.addTo(group)
  group.add(towers,rotors)
  group.userData.turbines = towers.count
  let time = 0
  const matrix = new THREE.Matrix4()
  site.update = dt => {
    time += dt
    if (!group.visible) return
    hubs.forEach(({position,radius,scale},i) => {
      matrix.makeRotationZ(i*0.7 + time*43/radius).scale(scale).setPosition(position)
      rotors.setMatrixAt(i,matrix)
    })
    rotors.instanceMatrix.needsUpdate = true
  }
  site.update(0)
}
