import * as THREE from 'three'
import { fbm } from './noise'

// One field per active sky. Warp large masses with smaller billows before
// mip generation, leaving weather transitions to a single threshold uniform.
function cloudDensity(x: number, y: number) {
  const wx = x + 0.64 * fbm(x * 0.7, y * 0.7, 5)
  const wy = y + 0.64 * fbm(x * 0.7, y * 0.7, 17)
  const mass = fbm(wx, wy, 23)
  const detail = fbm(wx * 4.7, wy * 4.7, 29)
  return THREE.MathUtils.clamp(0.5 + 0.55 * mass + 0.14 * detail, 0, 1)
}

export function setClouds(sky: THREE.Mesh, enabled: boolean, weatherField = false, detailed = false) {
  const mat = sky.material as THREE.ShaderMaterial
  const uniform = mat.uniforms.clouds
  if (enabled === !!uniform.value && (!enabled || (weatherField === !!mat.defines.WEATHER_FIELD && detailed === !!mat.defines.DETAILED_SKY))) return
  uniform.value?.dispose()
  delete mat.defines.WEATHER_FIELD
  delete mat.defines.DETAILED_SKY
  if (enabled) {
    const n = weatherField ? 512 : 256
    const field = new Uint8Array(n * n)
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      if (weatherField) {
        field[i + j * n] = Math.round(255 * cloudDensity(i / 29, j / 29))
        continue
      }
      // Preserve the original preset and import sky.
      const noise = fbm(i / 44, j / 9 + Math.sin(i / 52), 13) + 0.25 * fbm(i / 8, j / 3, 9)
      field[i + j * n] = Math.min(255, Math.max(0, (noise - 0.08) * 330))
    }
    const tex = new THREE.DataTexture(field, n, n, THREE.RedFormat)
    tex.minFilter = THREE.LinearMipmapLinearFilter
    tex.magFilter = THREE.LinearFilter
    tex.generateMipmaps = true
    tex.needsUpdate = true
    uniform.value = tex
    mat.defines.ALPINE_CLOUDS = 1
    if (weatherField) mat.defines.WEATHER_FIELD = 1
    if (detailed) mat.defines.DETAILED_SKY = 1
  } else {
    uniform.value = null
    delete mat.defines.ALPINE_CLOUDS
  }
  mat.needsUpdate = true
}

export const HORIZON_COLOR = new THREE.Color(0xc9dcea)
export const SUN_DIRECTION = new THREE.Vector3(-0.45, 0.35, -0.55).normalize() // fixed morning sun

/** Inverted sphere with a vertical gradient and a soft sun glow. Follows the camera. */
export function buildSkyDome(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      clouds: { value: null },
      cover: { value: 0.32 },
      top: { value: new THREE.Color(0x3d7cc9) },
      horizon: { value: HORIZON_COLOR.clone() },
      bottom: { value: new THREE.Color(0x9fb3c2) },
      sunDir: { value: SUN_DIRECTION.clone() },
      glow: { value: 1 },
      veil: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D clouds;
      uniform float cover;
      uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; uniform vec3 sunDir; uniform float glow; uniform float veil;
      varying vec3 vDir;
      void main() {
        float h = vDir.y;
        vec3 col = h > 0.0 ? mix(horizon, top, pow(min(h * 1.6, 1.0), 0.7)) : mix(horizon, bottom, min(-h * 4.0, 1.0));
        #ifdef WEATHER_FIELD
          // The whole hemisphere projects inside a single disc. No wrap
          // meridian, polar singularity or clamped streaks along the horizon.
          vec3 dir = normalize(vDir);
          vec2 uv = 0.5 + 0.49 * dir.xz / (1.0 + 1.65 * max(0.0, dir.y));
          float mass = texture2D(clouds, uv).r;
          #ifdef DETAILED_SKY
            // Fold finer cloud edges into the same projection. Keep the
            // perturbation continuous over the zenith and both horizons.
            vec2 fineUV = .5 + .47 * sin(uv.yx * 11. + uv * vec2(-4., 3.));
            float wisps = texture2D(clouds, fineUV).r;
            mass += .29 * (wisps - .5);
          #endif
          float threshold = mix(0.91, 0.05, cover);
          float depth = smoothstep(threshold - 0.105, threshold + 0.125, mass);
          float lit = pow(max(dot(dir, sunDir), 0.0), 5.0) * glow;
          vec3 vapour = mix(horizon, top, 0.16 + 0.24 * cover);
          vapour *= 1.34 - 0.42 * mass - 0.23 * cover + 0.38 * lit;
          #ifdef DETAILED_SKY
            // A brighter sunward rim and cooler base on thicker clouds.
            float rim = mass - texture2D(clouds, uv + sunDir.xz * .012).r;
            vapour *= 1.07 + glow * (.32 * rim + .15 * (wisps - .5));
            col *= mix(vec3(1.),vec3(.76,.91,1.04),smoothstep(.0,.45,h) * glow);
          #endif
          col = mix(col, vapour, depth * smoothstep(0.012, 0.19, dir.y));
        #elif defined(ALPINE_CLOUDS)
          vec2 uv = 0.5 + vDir.xz / (0.32 + max(0.0, h)) * 0.23;
          float cloud = texture2D(clouds, uv).r * smoothstep(0.14, 0.33, h);
          col = mix(col, horizon * 1.24, cloud * 0.68);
        #endif
        col = mix(col, horizon, veil); // fog hides the clouds behind an even grey
        float s = max(dot(normalize(vDir), sunDir), 0.0);
        col += vec3(1.0, 0.92, 0.75) * (pow(s, 600.0) * 1.2 + pow(s, 12.0) * 0.18) * glow;
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(2000, 32, 16), material)
  mesh.renderOrder = -1
  mesh.frustumCulled = false
  return mesh
}
