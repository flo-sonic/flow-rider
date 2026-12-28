import { waterShader } from './water'
import { applyGeology, mountainFaces } from './geology'
import * as THREE from 'three'
import type { RoutePoint } from '../route/RouteBuilder'
import type { Landscape } from './Landscape'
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
const RIDGE = new THREE.Color(0x546a82)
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
 * Far terrain in route coordinates. Lower the surface where local tiles take over.
 * Mapped terrain uses cullable blocks in a reserved depth band. Other routes keep
 * their original single grid in a separate pass (see WorldScene).
 */
export function buildSkylineMesh(grid: SkylineGrid, route: RoutePoint[], haze: HazeUniforms, landscape?: Landscape): THREE.Mesh | THREE.Group {
  // buildRoute anchors x/z at the middle waypoint.
  const mid = route[Math.floor(route.length / 2)]
  const cosLat0 = Math.cos(toRad(mid.lat))
  // Sink the regional backdrop only under the rider. A fixed trough along
  // the entire route exposes sky above distant bends as near tiles fade.
  const localSink = !!landscape?.region
  const coarse = localSink ? [] : route.filter((_, i) => i % 20 === 0) // ~200 m apart
  const rows = landscape?.south.length ?? grid.rows
  const cols = landscape?.east.length ?? grid.cols
  const heights = landscape?.ridges ?? grid.heights
  const pos = new Float32Array(rows * cols * 3)
  const col = new Float32Array(rows * cols * 3)
  const detail = !!landscape?.scenery?.features.water || landscape?.karst
  const water = new Float32Array(rows * cols)

  for (let r = 0; r < rows; r++) {
    const lat = grid.south + ((grid.north - grid.south) * r) / (rows - 1)
    const rowNorth = landscape ? -landscape.south[rows - 1 - r] : mid.z + EARTH_RADIUS_M * toRad(lat - mid.lat)
    for (let c = 0; c < cols; c++) {
      const lon = grid.west + ((grid.east - grid.west) * c) / (cols - 1)
      const source = (rows - 1 - r) * cols + c
      const north = rowNorth - (landscape?.offsets?.[2 * source + 1] ?? 0)
      const east = landscape ? landscape.east[c] + (landscape.offsets?.[2 * source] ?? 0) : mid.x + EARTH_RADIUS_M * toRad(lon - mid.lon) * cosLat0
      const i = r * cols + c
      let h = heights[landscape ? source : i]
      if (h < SEA_BELOW_M) {
        water[i] = 1 // sea (the tiles carry the sea floor): a flat surface at sea level
        h = 0
      } else if (detail && landscape) {
        const mapped = landscape.water(east, -north)
        water[i] = smoothstep(0.25, 0.75, mapped)
        if (h < 10) h *= 1 - smoothstep(0.2, 0.6, mapped)
      }
      let near = Infinity
      for (const p of coarse) near = Math.min(near, (p.x - east) ** 2 + (p.z - north) ** 2)
      if (!localSink) h -= landscape
        ? 38 * (1 - smoothstep(230, 660, Math.sqrt(near)))
        : SINK_M * (1 - smoothstep(NEAR_ROUTE_M * 0.5, NEAR_ROUTE_M, Math.sqrt(near)))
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
    const y = landscape ? pos[i * 3 + 1] : heights[i]
    if (water[i] === 1) {
      c.copy(WATER)
    } else {
      c.copy(LOW).lerp(FOREST, smoothstep(400, 900, y)).lerp(ALPINE, smoothstep(1800, 2150, y))
      c.lerp(ROCK, Math.max(smoothstep(2150, 2450, y), smoothstep(0.82, 0.6, normals.getY(i))))
      if (landscape) {
        const sheltered = normals.getZ(i) * -185
        c.lerp(SNOW, smoothstep(landscape.style.snowStart, landscape.style.snowFull + 150, y + sheltered) * smoothstep(0.42, 0.81, normals.getY(i)))
        c.lerp(RIDGE, 0.14)
      } else c.lerp(SNOW, smoothstep(2550, 2850, y) * smoothstep(0.55, 0.75, normals.getY(i)))
    }
    if (water[i] > 0 && water[i] < 1) c.lerp(WATER, water[i])
    col.set([c.r, c.g, c.b], i * 3)
  }
  if (detail) geo.setAttribute('waterWeight', new THREE.BufferAttribute(water, 1))
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  geo.computeBoundingSphere()

  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, fog: false })
  if (landscape?.reliefMap) {
    // gen-relief.py spans the densely sampled core, excluding the 48 outer
    // rings. Feather its boundary into elevation colours on the far ranges.
    const bounds = landscape.reliefBounds
    const uv = new Float32Array(rows * cols * 2)
    for (let i = 0; i < rows * cols; i++) {
      uv[2 * i] = (pos[i * 3] - bounds.x) * bounds.z
      uv[2 * i + 1] = 1 - (pos[i * 3 + 2] - bounds.y) * bounds.w
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    mat.map = landscape.reliefMap
  }
  if (localSink) mat.defines = { ...mat.defines, LOCAL_SINK: 1 }
  mat.customProgramCacheKey = () => detail ? 'water-ridges-' + landscape?.region : landscape?.enhancedLighting ? 'layered-ridges' : landscape ? 'mapped-ridges' : 'skyline'
  mat.onBeforeCompile = (shader) => {
    if (landscape) {
      // Linear distance in the reserved depth band, about 0.72 m per step at 24 bits.
      shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
        #ifdef LOCAL_SINK
          transformed.y -= 38. * (1. - smoothstep(210., 575., length(position.xz + modelMatrix[3].xz)));
        #endif
        #include <project_vertex>
        gl_Position.z = gl_Position.w * (0.98001 + gl_Position.w * (0.01998 / 120000.0));
      `)
    }
    if (mat.map && landscape) {
      shader.uniforms.faceMap = { value: landscape.faceMap }
      shader.uniforms.faceStrength = { value: landscape.style.faceDetail }
      shader.vertexShader = 'varying vec2 vFace;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vFace = (position.xz + position.y * vec2(0.31, -0.46)) / 345.0;
      `)
      shader.fragmentShader = 'uniform float faceStrength; uniform sampler2D faceMap; varying vec2 vFace;\n' + shader.fragmentShader
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', '')
        .replace('#include <color_fragment>', `
          #include <color_fragment>
          vec2 edge = min(vMapUv, 1.0 - vMapUv);
          float weight = smoothstep(0.0, 0.045, min(edge.x, edge.y));
          diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(map, vMapUv).rgb, weight);
          // Fractured rock detail belongs on rock: forest keeps most of its own colour.
          float green = smoothstep(0.0, 0.02, diffuseColor.g - max(diffuseColor.r, diffuseColor.b));
          diffuseColor.rgb *= 1.0 + faceStrength * (1.0 - 0.7 * green) * (1.5 * texture2D(faceMap, vFace).r - 0.75);
        `)
    }
    if (detail) waterShader(shader, true, landscape)
    Object.assign(shader.uniforms, haze)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 hazeColor;\nuniform float hazeDensity;\nuniform float hazeBase;')
      .replace('#include <fog_fragment>', landscape ? `#include <fog_fragment>
        // Aerial perspective: colour drains before the haze takes over, and
        // even the farthest ridges keep a faint silhouette.
        float hazeAmount = hazeBase + (0.78 - hazeBase) * (1.0 - exp(-max(length(vViewPosition) - 700.0, 0.0) * hazeDensity));
        float luma = dot(gl_FragColor.rgb, vec3(0.3, 0.59, 0.11));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(luma), ${landscape.enhancedLighting
          ? 'smoothstep(hazeBase, 0.78, hazeAmount) * 0.48' : '0.06 + hazeAmount * 0.52'});
        gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor, clamp(hazeAmount, 0.0, 1.0));` : `#include <fog_fragment>
        float hazeAmount = hazeBase + (1.0 - hazeBase) * (1.0 - exp(-length(vViewPosition) * hazeDensity));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor, clamp(hazeAmount, 0.0, 1.0));`)
  }
  if (landscape) {
    if (landscape.scenery?.features.geology && mat.map) applyGeology(mat, landscape.geologyMap, landscape.geologyBounds, landscape.geologyExposure)
    if (landscape.cliff && mat.map) mountainFaces(mat, landscape.cliff, landscape.rockBand)
    // Shared vertex buffers and normals. Separate indices and bounds let Three
    // skip entire ridges behind the camera without duplicating edge samples.
    const group = new THREE.Group()
    // Keep batches about 4.3 km wide as the offline source grid gets denser.
    // This preserves the former draw-call footprint for 60 m ridge packages.
    const step = landscape.east[49] - landscape.east[48]
    const size = Math.max(24, Math.min(96, Math.round(4320 / step)))
    const point = new THREE.Vector3()
    for (let r = 0; r < rows - 1; r += size) for (let c = 0; c < cols - 1; c += size) {
      const endR = Math.min(rows - 1, r + size), endC = Math.min(cols - 1, c + size)
      const block = new THREE.BufferGeometry()
      const box = new THREE.Box3()
      for (const [name, attr] of Object.entries(geo.attributes)) block.setAttribute(name, attr)
      const faces = new Uint32Array((endR - r) * (endC - c) * 6)
      for (let j = r; j <= endR; j++) {
        for (let i = c; i <= endC; i++) box.expandByPoint(point.fromArray(pos, (j * cols + i) * 3))
        if (j === endR) break
        const start = (j * (cols - 1) + c) * 6
        faces.set(idx.subarray(start, start + (endC - c) * 6), (j - r) * (endC - c) * 6)
      }
      block.setIndex(new THREE.BufferAttribute(faces, 1))
      if (localSink) box.min.y -= 38
      block.boundingSphere = box.getBoundingSphere(new THREE.Sphere())
      group.add(new THREE.Mesh(block, mat))
    }
    return group
  }
  const mesh = new THREE.Mesh(geo, mat)
  mesh.frustumCulled = false
  return mesh
}
