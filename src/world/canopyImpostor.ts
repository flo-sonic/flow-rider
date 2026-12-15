import * as THREE from 'three'

/** Camera-facing, eight-view canopy. Colour blends neighbouring views over
 * nine degrees; shadows use one view facing the light. */
export function canopyImpostor(mesh: THREE.InstancedMesh) {
  const eye = { value: new THREE.Vector3() }
  const patch = (material: THREE.Material, shadow = false) => {
    const previous = material.onBeforeCompile, key = material.customProgramCacheKey()
    material.customProgramCacheKey = () => 'canopy-views-' + key
    material.onBeforeCompile = function (shader, renderer) {
      previous.call(this, shader, renderer)
      shader.uniforms.uCanopyEye = eye
      shader.vertexShader = 'uniform vec3 uCanopyEye; varying vec4 vCanopyUvPair; varying float vCanopyBlend;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vec3 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec3 eyeDir = ${shadow ? 'uCanopyEye' : 'uCanopyEye - root'};
        // Broadleaf trees have unequal X/Z scales. Transform the desired
        // normal by the transpose so their plane still faces the camera.
        vec2 axisX = instanceMatrix[0].xz, axisZ = instanceMatrix[2].xz;
        vec2 localNormal = vec2(dot(eyeDir.xz, axisX), dot(eyeDir.xz, axisZ));
        vec2 facing = localNormal * inversesqrt(max(dot(localNormal, localNormal), 1e-8));
        transformed.xz = mat2(facing.y, -facing.x, facing.x, facing.y) * transformed.xz;
        // Remove scale only for source-view selection. The rotation itself
        // uses the direction vector, saving two atan and two sin/cos calls.
        vec2 localEye = localNormal * inversesqrt(vec2(dot(axisX, axisX), dot(axisZ, axisZ)));
        float frame = mod(atan(localEye.x, localEye.y + 1e-8) + 6.283185307, 6.283185307) * 1.273239545;
        ${shadow ? 'frame = floor(frame + 0.5);' : ''}
        float a = mod(floor(frame), 8.0), b = mod(a + 1.0, 8.0);
        vec2 inset = mix(vec2(0.006), vec2(0.994), uv) * vec2(0.25, 0.5);
        vCanopyUvPair = vec4(inset + vec2(mod(a, 4.0) * 0.25, (1.0 - floor(a / 4.0)) * 0.5),
                          inset + vec2(mod(b, 4.0) * 0.25, (1.0 - floor(b / 4.0)) * 0.5));
        vCanopyBlend = smoothstep(0.4, 0.6, fract(frame));
      `)
      shader.fragmentShader = 'varying vec4 vCanopyUvPair; varying float vCanopyBlend;\n' + shader.fragmentShader.replace('#include <map_fragment>', `
        ${shadow ? 'diffuseColor *= texture2D(map, vCanopyUvPair.xy);' : `
        vec4 canopy;
        if (vCanopyBlend <= 0.0) canopy = texture2D(map, vCanopyUvPair.xy);
        else if (vCanopyBlend >= 1.0) canopy = texture2D(map, vCanopyUvPair.zw);
        else canopy = mix(texture2D(map, vCanopyUvPair.xy), texture2D(map, vCanopyUvPair.zw), vCanopyBlend);
        diffuseColor *= canopy;`}

      `)
    }
  }
  patch(mesh.material as THREE.Material)
  if (mesh.customDepthMaterial) patch(mesh.customDepthMaterial, true)
  const before = mesh.onBeforeShadow
  mesh.onBeforeShadow = function (...args) {
    before.apply(this, args)
    // The r163 runtime passes shadowCamera as its fourth argument.
    const camera = args[3] as unknown as THREE.Camera
    if (camera?.isCamera) camera.getWorldDirection(eye.value).negate()
  }
  mesh.onBeforeRender = (_renderer, _scene, camera) => camera.getWorldPosition(eye.value)
}
