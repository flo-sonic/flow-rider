import * as THREE from 'three'
import { valueNoise } from './noise'

// Bake once from the already decoded DEM. Local concavity approximates drainage
// lines. Aspect is only a weak mineral tint, so live sun can still move freely.
// `from` is the style's lowest exposed altitude (Stelvio 1650 m).
export function bakeGeology(heights: Int16Array, cols: number, rows: number, step: number, from = 1650) {
  const values = new Uint8Array(cols * rows).fill(128)
  for (let j = 1; j < rows - 1; j++) for (let i = 1; i < cols - 1; i++) {
    const k = j * cols + i, y = heights[k]
    if (y <= from) continue
    const l = heights[k-1], r = heights[k+1], n = heights[k-cols], s = heights[k+cols]
    const dx = (r - l) / (2 * step), dz = (s - n) / (2 * step)
    const steep = Math.min(1, Math.sqrt(dx * dx + dz * dz))
    const drainage = Math.max(-1, Math.min(1, (l + r + n + s - 4 * y) / step))
    const strata = valueNoise(i / 6, j / 6 + y / 65, 802)
    const weight = Math.min(1, (y - from) / 550) * steep
    values[k] = THREE.MathUtils.clamp(128 + weight * (34 * dx - 22 * dz - 100 * drainage + 55 * strata), 28, 220)
  }
  return values
}

// Stable partition, independent of order in which the forest cells and road
// slots are built. Leave a buffer between the large blocks and loose stones.
export const SCREE_EDGE_M = 12
export function screePatch(x: number, z: number) {
  return valueNoise(x / 14, z / 14, 54) * 0.72 + valueNoise(x / 4, z / 4, 617) * 0.28
}

/** A smaller projection of the same mineral grain used on the exposed terrain. */
export function grainScree(material: THREE.Material, grain: THREE.Texture, scanned = false) {
  const previous = material.onBeforeCompile, key = material.customProgramCacheKey()
  material.customProgramCacheKey = () => (scanned ? 'mineral-' : 'scree-') + key
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer)
    shader.uniforms.mineralGrain = { value: grain }
    shader.vertexShader = 'varying vec2 vMineral;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vMineral = vec2(position.x + position.z * 0.46, position.y - position.x * 0.28 + position.z * 0.35) * 0.58;
    `)
    shader.fragmentShader = 'varying vec2 vMineral; uniform sampler2D mineralGrain;\n' +
      shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        float stone = ${scanned ? 'clamp(0.26 + texture2D(mineralGrain, vMineral).g * 4.1, .32, 1.75)'
          : '0.77 + texture2D(mineralGrain, vMineral).r * 0.46'};
        diffuseColor.rgb *= stone * vec3(0.94, 0.99, 1.08);
      `)
  }
}

/** One shared physical projection across both the local mesh and the skyline. `exposed` is the
 * style's altitude band over which the bedding emerges (Stelvio 1760–2450 m). */
export function applyGeology(material: THREE.Material, texture: THREE.DataTexture, bounds: THREE.Vector4, exposed = new THREE.Vector2(1760, 2450)) {
  const previous = material.onBeforeCompile, key = material.customProgramCacheKey()
  material.customProgramCacheKey = () => 'geology-' + key
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer)
    shader.uniforms.geology = { value: texture }
    shader.uniforms.geoBounds = { value: bounds }
    shader.uniforms.geoExposed = { value: exposed }
    shader.vertexShader = 'varying vec3 vGeo;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vGeo = position;')
    shader.fragmentShader = 'varying vec3 vGeo; uniform sampler2D geology; uniform vec4 geoBounds; uniform vec2 geoExposed;\n' +
      shader.fragmentShader.replace('#include <normal_fragment_begin>', `
        vec2 geoUV = (vGeo.xz - geoBounds.xy) * geoBounds.zw;
        float basin = texture2D(geology, geoUV).r - 0.502;
        vec2 bed = vec2(dot(vGeo.xz,vec2(.73,.41)),vGeo.y + dot(vGeo.xz,vec2(-.18,.09)));
        float seams = texture2D(faceMap, bed / vec2(184.,92.)).r - .5;
        float warp = basin * 4. + seams * 2.;
        float bedding = fract((bed.y + warp) / 5.2);
        float fissure = (1. - smoothstep(.015,.14,abs(bedding - .28))) *
          (1. - smoothstep(.4, 2., fwidth(bed.y)));
        float exposed = smoothstep(geoExposed.x,geoExposed.y,vGeo.y) * (1.-.75*green);
        diffuseColor.rgb *= mix(vec3(1.), vec3(.94,.97,1.04) *
          clamp(1.0 + 1.24 * basin + 1.38 * seams - .22 * fissure,.4,1.5), exposed);
        #include <normal_fragment_begin>
      `)
  }
}

