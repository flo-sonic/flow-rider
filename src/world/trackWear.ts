import type { Material } from 'three'
import { sampleRoute, type RoutePoint } from '../route/RouteBuilder'

// The midpoint of a chord falls on the inside of a bend. Smooth the wheel
// paths over a car length and a half in either direction, across chunk seams.
export function racingLine(points: RoutePoint[], m: number, nx: number, nz: number, half: number) {
  const a = sampleRoute(points, m - 18), b = sampleRoute(points, m + 18)
  const p = sampleRoute(points, m)
  const turn = nx * (a.x + b.x - 2 * p.x) - nz * (a.z + b.z - 2 * p.z)
  return (half - 1.65) * Math.tanh(.19 * turn)
}

export function tyreWear(mat: Material) {
  const compile = mat.onBeforeCompile
  const key = mat.customProgramCacheKey()
  mat.customProgramCacheKey = () => 'rubber-' + key
  mat.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer)
    shader.vertexShader = 'attribute vec3 wheelPath; varying vec3 vTrack;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvTrack = wheelPath;')
    shader.fragmentShader = 'varying vec3 vTrack;\n' +
      shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        float mTrack = vTrack.y;
        float offsetTrack = vTrack.x + .08 * sin(.27 * mTrack) + .16 * sin(.08 * mTrack);
        float tyre = abs(abs(offsetTrack) - .81);
        float tread = 1. - smoothstep(.08, .58, tyre);
        float used = 1. - smoothstep(.6, 2.45, abs(offsetTrack));
        float marks = .74 + .15 * sin(.33 * mTrack) + .1 * sin(.96 * mTrack);
        diffuseColor.rgb *= 1. - vTrack.z * marks * (.15 * used + .23 * tread);
      `)
  }
}
