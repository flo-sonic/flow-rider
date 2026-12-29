import { expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { PRESETS } from '../../src/route/presets'
import oost from '../../src/route/presets/buildings/oosterschelde.json'
import roubaix from '../../src/route/presets/buildings/paris-roubaix.json'
import crossing from '../../src/route/presets/scenery/oosterschelde.json'
import { sceneryFor } from '../../src/world/environment/Scenery'
import { loadLandscape, routeFingerprint } from '../../src/world/Landscape'
import { RoutePath, smoothRoutePoints } from '../../src/world/RoutePath'
import { roundRoadBends } from '../../src/world/roadBends'
import { TerrainField } from '../../src/world/TerrainMesh'
import { decodeBuildings, type BuildingFile } from '../../src/world/buildings'
import { buildCrossing, buildTurbines } from '../../src/world/venues/crossing'
import { banking, channels, deckHeight, fitVenueHeight, trackEntry } from '../../src/world/venues/layout'
import { Venue, frame } from '../../src/world/venues/structure'
import { buildVelodrome } from '../../src/world/venues/velodrome'

async function scene(id: string) {
  const route = PRESETS.find(p => p.id === id)!
  const map = (await loadLandscape(id, route.points))!
  const points = roundRoadBends(new RoutePath(smoothRoutePoints(route.points)))
  fitVenueHeight(points, map.scenery?.features)
  const path = new RoutePath(points)
  expect(path.length).toBe(route.distanceM)
  expect(await routeFingerprint(route.points)).toBe(map.scenery!.routeHash)
  const field = new TerrainField(path.densify(5,100), map)
  return { field, path, route, site: new Venue() }
}

it('anchors the three channels, suppresses exactly the service footprints and leaves the island clear', async () => {
  const { field, path, site, route } = await scene('oosterschelde')
  buildCrossing(site,path)
  expect(site.chunks.reduce((sum,c) => sum+c.userData.gates,0)).toBe(62)
  const buildings = decodeBuildings(oost as BuildingFile,route.points)
  const replaced = buildings.filter(fp => site.replaces(fp))
  expect(replaced).toHaveLength(70)
  expect(replaced.filter(fp => fp.tag === 'service')).toHaveLength(64)
  for (const c of channels) {
    expect((c.last-c.first)/c.gates).toBeCloseTo(45,0)
    // At every pier the first thing under either road edge must be the
    // top of the deck, never a rail, cross beam or machinery housing.
    for (let i = 0; i <= c.gates; i++) {
      const { at } = frame(path, c.first + (c.last-c.first)*i/c.gates)
      for (const side of [-3.5, 0, 3.5]) {
        const ray = new THREE.Raycaster(at(0,side,20),new THREE.Vector3(0,-1,0))
        expect(ray.intersectObjects(site.chunks)[0]?.point.y).toBeCloseTo(deckHeight-0.05,2)
      }
    }
    for (let d = c.first; d < c.last; d += 7) {
      const { at, p } = frame(path,d)
      expect(p.y).toBeCloseTo(deckHeight)
      for (const v of [-4,0,4,19]) {
        const q = at(0,v)
        expect(site.blocked(q.x,q.z,0)).toBe(true)
        expect(field.surfaceAt(q.x,q.z)).toBeCloseTo(0)
      }
    }
  }
  const island = frame(path,8000).p
  expect(site.blocked(island.x,island.z,60)).toBe(false)
  buildTurbines(site,route.points,field)
  const rotors = site.chunks.at(-1)!.children.at(-1) as THREE.InstancedMesh
  expect(rotors.count).toBe(22)
  const before = rotors.instanceMatrix.array.slice(0,16)
  site.update!(0.1)
  expect(rotors.instanceMatrix.array.slice(0,12)).not.toEqual(before.slice(0,12))
  expect(rotors.instanceMatrix.array.slice(12,16)).toEqual(before.slice(12,16))
})

it('allows the turbines and deck to roll back independently of water detail', () => {
  const features = { ...crossing.features, crossing: false, turbines: false }
  const settings = sceneryFor(crossing.id, crossing.routeHash, 16546, { ...crossing, features })
  expect(settings?.features.water).toBe(true)
  const route = PRESETS.find(p => p.id === crossing.id)!
  const original = route.points.map(p => p.elevationM)
  const points = smoothRoutePoints(route.points)
  fitVenueHeight(points, settings?.features)
  expect(points.map(p => p.elevationM)).toEqual(original)
})

it('keeps both wheel lines on the banked track through the first finish pass', async () => {
  const { field, path, site, route } = await scene('paris-roubaix')
  buildVelodrome(site,path,field)
  expect(path.length).toBeCloseTo(15994.04746,3)
  expect(route.surfaces.every(s => s.toM <= trackEntry)).toBe(true)
  const replaced = decodeBuildings(roubaix as BuildingFile,route.points).filter(fp => site.replaces(fp))
  expect(replaced.map(fp => fp.tag)).toEqual(['grandstand'])
  const track = site.chunks[0].getObjectByName('Roubaix track')!
  const down = new THREE.Vector3(0,-1,0)
  for (let d = trackEntry+0.5; d <= path.length+1; d += 1.5) {
    const m = Math.min(d,path.length)
    const {at} = frame(path,m)
    for (const lane of [0.5,1.4]) {
      const point = at(0,lane,lane*banking(m))
      const hit = new THREE.Raycaster(point.clone().setY(point.y+1),down).intersectObject(track)[0]
      expect(hit?.point.y, 'track at '+m).toBeCloseTo(point.y+0.02,1)
      expect(field.surfaceAt(point.x,point.z)).toBeLessThan(point.y)
      expect(site.blocked(point.x,point.z,0)).toBe(true)
    }
  }
})

it('keeps the Mosel level between banks and leaves the cycle path dry', async () => {
  const { path,field } = await scene('mosel')
  const map = field.landscape!
  // Narrow riverside path, steep vineyards and the high bank downstream.
  for (const [m, middle] of [[6480, 75], [7800, 75], [10400, 70], [23000, 120]]) {
    const { at, p } = frame(path, m)
    const centre = at(0, middle)
    const level = field.heightAt(centre.x, centre.z)
    expect(level).toBeGreaterThan(10)
    // The source heights are rounded to whole metres. A reach can span
    // two adjacent levels, but the river must never climb the valley side.
    expect(Math.abs(level - map.elevation(centre.x, centre.z))).toBeLessThanOrEqual(1)
    const sample = { clearance: 0, water: 0 }
    let crossings = 0, wet = false
    for (let side = -20; side <= 250; side++) {
      const q = at(0, side)
      const y = field.heightAt(q.x, q.z, sample)
      const inRiver = sample.water >= .5
      if (inRiver !== wet) crossings++
      wet = inRiver
      if (side <= map.roadHalfWidth(m) + 5) {
        expect(wet).toBe(false)
        expect(y).toBeGreaterThan(p.y - 1)
      }
      if (side === middle) expect(wet).toBe(true)
      if (wet) {
        expect(Math.abs(y - level)).toBeLessThanOrEqual(1)
        expect(field.surfaceAt(q.x, q.z)).toBeCloseTo(y, 0)
      }
    }
    expect(crossings).toBe(2)
  }
})

it('rejects stale or misplaced features', () => {
  const warn = vi.spyOn(console,'warn').mockImplementation(() => {})
  try {
    expect(sceneryFor(crossing.id,'stale',16546)).toBeUndefined()
    expect(sceneryFor(crossing.id,crossing.routeHash,16546,
      {...crossing, features:{...crossing.features,velodrome:true}})).toBeUndefined()
  } finally { warn.mockRestore() }
})
