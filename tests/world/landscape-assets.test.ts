import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { assetPlan, type EnvironmentAssets } from '../../src/world/environment/AssetPlan'
import { environmentStyle, importedEnvironment } from '../../src/world/environment/Environment'
import { loadLandscapeAssets, loadLandscape } from '../../src/world/Landscape'
import { PRESETS } from '../../src/route/presets'

const off: EnvironmentAssets = { coniferViews: false, broadleafViews: false, closeConiferM: 0,
  closeConiferFadeM: 12, scannedRocks: false, groundDetail: false, groundColour: false, shoulderBlend: 0 }
const image = {} as HTMLImageElement
function loaders() {
  return {
    houseWindows: vi.fn(async () => image), houseSurfaces: vi.fn(async () => image),
    joinery: vi.fn(async () => image), brickSlate: vi.fn(async () => image),
    cliff: vi.fn(async () => new THREE.Texture()),
    asphalt: vi.fn(async () => new THREE.Texture()), masonry: vi.fn(async () => new THREE.Texture()),
    groundDetail: vi.fn(async () => new THREE.Texture()), groundColour: vi.fn(async () => new THREE.Texture()),
    coniferViews: vi.fn(async () => image), coniferTwig: vi.fn(async () => image),
    broadleafViews: vi.fn(async () => image),
    closeConifer: vi.fn(async () => ({ wood: new THREE.BufferGeometry(), bark: new THREE.Texture(), dispose: vi.fn() })),
    rocks: vi.fn(async () => ({ geometry: new THREE.BufferGeometry(), createMaterial: () => new THREE.MeshStandardMaterial(), dispose: vi.fn() })),
  }
}
async function landscape(assets: EnvironmentAssets) {
  const p = PRESETS.find(p => p.id === 'stelvio')!
  const map = (await loadLandscape(p.id, p.points))!
  Object.assign(map, { assets: assetPlan(assets) })
  return map
}

describe('independent landscape assets', () => {
  it('applies detailed assets according to each region without planting Alpine scenery in lowlands', () => {
    for (const id of ['stelvio', 'alpe-dhuez']) expect(assetPlan(environmentStyle(id).assets))
      .toMatchObject({ coniferViews: true, scannedRocks: true, closeConiferM: 36, shoulderBlend: .82, groundColour: true })
    for (const id of ['flanders', 'richmond-park']) expect(assetPlan(environmentStyle(id).assets))
      .toMatchObject({ broadleafViews: true, coniferViews: false, scannedRocks: false, closeConiferM: 0,
        groundColour: true, groundDetail: true, shoulderBlend: .45 })
  })
  it('uses the shared asphalt and lighting in parkland without loading alpine cuts or masonry', async () => {
    const route = PRESETS.find(p => p.id === 'richmond-park')!
    const map = (await loadLandscape(route.id, route.points))!
    const load = loaders()
    await loadLandscapeAssets(map, load)
    expect(map.houseWindows).toBe(image)
    expect(map.brickSlate).toBe(image)
    expect(map.metricRoad).toBe(true)
    expect(map.enhancedLighting).toBe(true)
    expect(load.asphalt).toHaveBeenCalledOnce()
    expect(load.cliff).not.toHaveBeenCalled()
    expect(load.masonry).not.toHaveBeenCalled()
    map.disposeRelief()
  })

  it('loads rocks and shoulder settings with every tree and ground asset disabled', async () => {
    const map = await landscape({ ...off, scannedRocks: true, shoulderBlend: .6 }), load = loaders()
    await loadLandscapeAssets(map, load)
    expect(load.rocks).toHaveBeenCalledTimes(1)
    for (const [name, loader] of Object.entries(load)) {
      if (!['rocks', 'houseWindows', 'houseSurfaces', 'joinery'].includes(name)) expect(loader).not.toHaveBeenCalled()
    }
    expect(map.rock).toBeDefined()
    map.disposeRelief()
  })
  it('loads house sheets independently on imported routes without a village manifest', async () => {
    const map = await landscape(off)
    const environment = importedEnvironment([{ lat: 50.8, lon: 3.6, elevationM: 100 }])
    Object.assign(map, { scenery: undefined, environment })
    const load = loaders(), warn = vi.fn()
    load.houseSurfaces.mockRejectedValue(Error('decode'))
    await loadLandscapeAssets(map, load, warn)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(map.houseSurfaces).toBeUndefined()
    expect(map.houseWindows).toBe(image)
    expect(map.joinery).toBe(image)
    expect(map.brickSlate).toBe(image)
    map.disposeRelief()
  })

  it('resolves actual dependencies without mutating configuration', () => {
    const config = { ...off, closeConiferM: 36, groundColour: true }
    expect(assetPlan(config)).toMatchObject({ coniferViews: true, groundDetail: true, scannedRocks: false })
    expect(config.coniferViews).toBe(false)
    expect(() => assetPlan({ ...off, closeConiferM: 10, closeConiferFadeM: 12 })).toThrow()
    expect(() => assetPlan({ ...off, shoulderBlend: NaN })).toThrow()
  })
  it('retains geography and successful assets when optional images or models fail', async () => {
    const map = await landscape({ ...off, coniferViews: true, closeConiferM: 36, scannedRocks: true, groundColour: true })
    const load = loaders(), warn = vi.fn(), elevation = map.elevation(0, 0)
    load.groundDetail.mockRejectedValue(Error('decode'))
    load.coniferViews.mockRejectedValue(Error('network'))
    load.closeConifer.mockRejectedValue(Error('model'))
    await loadLandscapeAssets(map, load, warn)
    expect(warn).toHaveBeenCalledTimes(3)
    expect(map.elevation(0, 0)).toBe(elevation)
    expect(map.surfaceColour).toBeDefined()
    expect(map.rock).toBeDefined()
    expect(map.firViews).toBeUndefined()
    map.disposeRelief()
  })
  it('releases GPU resources while retaining source assets for a scene remount', async () => {
    const map = await landscape({ ...off, groundColour: true, scannedRocks: true, closeConiferM: 36 }), load = loaders()
    await loadLandscapeAssets(map, load)
    const surface = map.surfaceMap!, colour = map.surfaceColour!, model = map.firModel!, rock = map.rock!
    const disposed = vi.fn()
    map.cliff!.addEventListener('dispose', disposed)
    map.asphalt!.addEventListener('dispose', disposed); map.masonry!.addEventListener('dispose', disposed)
    surface.addEventListener('dispose', disposed); colour.addEventListener('dispose', disposed)
    map.disposeRelief()
    expect(disposed).toHaveBeenCalledTimes(5)
    expect(model.dispose).toHaveBeenCalledOnce(); expect(rock.dispose).toHaveBeenCalledOnce()
    expect(map.surfaceMap).toBe(surface); expect(map.surfaceColour).toBe(colour)
    expect(map.firModel).toBe(model); expect(map.rock).toBe(rock)
  })
})
