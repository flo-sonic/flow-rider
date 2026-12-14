import * as THREE from 'three'
import { fbm } from './noise'

// Thin, high cloud streaks baked once into a single-channel sky texture.
export function setClouds(sky: THREE.Mesh, enabled: boolean) {
  const mat = sky.material as THREE.ShaderMaterial
  const uniform = mat.uniforms.clouds
  if (enabled === !!uniform.value) return
  if (enabled) {
    const n = 256
    const field = new Uint8Array(n * n)
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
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
  } else {
    uniform.value.dispose()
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
      top: { value: new THREE.Color(0x3d7cc9) },
      horizon: { value: HORIZON_COLOR.clone() },
      bottom: { value: new THREE.Color(0x9fb3c2) },
      sunDir: { value: SUN_DIRECTION.clone() },
      glow: { value: 1 },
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
      uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; uniform vec3 sunDir; uniform float glow;
      varying vec3 vDir;
      void main() {
        float h = vDir.y;
        vec3 col = h > 0.0 ? mix(horizon, top, pow(min(h * 1.6, 1.0), 0.7)) : mix(horizon, bottom, min(-h * 4.0, 1.0));
        #ifdef ALPINE_CLOUDS
          vec2 uv = 0.5 + vDir.xz / (0.32 + max(0.0, h)) * 0.23;
          float cloud = texture2D(clouds, uv).r * smoothstep(0.14, 0.33, h);
          col = mix(col, horizon * 1.24, cloud * 0.68);
        #endif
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
