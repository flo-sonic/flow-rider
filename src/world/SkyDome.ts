import * as THREE from 'three'

export const HORIZON_COLOR = new THREE.Color(0xc9dcea)
export const SUN_DIRECTION = new THREE.Vector3(-0.45, 0.35, -0.55).normalize() // fixed morning sun

/** Inverted sphere with a vertical gradient and a soft sun glow. Follows the camera. */
export function buildSkyDome(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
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
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; uniform vec3 sunDir; uniform float glow;
      varying vec3 vDir;
      void main() {
        float h = vDir.y;
        vec3 col = h > 0.0 ? mix(horizon, top, pow(min(h * 1.6, 1.0), 0.7)) : mix(horizon, bottom, min(-h * 4.0, 1.0));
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
