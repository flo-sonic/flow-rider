import { expect, it } from 'vitest'
import * as THREE from 'three'
import { canopyImpostor } from '../../src/world/canopyImpostor'

it('uses the active camera for colour and the light direction for shadows while retaining shadow counts', () => {
  const material = new THREE.MeshBasicMaterial()
  const geometry = new THREE.PlaneGeometry(6, 11)
  const mesh = new THREE.InstancedMesh(geometry, material, 4)
  mesh.count = 3
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial()
  mesh.onBeforeShadow = () => { mesh.count = 1 }
  mesh.onAfterShadow = () => { mesh.count = 3 }
  canopyImpostor(mesh)
  const shader = { uniforms: {} as Record<string, { value: THREE.Vector3 }>, vertexShader: '#include <begin_vertex>', fragmentShader: '#include <map_fragment>' }
  const renderer = {} as THREE.WebGLRenderer
  material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, renderer)
  const main = new THREE.PerspectiveCamera()
  main.position.set(1, 2, 4); main.updateMatrixWorld()
  mesh.onBeforeRender(renderer, new THREE.Scene(), main, geometry, material, null as unknown as THREE.Group)
  expect(shader.uniforms.uCanopyEye.value.toArray()).toEqual([1, 2, 4])
  const sun = new THREE.OrthographicCamera()
  sun.position.set(4, 8, 3); sun.lookAt(0, 0, 0); sun.updateMatrixWorld()
  const call = mesh.onBeforeShadow as unknown as (...args: unknown[]) => void
  call.call(mesh, renderer, mesh, main, sun, geometry, mesh.customDepthMaterial, null)
  expect(mesh.count).toBe(1)
  const direction = sun.getWorldDirection(new THREE.Vector3()).negate()
  expect(shader.uniforms.uCanopyEye.value.distanceTo(direction)).toBeLessThan(1e-8)
  mesh.onAfterShadow(renderer, new THREE.Scene(), sun, geometry, material, null as unknown as THREE.Group)
  expect(mesh.count).toBe(3)
  mesh.onBeforeRender(renderer, new THREE.Scene(), main, geometry, material, null as unknown as THREE.Group)
  expect(shader.uniforms.uCanopyEye.value.toArray()).toEqual([1, 2, 4])
  geometry.dispose(); material.dispose(); mesh.customDepthMaterial.dispose(); mesh.dispose()
})
