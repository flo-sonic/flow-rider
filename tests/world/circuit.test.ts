import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { PRESETS } from '../../src/route/presets'
import file from '../../src/route/presets/landscape/nurburgring.json'
import circuit from '../../src/route/presets/scenery/nurburgring.json'
import { roadSection, sceneryFor } from '../../src/world/environment/Scenery'
import { Landscape, routeFingerprint } from '../../src/world/Landscape'
import { RoutePath, smoothRoutePoints } from '../../src/world/RoutePath'
import { roundRoadBends } from '../../src/world/roadBends'
import { TerrainField } from '../../src/world/TerrainMesh'
import { BuildingIndex } from '../../src/world/buildings'
import { buildCircuit, outsideCircuit } from '../../src/world/CircuitMesh'
import { disposeRoadside } from '../../src/world/RoadsideMesh'
import { computeLighting } from '../../src/world/lighting'
import { buildSkyDome, setClouds } from '../../src/world/SkyDome'

describe('curated Nürburgring', () => {
  const route = PRESETS.find(p => p.id === 'nurburgring')!
  const length = route.points.at(-1)!.distanceFromStartM
  const scenery = sceneryFor(route.id,circuit.routeHash,length)!

  it('keeps the paddock separate and splits generated barriers across both boundaries', () => {
    expect([0,2849,2850,4000,4779,4780,19760,length].map(m => roadSection(scenery,m)?.paint))
      .toEqual(['edge','edge','none','none','none','edge','edge','edge'])
    const bar = { fromM: 2800, toM: 4820, side: 1, kind: 'rail' } as const
    expect(outsideCircuit([bar],scenery,length)).toEqual([{ ...bar, fromM: 2850, toM: 4780 }])
    expect(route.surfaces.map(s => s.surface)).toEqual(['concrete'])
    expect(route.surfaces[0].fromM).toBeCloseTo(route.points[1683].distanceFromStartM)
    expect(route.surfaces[0].toM).toBeCloseTo(route.points[1698].distanceFromStartM)
  })

  it('rejects invalid circuit switches, duplicate posts and out-of-range placements', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const first = circuit.marshalPosts[0]
    try {
      for (const change of [
        { features: { ...circuit.features, lighting: 'on' } },
        { features: { ...circuit.features, circuit: 1 } },
        { marshalPosts: [first, first] },
        { marshalPosts: [{ ...first, side: 0 }] },
        { marshalPosts: [{ ...first, m: length }] },
      ]) {
        expect(sceneryFor(route.id, circuit.routeHash, length, { ...circuit, ...change })).toBeUndefined()
      }
      expect(warn).toHaveBeenCalledTimes(5)
    } finally { warn.mockRestore() }
  })

  it('checks every kerb against all road legs and frees the instance buffers', async () => {
    expect(await routeFingerprint(route.points)).toBe(circuit.routeHash)
    const map = await Landscape.decode({ ...file, reliefBounds: file.reliefBounds as [number,number,number,number],
      hairpinLabel: file.hairpinLabel ?? undefined }, route.id)
    map.scenery = scenery
    expect([180,3500,19760].map(m => map.roadHalfWidth(m))).toEqual([4.5,3,4.5])
    const path = new RoutePath(roundRoadBends(new RoutePath(smoothRoutePoints(route.points))))
    const field = new TerrainField(path.densify(5),map)
    const group = new THREE.Group()
    const exclusion = new BuildingIndex([])
    buildCircuit(group,path,field,exclusion)
    const matrix = new THREE.Matrix4()
    const p = new THREE.Vector3()
    let kerbs = 0, least = Infinity, meshes = 0, disposed = 0
    group.traverse(mesh => {
      if (!(mesh instanceof THREE.InstancedMesh)) return
      meshes++
      mesh.addEventListener('dispose', () => disposed++)
      if (mesh.name !== 'circuit-kerb') return
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i,matrix)
        kerbs++
        for (const x of [-0.5,0,0.5]) for (const z of [-0.5,0.5]) {
          p.set(x,0,z).applyMatrix4(matrix)
          least = Math.min(least,field.distanceToEdge(p.x,p.z,14))
        }
      }
    })
    expect(least).toBeGreaterThan(-0.15)
    expect(kerbs).toBeGreaterThan(100)
    expect(group.userData.circuit.kerbs).toBe(kerbs)
    expect(group.userData.circuit.marshals).toBeGreaterThan(0)
    // Both rails bend into the ground where the paddock road leaves and rejoins the track.
    expect(group.userData.circuit.terminals).toBe(4)
    path.sample(19760,p,new THREE.Vector3())
    expect(exclusion.blocked(p.x,p.z)).toBe(true)
    path.sample(3600,p,new THREE.Vector3())
    expect(exclusion.blocked(p.x,p.z)).toBe(false)
    disposeRoadside(group)
    expect(disposed).toBe(meshes)
  }, 20000)
})

describe('weather field', () => {
  it('clamps cover and keeps one deterministic mipmapped texture across updates', () => {
    const sky = buildSkyDome()
    const material = sky.material as THREE.ShaderMaterial
    setClouds(sky,true,true)
    const field = material.uniforms.clouds.value as THREE.DataTexture
    const release = vi.spyOn(field,'dispose')
    const version = material.version
    for (const cover of [-1,0,0.45,0.91,1,2]) {
      const lighting = computeLighting(35,110,{cloudCover:cover,precipitation:'none',precipitationMmH:0,
        fog:false,windSpeedMs:0,windFromDeg:0})
      expect(lighting.cloudCover).toBe(Math.max(0,Math.min(1,cover)))
      setClouds(sky,true,true)
      expect(material.uniforms.clouds.value).toBe(field)
      expect(material.version).toBe(version)
    }
    expect(field.generateMipmaps).toBe(true)
    expect(field.minFilter).toBe(THREE.LinearMipmapLinearFilter)
    setClouds(sky,true,false)
    expect(release).toHaveBeenCalledOnce()
    expect(material.defines.WEATHER_FIELD).toBeUndefined()
    setClouds(sky,true,true)
    expect(material.uniforms.clouds.value.image.data.every((v:number,i:number) => v === field.image.data[i])).toBe(true)
    setClouds(sky,false)
    expect(material.uniforms.clouds.value).toBeNull()
    material.dispose()
    sky.geometry.dispose()
  })
})
