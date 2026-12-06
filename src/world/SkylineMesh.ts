import * as THREE from 'three'
import type { RoutePoint } from '../route/RouteBuilder'
import type { SkylineGrid } from './skyline'

// World convention: three.x = east, three.y = elevation, three.z = -north.

const EARTH_RADIUS_M = 6371008.8
const toRad = (d: number) => (d * Math.PI) / 180
const NEAR_ROUTE_M = 1200 // the streamed terrain covers this; the skyline sinks out of its way
const SINK_M = 80
const SEA_BELOW_M = -1.5 // polders lie a little below sea level; the sea floor is well below

const LOW = new THREE.Color(0x6a8f4c)
const FOREST = new THREE.Color(0x3d5c34)
const ALPINE = new THREE.Color(0x7d8656)
const ROCK = new THREE.Color(0x8a8378)
const SNOW = new THREE.Color(0xeef2f6)
const WATER = new THREE.Color(0x3d6680)

const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Shared with the scene so the haze follows the sky colour and the weather. */
export interface HazeUniforms {
  hazeColor: { value: THREE.Color }
  hazeDensity: { value: number } // per metre
  hazeBase: { value: number } // haze already present at the near edge (matches the scene's fog there)
}

export function hazeUniforms(): HazeUniforms {
  return { hazeColor: { value: new THREE.Color(0xc9dcea) }, hazeDensity: { value: 0.00003 }, hazeBase: { value: 0.1 } }
}

/**
 * The far terrain as one mesh in world coordinates (same projection as the route). Near the
 * route it is sunk below the road, where the streamed terrain takes over; it is drawn in its
 * own pass behind the near world (see WorldScene), so it never cuts through it.
 */
export function buildSkylineMesh(grid: SkylineGrid, route: RoutePoint[], haze: HazeUniforms): THREE.Mesh {
  // buildRoute anchors x/z at the middle waypoint.
  const mid = route[Math.floor(route.length / 2)]
  const cosLat0 = Math.cos(toRad(mid.lat))
  const coarse = route.filter((_, i) => i % 20 === 0) // ~200 m apart
  const { rows, cols } = grid
  const pos = new Float32Array(rows * cols * 3)
  const col = new Float32Array(rows * cols * 3)
  const water = new Uint8Array(rows * cols)

  for (let r = 0; r < rows; r++) {
    const lat = grid.south + ((grid.north - grid.south) * r) / (rows - 1)
    const north = mid.z + EARTH_RADIUS_M * toRad(lat - mid.lat)
    for (let c = 0; c < cols; c++) {
      const lon = grid.west + ((grid.east - grid.west) * c) / (cols - 1)
      const east = mid.x + EARTH_RADIUS_M * toRad(lon - mid.lon) * cosLat0
      const i = r * cols + c
      let h = grid.heights[i]
      if (h < SEA_BELOW_M) {
        water[i] = 1 // sea (the tiles carry the sea floor): a flat surface at sea level
        h = 0
      }
      let near = Infinity
      for (const p of coarse) near = Math.min(near, (p.x - east) ** 2 + (p.z - north) ** 2)
      h -= SINK_M * (1 - smoothstep(NEAR_ROUTE_M * 0.5, NEAR_ROUTE_M, Math.sqrt(near)))
      pos.set([east, h, -north], i * 3)
    }
  }

  const idx = new Uint32Array((rows - 1) * (cols - 1) * 6)
  let k = 0
  for (let r = 0; r < rows - 1; r++)
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c
      const b = a + 1
      const d = a + cols
      const e = d + 1
      // Counter-clockwise seen from above (y up, z = -north).
      idx.set([a, b, d, b, e, d], k)
      k += 6
    }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setIndex(new THREE.BufferAttribute(idx, 1))
  geo.computeVertexNormals()

  // Colour by altitude like the near terrain, bare rock on steep faces, water flat blue-grey.
  const normals = geo.getAttribute('normal')
  const c = new THREE.Color()
  for (let i = 0; i < rows * cols; i++) {
    const y = grid.heights[i]
    if (water[i]) {
      c.copy(WATER)
    } else {
      c.copy(LOW).lerp(FOREST, smoothstep(400, 900, y)).lerp(ALPINE, smoothstep(1800, 2150, y))
      c.lerp(ROCK, Math.max(smoothstep(2150, 2450, y), smoothstep(0.82, 0.6, normals.getY(i))))
      c.lerp(SNOW, smoothstep(2550, 2850, y) * smoothstep(0.55, 0.75, normals.getY(i)))
    }
    col.set([c.r, c.g, c.b], i * 3)
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  geo.computeBoundingSphere()

  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, fog: false })
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, haze)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 hazeColor;\nuniform float hazeDensity;\nuniform float hazeBase;')
      .replace('#include <fog_fragment>', `#include <fog_fragment>
        float hazeAmount = hazeBase + (1.0 - hazeBase) * (1.0 - exp(-length(vViewPosition) * hazeDensity));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor, clamp(hazeAmount, 0.0, 1.0));`)
  }
  const mesh = new THREE.Mesh(geo, mat)
  mesh.frustumCulled = false
  return mesh
}
