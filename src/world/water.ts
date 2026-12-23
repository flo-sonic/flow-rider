import type { WebGLProgramParametersWithUniforms } from 'three'

// Both meshes use absolute route coordinates. Filter each wave by the projected
// pixel footprint, then converge on the same distant colour before tile handoff.
export function waterShader(shader: WebGLProgramParametersWithUniforms, detail: boolean) {
  shader.vertexShader = 'attribute float waterWeight; varying vec3 vWater;\n' +
    shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vWater = vec3(position.xz, waterWeight);
    `)
  shader.fragmentShader = 'varying vec3 vWater;\n' + shader.fragmentShader
  if (!detail) return
  shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
    vec2 wave = vWater.xy;
    vec2 phase = mat2(1.63, -3.2, 5.1, 8.3) * wave;
    phase += 2.8 * sin(mat2(0.52, -0.34, 0.41, 0.78) * wave)
           + 1.7 * sin(mat2(0.88, 1.1, -0.95, 0.33) * wave);
    vec2 filtered = 1.0 - smoothstep(vec2(0.7), vec2(3.14), fwidth(phase));
    if (vWater.z > 0.0) {
      float nearWater = 1.0 - smoothstep(90.0, 580.0, length(vViewPosition));
      float ripple = dot(sin(phase) * filtered, vec2(0.016, 0.011));
      float grazing = pow(max(0.0, 1.0 - abs(dot(normalize(vViewPosition), viewMatrix[1].xyz))), 3.0);
      vec3 tint = mix(vec3(0.026,0.12,0.135), vec3(0.17,0.31,0.39), grazing);
      vec3 sea = mix(vec3(0.13,0.235,0.305), tint + ripple, nearWater);
      float daylight = smoothstep(0.0, 0.16, max(outgoingLight.b, outgoingLight.g));
      outgoingLight = mix(outgoingLight, sea * daylight, 0.78 * vWater.z);
    }
    #include <opaque_fragment>
  `)
}
