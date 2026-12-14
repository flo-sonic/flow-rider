import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { buildRoute } from '../../src/route/RouteBuilder'
import { type Animal, type Herd, HEAD, SPECIES, type Species, placeHerds, speciesGeometry, stepAnimal } from '../../src/world/Animals'
import { forestDensity } from '../../src/world/ScenerySpawner'
import { rng } from '../../src/world/noise'
import { TerrainField } from '../../src/world/TerrainMesh'

// A straight 20 km road east along 45° N, flat at 300 m: lots of meadow either side.
const route = buildRoute(Array.from({ length: 2001 }, (_, i) => ({ lat: 45, lon: 6 + i * 0.000127, elevationM: 300 })))
const field = new TerrainField(route)

describe('herds along the route', () => {
  const herds = placeHerds(route, field, 'english', null, 5)
  const animals = herds.flatMap((h) => h.animals)

  it('puts deer in Richmond Park, a stag with each herd', () => {
    expect(herds.length).toBeGreaterThan(10)
    expect(new Set(animals.map((a) => a.species))).toEqual(new Set(['hind', 'stag']))
    expect(animals.filter((a) => a.species === 'stag').length).toBeLessThanOrEqual(herds.length)
  })

  it('cows and sheep in the Alps and Flanders, sheep in Tuscany', () => {
    const kinds = (region: Parameters<typeof placeHerds>[2]) => new Set(placeHerds(route, field, region, null, 5).flatMap((h) => h.animals.map((a) => a.species)))
    expect([...kinds('continental')].every((s) => s === 'cow' || s === 'sheep')).toBe(true)
    expect(kinds('continental').has('cow')).toBe(true)
    expect(kinds('lowlands')).toEqual(new Set(['cow', 'sheep']))
    expect(kinds('mediterranean')).toEqual(new Set(['sheep']))
  })

  it('keeps them off the road, out of the woods and on the ground', () => {
    for (const a of animals) {
      expect(field.distanceToRoad(a.x, a.z, 20)).toBeGreaterThanOrEqual(12)
      expect(forestDensity(a.x, a.z)).toBeLessThanOrEqual(0.3)
      expect(a.y).toBeCloseTo(field.heightAt(a.x, a.z), 6)
    }
  })

  it('keeps them out of the buildings', () => {
    const blocked = (x: number) => x > route[0].x + 5000 && x < route[0].x + 10000
    for (const h of placeHerds(route, field, 'english', blocked, 5)) {
      for (const a of h.animals) expect(blocked(a.x)).toBe(false)
    }
  })

  it('are the same every ride', () => {
    const again = placeHerds(route, field, 'english', null, 5).flatMap((h) => h.animals)
    expect(again.map((a) => [a.x, a.z, a.species])).toEqual(animals.map((a) => [a.x, a.z, a.species]))
  })
})

describe('an animal’s day', () => {
  const herd: Herd = { x: 0, z: 0, radius: 10, animals: [] }
  const cow = (over: Partial<Animal> = {}): Animal => ({
    species: 'cow', x: 0, y: 0, z: 0, yaw: 0, color: 0, state: 'graze', left: 5, head: HEAD.cow.graze, stride: 0, herd, ...over,
  })

  it('mostly grazes, with its head down', () => {
    const a = cow()
    const r = rng(3)
    let grazing = 0
    for (let i = 0; i < 6000; i++) {
      stepAnimal(a, 0.05, 500, 0, r)
      if (a.state === 'graze') grazing++
    }
    expect(grazing / 6000).toBeGreaterThan(0.5)
  })

  it('stops, looks up and turns to the rider coming past', () => {
    const a = cow({ yaw: 0 })
    for (let i = 0; i < 100; i++) stepAnimal(a, 0.05, 20, Math.PI / 2, rng(1))
    expect(a.state).toBe('look')
    expect(a.head).toBeLessThan(0)
    expect(a.yaw).toBeCloseTo(Math.PI / 2, 1)
  })

  it('walks back when it strays from the herd', () => {
    const a = cow({ x: 30, z: 0, left: 0 })
    const r = rng(9)
    for (let i = 0; i < 2000; i++) stepAnimal(a, 0.05, 500, 0, r)
    expect(Math.hypot(a.x, a.z)).toBeLessThan(herd.radius + 3)
  })
})

/** Height of the lowest head vertex with the head turned by `angle` (as the vertex shader does it). */
function lowestHead(species: Species, angle: number): number {
  const g = speciesGeometry(species)
  const pos = g.getAttribute('position')
  const part = g.getAttribute('aPart')
  const pivot = g.getAttribute('aPivot')
  let low = Infinity
  for (let i = 0; i < pos.count; i++) {
    if (Math.round(part.getX(i)) !== 1) continue
    const y = pos.getY(i) - pivot.getX(i)
    const z = pos.getZ(i) - pivot.getY(i)
    low = Math.min(low, pivot.getX(i) + y * Math.cos(angle) - z * Math.sin(angle))
  }
  return low
}

describe('the animals’ shapes', () => {
  it.each(SPECIES)('%s: grazing brings its head down to the grass, looking up lifts it', (species) => {
    expect(lowestHead(species, HEAD[species].graze)).toBeLessThan(0.6)
    expect(lowestHead(species, HEAD[species].look)).toBeGreaterThan(0.6)
  })

  it.each(SPECIES)('%s: stands on the ground', (species) => {
    const box = new THREE.Box3().setFromBufferAttribute(speciesGeometry(species).getAttribute('position') as THREE.BufferAttribute)
    expect(box.min.y).toBeCloseTo(0, 6)
  })
})
