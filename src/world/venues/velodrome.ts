import * as THREE from 'three'
import type { RoutePath } from '../RoutePath'
import type { TerrainField } from '../TerrainMesh'
import { banking, trackEntry } from './layout'
import { frame, local, Structure, Venue } from './structure'

// Coordinates relative to the first finish pass. u points down the straight,
// v to the right, with the infield on the left. OSM 996518170 / 974060621.
const join = 15715
const blue = 0x174e76, cream = 0xf3edda, red = 0xc13e28
const bands = [
  [-5.1,-3.65,0x93948e], [-3.65,-3.04,0x519bbb], [-3.04,-2.96,cream],
  [-2.96,-2.8,0xb7b2a7], [-2.8,-2.72,0x222326], [-2.72,-2.13,0xb7b2a7],
  [-2.13,-2.03,red], [-2.03,0.84,0xb7b2a7], [0.84,0.94,blue],
  [0.94,3,0xb7b2a7], [3,3.12,cream], [3.12,3.82,0x99978c],
]

export function buildVelodrome(site: Venue, path: RoutePath, field: TerrainField) {
  const end = frame(path,path.length)
  const { at, f, p } = local(end.p, end.p.clone().sub(frame(path,path.length-90).p))
  const group = site.chunk(at(-50,-45), 1150)
  group.name = 'Vélodrome André Pétrieux'
  const parts = new Structure()
  const outline: THREE.Vector3[] = []
  for (const side of [1,-1]) {
    for (let i = 0; i <= 32; i++) {
      const t = Math.PI*i/32
      outline.push(at((side > 0 ? 0 : -106) + side*56*Math.sin(t), -45 + side*56*Math.cos(t)))
    }
  }
  site.reserved.add(outline)
  site.reserved.add([at(-62,-124),at(-49,-124),at(-49,-86),at(-62,-86)])
  // Lower the terrain under the banked track. Keep the entrance level.
  field.venueFloor = (x,z) => {
    const u = (x-p.x)*f.x + (z-p.z)*f.z
    const v = (z-p.z)*f.x - (x-p.x)*f.z
    const r = Math.hypot(u-THREE.MathUtils.clamp(u,-106,0), v+45)
    return r < 62 ? p.y-1.85 + Math.max(0, r-49)*0.32 : Infinity
  }

  // Every ridden row follows the same rounded path and crossfall as both bikes.
  // Continue around the untravelled bend only in the mesh, leaving lap distance intact.
  const rows: { axis: ReturnType<typeof frame>; slope: number; d: number; rail: boolean }[] = []
  for (let d = trackEntry; d < path.length; d++) {
    rows.push({ axis: frame(path,d), slope: banking(d), d, rail: d > 15708 || d < 15694 })
  }
  for (let i = 0; i <= 144; i++) {
    const t = Math.PI*i/144
    const axis = local(at(45*Math.sin(t), -45 + 45*Math.cos(t)), at(Math.cos(t),-Math.sin(t)).sub(p))
    rows.push({ axis, slope: Math.sin(t)**2 * Math.tan(Math.PI/12), d: path.length+i, rail: true })
  }
  const merge = frame(path,join)
  const back = rows.at(-1)!.axis
  for (let i = 1; i <= 72; i++) {
    const t = i/72
    const axis = local(back.p.clone().lerp(merge.p,t), back.f.clone().lerp(merge.f,t))
    axis.p.y -= 0.045 * THREE.MathUtils.smoothstep(t,0.5,0.75)
    rows.push({ axis, slope: 0, d: path.length+144+i, rail: i < 50 })
  }
  const pos: number[] = [], colors: number[] = [], indices: number[] = []
  const vertex = (v: THREE.Vector3, color: THREE.Color) => {
    pos.push(v.x,v.y,v.z)
    colors.push(color.r,color.g,color.b)
  }
  const stride = bands.length*2
  rows.forEach(({axis,slope,d,rail},i) => {
    const entrance = d < 15704
    const point = (v: number, y = 0) => axis.at(0,v,0.02 + y + slope*v)
    for (const [a,b,tint] of bands) {
      const color = new THREE.Color(entrance ? (a >= 3 || a <= -3.65 ? 0xdcd9c9 : 0x96948f) : tint)
      if (i%5 === 0) color.multiplyScalar(0.94)
      const k = pos.length/3
      vertex(point(a),color)
      vertex(point(b),color)
      if (i) indices.push(k-stride,k-stride+1,k,k-stride+1,k+1,k)
    }
    if (!i) return
    const prev = rows[i-1]
    for (const v of [-5.1,3.82]) {
      const a = prev.axis.at(0,v,prev.slope*v)
      const b = point(v,-0.02)
      parts.beam(a.clone().setY(a.y-1.75),b.clone().setY(b.y-1.75),3.5,0.09,0x929186)
      if (v < 0 || !rail || !prev.rail) continue
      const panel = Math.floor(i/9)%4
      parts.beam(a.setY(a.y+0.44),b.setY(b.y+0.44),0.94,0.12,panel === 0 ? red : panel === 2 ? blue : cream)
      parts.beam(a.setY(a.y+0.79),b.setY(b.y+0.79),0.085,0.09,0x555e61)
      if (i%3 === 0) parts.box(point(v,1.05),axis.yaw,0.09,0.46,0.09,0x555e61)
    }
  })
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(pos,3))
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const track = new THREE.Mesh(geometry,new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide}))
  track.receiveShadow = true
  track.name = 'Roubaix track'
  group.add(track)

  // Infield turf, pitch stripes, touchlines and goal frames.
  // End the turf behind the outer wall, before the surrounding ground rises.
  const lawn = new THREE.Shape(outline.map(q => new THREE.Vector2(q.x,-q.z)))
  const turf = new THREE.Mesh(new THREE.ShapeGeometry(lawn).rotateX(-Math.PI/2),new THREE.MeshLambertMaterial({color:0x637b42}))
  turf.position.y = p.y-1.56
  turf.receiveShadow = true
  group.add(turf)
  const pitch = local(at(-52,-43,-1.48), at(1,-0.044).sub(p))
  for (let i = 0; i < 14; i++) parts.box(pitch.at(-48.75+i*7.5,0,-0.05),pitch.yaw,7.5,0.1,67,i%2 ? 0x6a8b46 : 0x728f4c)
  for (const side of [-1,1]) {
    parts.box(pitch.at(0,side*32),pitch.yaw,102,0.03,0.16,cream)
    parts.box(pitch.at(side*51,0),pitch.yaw,0.16,0.03,64,cream)
    parts.box(pitch.at(side*51,0,2.44),pitch.yaw,0.13,0.13,7.45,cream)
    for (const v of [-3.66,3.66]) parts.box(pitch.at(side*51,v,1.22),pitch.yaw,0.13,2.44,0.13,cream)
  }
  parts.box(pitch.at(0,0),pitch.yaw,0.16,0.03,64,cream)
  for (let i=0; i<36; i++) {
    const arc = (t: number) => pitch.at(9.15*Math.cos(t),9.15*Math.sin(t))
    parts.beam(arc(i*Math.PI/18),arc((i+1)*Math.PI/18),0.03,0.16,cream)
  }

  // Tribune Raymond Poulidor, OSM 79822888. Keep aisles between seating blocks.
  const stand = local(at(-49.75,12.8), at(1,-0.044).sub(p))
  const s = stand.at
  site.replace([s(-47,-7),s(47,-7),s(47,7),s(-47,7)])
  parts.box(s(0,5.7,2),stand.yaw,91.6,11,0.45,0x887567)
  for (let row = 0; row < 12; row++) {
    const h = 0.58+row*0.39, v = -5.35+row*0.9
    parts.box(s(0,v,(h-3)/2), stand.yaw,91.6,h+3,0.91,0xaba9a0)
    for (let i = 0; i < 162; i++) {
      if (i%18 < 2) continue
      const color = row === 5 || row === 6 ? cream : i%54 < 18 ? red : blue
      parts.box(s((i-81)*0.56,v,h+0.24),stand.yaw,0.5,0.47,0.46,color)
    }
  }
  for (let u=-45; u<=45; u+=9) {
    parts.box(s(u,4,6),stand.yaw,0.24,5.2,0.24,blue)
    parts.box(s(u,-5,4),stand.yaw,0.18,8,0.18,blue)
    parts.beam(s(u,5,6.6),s(u,-6,8),0.2,0.18,blue)
  }
  parts.box(s(0,0,8.2),stand.yaw,93,0.43,13,cream)
  parts.box(s(0,-6.5,8),stand.yaw,93,0.6,0.16,blue)
  parts.addTo(group)
}