// A fractured shelf with interlocking slabs. Local +Z faces downhill.
// The buried portion extends behind the face and below its contact shadow.
export function fracturedShelf() {
  const pos: number[] = [], colors: number[] = [], uv: number[] = []
  type Point = [number, number, number]
  function face(a: Point, b: Point, c: Point, tone: number) {
    for (const [x, y, z] of [a, b, c]) {
      pos.push(x, y, z)
      uv.push(x * 0.79 + z * 0.25, y * 0.92 + z * 0.34 - x * 0.2)
      const l = tone * THREE.MathUtils.clamp(0.82 + y * 0.29, 0.35, 1)
      colors.push(l, l * 0.97, l * 0.92)
    }
  }
  function slab(cx: number, cz: number, w: number, h: number, depth: number) {
    const rings: Point[][] = []
    for (const [level, scale, retreat] of [[-3.4, 1.08, -0.07], [0.08, 1, 0], [0.69, 0.83, 0.12], [1, 0.63, 0.28]]) {
      const row: Point[] = []
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4
        const dx = Math.cos(a) * w, dz = Math.sin(a) * depth
        const n = valueNoise(cx * 15 + i, cz * 30 + level, 31)
        const x = cx + dx * (scale + n * 0.15) - retreat * 0.51
        const y = h * (level - 0.49 * dz + 0.18 * n) + x * 0.17
        row.push([x, y, cz + dz * (scale + n * 0.18) - retreat])
      }
      rings.push(row)
    }
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8
      for (let k = 1; k < rings.length; k++) {
        const lower = rings[k - 1], upper = rings[k]
        const shade = 0.64 + 0.22 * valueNoise(cx * 10 + k, cz * 4 + i, 73)
        face(lower[i], upper[i], upper[j], shade)
        face(lower[i], upper[j], lower[j], shade * 0.96)
      }
      face(rings[3][i], [cx - 0.13, h * 1.03, cz - 0.25], rings[3][j], 0.86)
    }
  }
  slab(-0.4, -0.07, 0.58, 0.93, 0.58)
  slab(0.35, -0.13, 0.61, 0.73, 0.69)
  slab(0.19, 0.38, 0.37, 0.42, 0.37)
  slab(-0.54, 0.41, 0.29, 0.3, 0.39)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.computeVertexNormals()
  return geo
}

// Share the same world-space strata across the terrain handoff. The first
// octave follows bedding, the second cuts across it to break up long seams.
export function mountainFaces(material: THREE.Material, cliff: THREE.Texture, rockBand: THREE.Vector2) {
  const prior = material.onBeforeCompile, key = material.customProgramCacheKey()
  material.customProgramCacheKey = () => 'mountain-faces-' + key
  material.onBeforeCompile = function (shader, renderer) {
    prior.call(this, shader, renderer)
    shader.uniforms.cliff = { value: cliff }
    shader.uniforms.rockBand = { value: rockBand }
    shader.vertexShader = 'varying vec4 vHillside;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vHillside = vec4(position, normal.y);
    `)
    shader.fragmentShader = 'varying vec4 vHillside; uniform sampler2D cliff; uniform vec2 rockBand;\n' +
      shader.fragmentShader.replace('#include <normal_fragment_begin>', `
        vec3 p = vHillside.xyz;
        vec2 face = vec2(dot(p.xz, vec2(.81,.57)), p.y + dot(p.xz,vec2(-.18,.09)));
        float beddingTone = texture2D(cliff, face / vec2(278., 180.)).g;
        float joint = texture2D(cliff, (p.xz + p.y * vec2(.27,-.8)) / 62.).g;
        float slopes = 1. - smoothstep(.59,.96, vHillside.w);
        float crag = max(slopes, smoothstep(rockBand.x, rockBand.y, p.y));
        crag *= faceStrength * smoothstep(6., 55., p.y) * (1. - .67 * green);
        // Keep snow and pasture quiet and cool deep fissures on exposed slopes.
        crag *= 1. - smoothstep(.34,.66,diffuseColor.g);
        // Dark, forested slopes carry fine crown shadows across the
        // handoff to the relief map. No extra sample is needed here.
        float woods = green * (1. - smoothstep(.07,.17,diffuseColor.g));
        float distanceFade = smoothstep(365., 690., length(vViewPosition));
        diffuseColor.rgb *= 1. + woods * distanceFade * clamp((joint - .20) * 2.25, -.32, .32);
        // Break up broad faces with a second, oblique set of ledges.
        float ledge = texture2D(cliff, vec2(p.x - .37*p.z, p.y + .16*p.x + .21*p.z) / vec2(116.,49.)).g;
        float strata = clamp((ledge - .20) * 2.7, -.36, .34);
        diffuseColor.rgb *= 1. + strata * crag * smoothstep(22., 126., length(vViewPosition));
        float tone = clamp((beddingTone - .20) * 3.35 + (joint - .20) * 2.15, -.64, .62);
        diffuseColor.rgb *= 1. + tone * crag * vec3(1., .96, .88);
        #include <normal_fragment_begin>
      `)
  }
}
