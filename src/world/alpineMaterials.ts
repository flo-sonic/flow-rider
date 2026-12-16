import { rng } from './noise'
import * as THREE from 'three'

// Bilinear 2x2 visibility at full shadow-map resolution. The stock PCFSoft shader
// samples 16 packed depths per fragment, including every pixel of the road.
// Keep the original shader if the Three.js chunk layout changes.
const chunk = THREE.ShaderChunk.shadowmap_pars_fragment
const compact = chunk.replace(
  /#elif defined\( SHADOWMAP_TYPE_PCF_SOFT \)[\s\S]*?(?=#elif defined\( SHADOWMAP_TYPE_VSM \))/,
  `#elif defined( SHADOWMAP_TYPE_PCF_SOFT )
    vec2 texel = 1.0 / shadowMapSize;
    vec2 f = fract(shadowCoord.xy * shadowMapSize - 0.5);
    vec2 uv = shadowCoord.xy - f * texel;
    float a = texture2DCompare(shadowMap, uv, shadowCoord.z);
    float b = texture2DCompare(shadowMap, uv + vec2(texel.x, 0.), shadowCoord.z);
    float c = texture2DCompare(shadowMap, uv + vec2(0., texel.y), shadowCoord.z);
    float d = texture2DCompare(shadowMap, uv + texel, shadowCoord.z);
    shadow = mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    // Fade over the outer quarter of the moving sun box (28 m).
    vec2 edge = abs(shadowCoord.xy - 0.5);
    shadow = mix(shadow, 1.0, smoothstep(0.375, 0.5, max(edge.x, edge.y)));
  `,
)

// The two permanently mounted spotlights are black in daylight. Branch
// uniformly across the draw and retain the same compiled program at dusk.
const lights = THREE.ShaderChunk.lights_fragment_begin.replace(
  /(spotLight = spotLights\[ i \];)([\s\S]*?RE_Direct\([^;]*;)/,
  '$1 if (any(greaterThan(spotLight.color, vec3(0.0)))) { $2 }',
)

// Fall off with receiver distance even when the light shines down the road.
// The box-edge fade above still protects the sides during turns.
const distanceLights = lights.replace(
  /(getShadow\( directionalShadowMap[^;]+?\)) : 1\.0;/,
  'mix($1, 1.0, smoothstep(48.0, 155.0, length(vViewPosition))) : 1.0;',
)

export function filterShadows(material: THREE.Material) {
  const previous = material.onBeforeCompile
  const key = material.customProgramCacheKey()
  material.customProgramCacheKey = () => 'alpine-pcf-' + key
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer)
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>', distanceLights)
      .replace('#include <shadowmap_pars_fragment>', compact)
  }
}

export const ROCK_RANGE_M = 215

/** Fade at the streaming boundary without ever rescaling a placement.
 * The model translation tracks the rider every frame, between slot updates. */
export function fadeGroundDetail(material: THREE.Material, endM = ROCK_RANGE_M) {
  const previous = material.onBeforeCompile
  const key = material.customProgramCacheKey()
  material.transparent = true
  material.forceSinglePass = true
  material.customProgramCacheKey = () => 'ground-fade-' + endM + '-' + key
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer)
    shader.vertexShader = 'varying float vGroundOpacity;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      float rangeM = length(instanceMatrix[3].xz + modelMatrix[3].xz);
      vGroundOpacity = 1.0 - smoothstep(${(endM * 0.75).toFixed(2)}, ${endM.toFixed(2)}, rangeM);
      if (vGroundOpacity <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    `)
    shader.fragmentShader = 'varying float vGroundOpacity;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>', 'diffuseColor.a *= vGroundOpacity;\n#include <opaque_fragment>')
  }
}

// A periodic relief map for distant faces. Unequal frequencies produce
// broken vertical gullies and finer debris without a second terrain grid.
export function faceRelief() {
  const size = 256
  const pixels = new Uint8Array(size * size)
  const random = rng(3491)
  const field = Float32Array.from({ length: size * size }, () => random() - 0.5)
  function sample(x: number, y: number, w: number, h: number) {
    const u = x * w, v = y * h, a = Math.floor(u), b = Math.floor(v)
    const s = u - a, t = v - b
    const row = (j: number) => {
      const o = (j & (h - 1)) * size
      return field[o + (a & (w - 1))] * (1 - s) + field[o + ((a + 1) & (w - 1))] * s
    }
    return row(b) * (1 - t) + row(b + 1) * t
  }
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = i / size, y = j / size
    const u = x + sample(x, y, 8, 8) * 0.05 + sample(x, y, 32, 32) * 0.009
    const v = y + sample(x, y, 16, 8) * 0.04
    const fissure = Math.abs(sample(u, v, 32, 8))
    const rubble = sample(u, v, 64, 32) + 0.7 * sample(u, v, 128, 128) + 0.5 * field[j * size + i]
    pixels[j * size + i] = THREE.MathUtils.clamp(128 + 125 * (fissure - 0.16) + 78 * rubble, 42, 212)
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RedFormat)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}
