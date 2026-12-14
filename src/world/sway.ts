import * as THREE from 'three'

// Trees, shrubs and grass bend with the wind on the GPU: each vertex moves downwind by an
// amount that grows with the square of its height (the trunk base stays put), with gusts that
// roll across the landscape in the wind's direction and a small sway of each plant of its own.
// The wind is the real one at the route (weather), a light breeze without it.

const CALM_MS = 2 // without weather: a light breeze
const FULL_MS = 15 // at this wind speed everything bends as far as it goes
const CALM_SHARE = 0.3 // share of the full sway even in still air, so the world never freezes
const EASE_S = 4 // a new wind eases in over a few seconds

/** Direction the wind blows towards in three.js (x, z), and its strength 0..1. */
export function windVector(speedMs: number, fromDeg: number): { x: number; z: number; strength: number } {
  const to = ((fromDeg + 180) * Math.PI) / 180
  // three.js: x = east, z = -north.
  return { x: Math.sin(to), z: -Math.cos(to), strength: Math.min(1, Math.max(0, speedMs) / FULL_MS) }
}

const SWAY_GLSL = /* glsl */ `
vec4 mvPosition = vec4( transformed, 1.0 );
vec2 swayBase = vec2( 0.0 );
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
  swayBase = instanceMatrix[ 3 ].xz;
#endif
{
  float h = clamp( transformed.y / uSwayHeight, 0.0, 1.5 );
  float phase = dot( swayBase, vec2( 0.37, 0.61 ) );
  // A gust rolls downwind across the plants; each one also rocks a little on its own.
  float gust = 0.55 + 0.45 * sin( dot( swayBase, uWindDir ) * 0.045 - uTime * 0.9 );
  float rock = sin( uTime * 1.6 + phase ) * 0.35 + sin( uTime * 2.7 + phase * 1.7 ) * 0.15;
  float amp = uSwayAmp * ( ${CALM_SHARE.toFixed(2)} + ${(1 - CALM_SHARE).toFixed(2)} * uWind ) * h * h;
  vec2 across = vec2( -uWindDir.y, uWindDir.x );
  mvPosition.xz += ( uWindDir * ( gust * 0.6 + rock * ( 0.4 + 0.6 * gust ) ) + across * sin( uTime * 2.1 + phase * 2.3 ) * 0.15 ) * amp;
}
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;
`

/** The wind the plants of one world bend in. */
export class Wind {
  readonly uniforms = {
    uTime: { value: 0 },
    uWindDir: { value: new THREE.Vector2(1, 0) },
    uWind: { value: 0 },
  }
  private target = { x: 1, z: 0, strength: 0 }

  constructor() {
    this.set(CALM_MS, 270)
    this.uniforms.uWindDir.value.set(this.target.x, this.target.z)
    this.uniforms.uWind.value = this.target.strength
  }

  /** The wind at the route: speed 10 m above ground, and where it comes from (° from north). */
  set(speedMs: number, fromDeg: number) {
    this.target = windVector(speedMs, fromDeg)
  }

  /** Calm (a light breeze) when there is no weather. */
  clear() {
    this.set(CALM_MS, 270)
  }

  update(dt: number) {
    const u = this.uniforms
    u.uTime.value += dt
    const k = 1 - Math.exp(-dt / EASE_S)
    u.uWind.value += (this.target.strength - u.uWind.value) * k
    u.uWindDir.value.lerp(new THREE.Vector2(this.target.x, this.target.z), k).normalize()
  }

  /**
   * Makes `mesh` bend with this wind, its shadow included. `heightM`: the object's height in
   * its own geometry; `swayM`: how far its top moves in a strong wind.
   */
  sway(mesh: THREE.Mesh, heightM: number, swayM: number) {
    const own = { uSwayHeight: { value: heightM }, uSwayAmp: { value: swayM } }
    const patch = (material: THREE.Material) => {
      material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, this.uniforms, own)
        shader.vertexShader =
          'uniform float uTime;\nuniform vec2 uWindDir;\nuniform float uWind;\nuniform float uSwayHeight;\nuniform float uSwayAmp;\n' +
          shader.vertexShader.replace('#include <project_vertex>', SWAY_GLSL)
      }
    }
    patch(mesh.material as THREE.Material)
    if (mesh.castShadow) {
      mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })
      patch(mesh.customDepthMaterial)
    }
  }
}
