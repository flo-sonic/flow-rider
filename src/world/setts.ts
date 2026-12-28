import * as THREE from 'three'
import type { TransferRoute } from './environment/Scenery'
import { rng } from './noise'

// One 7 × 8 m tile. The same stone footprint drives albedo and relief, even
// where a row wraps. Wheel tracks polish the crowns and clear loose dirt.
const styles = {
  mosel: { seed: 87, rows: 62, across: 34, jitter: 0.08, joint: 0.010, tone: 141, variation: 23, warm: 9, dirt: 94, wear: 6, track: 0.71, weathering: .25, bump: 0.45 },
  flanders: { seed: 223, rows: 50, across: 32, jitter: 0.24, joint: 0.018, tone: 115, variation: 42, warm: 6, dirt: 76, wear: 14, track: 0.82, weathering: .61, bump: 0.8 },
  'paris-roubaix': { seed: 619, rows: 44, across: 29, jitter: 0.32, joint: 0.027, tone: 112, variation: 53, warm: 2, dirt: 85, wear: 23, track: 0.96, weathering: 1, bump: 1.05 },
}

export function settTextures(id: TransferRoute) {
  const s = styles[id], rand = rng(s.seed)
  const size = 1024
  const colour = new Uint8Array(size * size * 4)
  const height = new Uint8Array(size * size)
  const wear = new Float32Array(size)
  for (let x = 0; x < size; x++) {
    const off = Math.abs((x + 0.5) / size - 0.5) * 7
    wear[x] = Math.exp(-(((off - s.track) / 0.32) ** 2))
  }
  for (let row = 0; row < s.rows; row++) {
    const top = Math.round(row * size / s.rows), bottom = Math.round((row + 1) * size / s.rows)
    const pitch = size / s.across
    const start = Math.floor(pitch * rand())
    let left = start
    for (let i = 1; i <= s.across; i++) {
      const shift = i === s.across ? 0 : (rand() - 0.5) * s.jitter
      const right = start + Math.round((i + shift) * pitch)
      const tone = s.tone + (rand() - 0.5) * s.variation
      const warm = s.warm + (rand() - 0.5) * 12
      const gap = s.joint * (0.4 + rand() * 0.2)
      const crown = 205 + (rand() - 0.5) * 60
      const bevel = 0.01 + s.jitter * rand() * 0.065
      const missing = rand() < s.jitter ? .033 * rand() : 0
      const corner = rand() < .5 ? 1 : -1
      const skew = (rand() - 0.5) * gap
      for (let y = top; y < bottom; y++) {
        const along = (y + 0.5 - top) / (bottom - top) - 0.5
        for (let u = left; u < right; u++) {
          const x = u % size, k = y * size + x
          const across = (u + 0.5 - left) / (right - left) - 0.5
          const dx = Math.min(u + 0.5 - left, right - u - 0.5) * 7 / size - gap + along * skew
          const dy = Math.min(y + 0.5 - top, bottom - y - 0.5) * 8 / size - gap - across * skew
          const grain = rand() - 0.5
          // Bevel the corners and soften the joint by about one texel.
          const edge = Math.min(dx, dy, (dx + dy - bevel - (across * along * corner > 0 ? missing : 0)) * 0.707) + grain * gap
          const stone = THREE.MathUtils.smoothstep(edge, -0.004, 0.008)
          const dome = THREE.MathUtils.smoothstep(edge, 0, 0.04)
          const polish = wear[x] * s.wear
          const dirt = s.dirt - polish * 0.6 + grain * 34
          const v = THREE.MathUtils.lerp(dirt, tone + polish + 10 * dome + grain * 21, stone)
          const tint = THREE.MathUtils.lerp(14, warm, stone)
          colour[k * 4] = v + tint
          colour[k * 4 + 1] = v
          colour[k * 4 + 2] = v - tint * 0.85
          colour[k * 4 + 3] = 255
          height[k] = stone * (crown * (0.45 + 0.55 * dome) - polish)
        }
      }
      left = right
    }
  }
  const map = new THREE.DataTexture(colour, size, size)
  map.colorSpace = THREE.SRGBColorSpace
  const bump = new THREE.DataTexture(height, size, size, THREE.RedFormat)
  for (const texture of [map, bump]) {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping
    texture.magFilter = THREE.LinearFilter
    texture.minFilter = THREE.LinearMipmapLinearFilter
    texture.generateMipmaps = true
    texture.anisotropy = 8
    texture.needsUpdate = true
  }
  return { map, bump, bumpScale: s.bump, weathering: s.weathering }
}

// Fade relief before a pixel spans a whole row. Leave the filtered colour
// intact at distance and share the same program across all three treatments.
export function filterSetts(material: THREE.Material, weathering: number) {
  material.customProgramCacheKey = () => 'filtered-setts'
  material.onBeforeCompile = shader => {
    shader.uniforms.weathering = { value: weathering }
    shader.fragmentShader = 'uniform float weathering;\n' + shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      // Longer patches of earth and worn wheel paths interrupt the 8 m tile.
      vec2 pave = (vMapUv - vec2(.5,0.)) * vec2(7.,8.);
      float trail = abs(pave.x + .14 * sin(.36 * pave.y));
      float mud = smoothstep(1.27, 2.41, trail + .21 * sin(.7 * pave.y));
      float damp = .5 + .3 * sin(pave.x * 2.7 + pave.y * .73) + .2 * sin(pave.y * .18 - pave.x);
      diffuseColor.rgb *= 1. - weathering * (.24 * damp + .27 * mud);
      diffuseColor.rgb += weathering * mud * vec3(.025,.013,.003);
    `).replace('#include <normal_fragment_maps>', `
      vec3 smoothNormal = normal;
      #include <normal_fragment_maps>
      float footprint = max(fwidth(vBumpMapUv.x) * 7., fwidth(vBumpMapUv.y) * 8.);
      normal = normalize(mix(normal, smoothNormal, smoothstep(.02, .10, footprint)));
    `)
  }
}
