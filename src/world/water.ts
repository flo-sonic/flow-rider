import type { Landscape } from './Landscape'
import { Color } from 'three'
import type { WebGLProgramParametersWithUniforms } from 'three'

// Both meshes use absolute route coordinates. Filter each wave by the projected
// pixel footprint, then converge on the same distant colour before tile handoff.
export function waterShader(shader: WebGLProgramParametersWithUniforms, detail: boolean, landscape?: Landscape) {
  shader.vertexShader = 'attribute float waterWeight; varying vec3 vWater;\n' +
    shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vWater = vec3(position.xz, waterWeight);
    `)
  const regional = detail && (landscape?.region === 'mosel' || landscape?.region === 'oosterschelde')
  // Interpolate coverage, never the land and water colours. Resolve the
  // half-cover contour once per pixel for ground grain, lighting and waves.
  shader.uniforms.waterColour = { value: new Color(0x3d6680) }
  shader.fragmentShader = 'varying vec3 vWater; uniform vec3 waterColour;\n' + shader.fragmentShader
    .replace('#include <clipping_planes_fragment>', `
      #include <clipping_planes_fragment>
      float shore = vWater.z - .5;
      ${regional ? `
      // Small, stationary irregularities in the river's edge. Keep them
      // independent of wave time and fade them before they become subpixel.
      float bankDetail = (1. - estuary) * (1. - smoothstep(60., 250., length(vViewPosition)));
      if (bankDetail > 0. && abs(shore) < .12) {
        shore += bankDetail * (.018 * waveNoise(vWater.xy * .67) + .006 * waveNoise(vWater.xy * 3.1));
      }` : ''}
      float aa = clamp(.65 * fwidth(shore), .0005, .25);
      float waterMask = smoothstep(-aa, aa, shore);
    `)
    .replace('#include <alphamap_fragment>', `
      ${regional ? `
      // A strip of exposed earth darkens where it meets the river.
      float soil = bankDetail * smoothstep(-.075, -.023, shore);
      float damp = smoothstep(-.035, .0, shore);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.23,.175,.115) * (.52 + .48 * diffuseColor.g)
                             * (1. - .58 * damp), soil);` : ''}
      diffuseColor.rgb = mix(diffuseColor.rgb, waterColour, waterMask);
      #include <alphamap_fragment>
    `)
  if (!detail) return
  if (regional) {
    shader.uniforms.waveTime = landscape.waveTime
    shader.uniforms.estuary = { value: Number(landscape.region === 'oosterschelde') }
    shader.uniforms.bankMap = { value: landscape.reliefMap ?? null }
    shader.uniforms.bankBounds = { value: landscape.reliefBounds }
    shader.fragmentShader = `
      uniform float waveTime, estuary;
      uniform sampler2D bankMap;
      uniform vec4 bankBounds;
      float waveSeed(vec2 cell) {
        vec3 h = fract(cell.xyx * vec3(.1031,.1030,.0973));
        h += dot(h, h.yzx + 33.33);
        return fract((h.x + h.y) * h.z);
      }
      float waveNoise(vec2 p) {
        vec2 cell = floor(p);
        vec2 f = smoothstep(vec2(0.), vec2(1.), fract(p));
        return mix(mix(waveSeed(cell),waveSeed(cell+vec2(1,0)),f.x),
                   mix(waveSeed(cell+vec2(0,1)),waveSeed(cell+vec2(1)),f.x),f.y) - .5;
      }
    ` + shader.fragmentShader
  }
  shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
    vec2 wave = vWater.xy;
    vec2 phase = mat2(1.63, -3.2, 5.1, 8.3) * wave;
    phase += 2.8 * sin(mat2(0.52, -0.34, 0.41, 0.78) * wave)
           + 1.7 * sin(mat2(0.88, 1.1, -0.95, 0.33) * wave);
    ${regional ? `
    // Directional swell carries the finer capillary ripples. Both meshes
    // use the same clock, including while the rider is standing still.
    vec2 flow = mat2(.92,.39,-.39,.92) * wave;
    float gust = waveNoise(flow * vec2(.047,.063) - vec2(.07,.11) * waveTime);
    float swell = waveNoise(flow * vec2(.23,.52) + vec2(4. * gust,-.38 * waveTime));
    float crest = waveNoise(flow * vec2(.48,1.15) - vec2(.14,.66) * waveTime + swell);
    phase += vec2(-1.32,1.84) * waveTime * (.44 + .56 * estuary)
           + vec2(8.7,-7.2) * swell + 4.1 * crest;
    vec2 chop = phase * vec2(2.42, 3.27) + .47 * sin(phase.yx);
    vec2 small = sin(chop) * (1. - smoothstep(vec2(.6), vec2(3.1), fwidth(chop)));
    ` : ''}
    vec2 filtered = 1.0 - smoothstep(vec2(0.7), vec2(3.14), fwidth(phase));
    if (waterMask > 0.0) {
      float nearWater = 1.0 - smoothstep(90.0, 580.0, length(vViewPosition));
      float ripple = dot(sin(phase) * filtered, vec2(0.016, 0.011));
      float grazing = pow(max(0.0, 1.0 - abs(dot(normalize(vViewPosition), viewMatrix[1].xyz))), 3.0);
      vec3 tint = mix(vec3(0.026,0.12,0.135), vec3(0.17,0.31,0.39), grazing);
      vec3 sea = mix(vec3(0.13,0.235,0.305), tint + ripple, nearWater);
      ${regional ? `
      float slope = (ripple * 5. + dot(small,vec2(.059,.046)) + .37 * crest) * (.84 + .61 * gust)
                  + swell * (.16 + .22 * estuary) + .09 * gust;
      vec3 skyLight = vec3(.245,.39,.49) + slope * .29;
      // Approximate the reflected bank with the actual relief colours in
      // the viewing direction. Use broad mip levels to avoid shimmer.
      vec3 look = -normalize(vViewPosition) * mat3(viewMatrix);
      vec2 along = look.xz / max(.01,length(look.xz));
      vec3 reflection = skyLight;
      if (estuary < .5) {
        vec2 samplePoint = wave + along * (190. + 95. * slope) + vec2(-along.y,along.x) * (slope * 19.);
        vec2 bank = (samplePoint - bankBounds.xy) * bankBounds.zw;
        vec3 reflected = textureLod(bankMap, vec2(bank.x,1.-bank.y), 1.65).rgb;
        reflection = mix(.041 + reflected * .68, skyLight, smoothstep(.66,1.14,grazing + slope));
      }
      vec3 deep = mix(vec3(.026,.078,.061), vec3(.034,.12,.14), estuary);
      vec3 surface = mix(deep, reflection, clamp(.23 + .66 * grazing + slope * .59, .08, .96));
      float caps = smoothstep(.21,.41,slope) * estuary * (1. - smoothstep(25.,130.,length(vViewPosition)));
      sea = mix(vec3(.13,.235,.305), surface + caps * .23, nearWater);
      ` : ''}
      float daylight = smoothstep(0.0, 0.16, max(outgoingLight.b, outgoingLight.g));
      outgoingLight = mix(outgoingLight, sea * daylight, 0.78 * waterMask);
    }
    #include <opaque_fragment>
  `)
}
