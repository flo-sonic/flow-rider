import { describe, expect, it, vi } from 'vitest'
import type { Material, Mesh } from 'three'
import { BuildingIndex, planEntrance } from '../../src/world/buildings'
import { Precipitation } from '../../src/world/Precipitation'
import { TerrainField, TerrainMesh } from '../../src/world/TerrainMesh'
import { canopyVolume } from '../../src/world/canopyVolume'
import fir from '../../src/world/assets/fir-views.json'
import broadleaf from '../../src/world/assets/broadleaf-views.json'
import { FOREST_HALF_M, RIDE_HALF_M, RIDE_AHEAD_M, RIDE_CASTERS_M, RIDE_SHADOW_SIZE } from '../../src/world/forestLighting'
import stelvio from '../../src/route/presets/scenery/stelvio.json'
import circuit from '../../src/route/presets/scenery/nurburgring.json'
import { RideResolution } from '../../src/world/environment/Resolution'
import { roadSection, sceneryFor } from '../../src/world/environment/Scenery'
import { bakeGeology } from '../../src/world/geology'

function feed(policy: RideResolution, frames: number, interval: number) {
  for (let i = 0; i < frames; i++) policy.sample(interval)
}

describe('live ride render budget', () => {
  it('starts at one world pixel per CSS pixel at full size and respects native and 2x ceilings', () => {
    expect(new RideResolution(1440 * 847, 2).scale).toBe(1)
    expect(new RideResolution(600 * 400, 3).scale).toBe(2)
    expect(new RideResolution(600 * 400, 1.2).scale).toBe(1.2)
    const native = new RideResolution(1440 * 847, 1)
    feed(native, 4000, 10)
    expect(native.scale).toBe(1)
  })

  it('requires sustained headroom, cools down and ignores alternating slow windows', () => {
    const policy = new RideResolution(1440 * 847, 2)
    feed(policy, 2000, 10)
    expect(policy.scale).toBe(1)
    feed(policy, 100, 10)
    expect(policy.scale).toBe(1.25)
    feed(policy, 250, 40)
    expect(policy.scale).toBe(1.25)
    for (let i = 0; i < 6; i++) {
      feed(policy, 75, 40)
      feed(policy, 100, 30)
    }
    expect(policy.scale).toBe(1.25)
    feed(policy, 75, 40)
    policy.interrupt()
    feed(policy, 75, 40)
    expect(policy.scale).toBe(1.25)
    feed(policy, 75, 40)
    expect(policy.scale).toBe(1)
  })

  it('starts a new route without inheriting a slow window or cooldown', () => {
    const first = new RideResolution(800_000, 2)
    feed(first, 75, 40)
    const next = new RideResolution(800_000, 2)
    feed(next, 75, 40)
    expect(next.scale).toBe(1.25)
    feed(next, 75, 40)
    expect(next.scale).toBe(1)
  })
})

describe('optional flagship scenery', () => {
  it('does not opt other presets or imported routes into shared settings', () => {
    for (const id of ['alpe-dhuez', 'user-123', 'import', '']) {
      expect(sceneryFor(id, stelvio.routeHash, 25000, { ...stelvio, id })).toBeUndefined()
    }
    expect(sceneryFor('stelvio', stelvio.routeHash, 25000)?.features.village).toBe(true)
    const ring = sceneryFor('nurburgring', circuit.routeHash, 25000)!
    expect(ring.features.geology).toBe(false)
    expect(roadSection(ring, 0)?.paint).toBe('edge')
  })

  it('rejects invalid files without throwing, including overlaps and missing models', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const line = stelvio.lines[0]
    const anchor = { lat: 46, lon: 10, heading: 120, model: 'waysideCross', elevation: 'ground', exclusionM: 4 }
    try {
      const bad = [null, {}, ...[
        { routeHash: 'wrong' }, { version: 2 }, { source: {} }, { features: {} }, { landmarks: {} },
        { lines: [{ ...line, offset: NaN }] }, { lines: [{ ...line, asset: 'missing' }] },
        { lines: [line, line] }, { lines: [line, { ...line, asset: 'reflector' }] },
        { lines: [{ ...line, spacing: 0 }] }, { roads: [stelvio.roads[0], stelvio.roads[0]] },
        { roads: [{ ...stelvio.roads[0], to: 0 }] }, { roads: [{ ...stelvio.roads[0], to: -2 }] },
        { landmarks: [anchor, anchor] }, { landmarks: [{ ...anchor, model: 'unknown' }] },
      ].map(changes => ({ ...stelvio, ...changes }))]
      for (const input of bad) expect(sceneryFor('stelvio', stelvio.routeHash, 25000, input)).toBeUndefined()
      expect(warn).toHaveBeenCalledTimes(bad.length)
    } finally { warn.mockRestore() }
  })

  it('uses half-open intervals through a lap and preserves feature switches', () => {
    const base = circuit.roads[0]
    const s = sceneryFor('nurburgring', circuit.routeHash, 25000, {
      ...circuit, features: { ...circuit.features, road: false },
      roads: [{ ...base, to: 120 }, { ...base, from: 120, to: 25000, paint: 'none' }],
    })!
    expect(s.features.road).toBe(false)
    expect(roadSection(s, 119.9)?.paint).toBe('edge')
    expect(roadSection(s, 120)?.paint).toBe('none')
    expect(roadSection(s, 25000)).toBeUndefined()
    expect(roadSection(s, 25000 % 25000)?.paint).toBe('edge')
  })

  it('keeps low ground neutral and bakes the same high relief independently of load order', () => {
    const heights = new Int16Array(25).fill(2400)
    heights[13] += 36
    heights[11] -= 18
    heights[7] = 1000
    const a = bakeGeology(heights, 5, 5, 24)
    expect(a[7]).toBe(128)
    expect(a[12]).not.toBe(128)
    expect(bakeGeology(heights, 5, 5, 24)).toEqual(a)
  })
})

describe('flagship streaming and lighting', () => {
  it('reacts to repeated long tail stalls even with good p95, and holds 1× as the floor', () => {
    const policy = new RideResolution(800_000, 2)
    const window = () => {
      feed(policy, 98, 29)
      policy.sample(79)
      return policy.sample(79)
    }
    expect(window()).toBeUndefined()
    expect(window()).toMatchObject({ previous: 1.25, scale: 1, p95: 29, p99: 79 })
    feed(policy, 500, 60)
    expect(policy.scale).toBe(1)
  })

  it('retains the original shadow texel pitch and a guard band around the camera', () => {
    expect(RIDE_HALF_M / RIDE_SHADOW_SIZE).toBe(FOREST_HALF_M / 4096)
    expect(RIDE_CASTERS_M).toBeGreaterThan(RIDE_AHEAD_M + Math.SQRT2 * RIDE_HALF_M + 19)
    expect(RIDE_HALF_M - RIDE_AHEAD_M).toBeGreaterThan(30)
  })

  it('simplifies distant crowns without moving the trunk or changing its UV projection', () => {
    for (const data of [fir, broadleaf]) {
      const near = canopyVolume(data), far = canopyVolume(data, true)
      expect(far.index!.count).toBe(near.index!.count / 2)
      const rows = near.attributes.position.count / 3
      for (let panel = 0; panel < 3; panel++) {
        for (let i = 0; i < 6; i++) {
          const a = panel * rows + Math.floor(i / 2) * 4 + i % 2, b = panel * 6 + i
          const p = near.attributes.position, q = far.attributes.position
          expect(p.getY(a)).toBe(q.getY(b))
          expect(near.attributes.uv.getY(a)).toBe(far.attributes.uv.getY(b))
          expect(Math.hypot(q.getX(b), q.getZ(b)) + 1e-6).toBeGreaterThanOrEqual(Math.hypot(p.getX(a), p.getZ(a)))
        }
      }
      near.dispose()
      far.dispose()
    }
  })

  it('reserves newly placed walls across cell boundaries', () => {
    const walks = new BuildingIndex([])
    expect(walks.blocked(-25, 0)).toBe(false)
    walks.add([{x:-26,z:-1}, {x:-24,z:-1}, {x:-24,z:1}, {x:-26,z:1}])
    expect(walks.blocked(-25.5, 0.1)).toBe(true)
    expect(walks.blocked(-24.5, -0.1)).toBe(true)
    expect(walks.blocked(-26.1, 0, 0.2)).toBe(true)
  })
})

describe('Stelvio restart and weather preparation', () => {
  const field = new TerrainField([
    { x: 0, z: 0, elevationM: 0, distanceFromStartM: 0 },
    { x: 100, z: 0, elevationM: 0, distanceFromStartM: 100 },
  ] as ConstructorParameters<typeof TerrainField>[0])

  it('keeps bounded restart tiles apart from live terrain and reuses them on arrival', () => {
    const terrain = new TerrainMesh(field)
    terrain.preloadRestart(0, 0, Infinity)
    expect(terrain.remaining(0, 0)).toBeGreaterThan(0)
    expect(terrain.restartAtStart()).toBe(true)
    expect(terrain.group.children.length).toBeGreaterThan(0)
    expect(terrain.group.children.length).toBeLessThan(110)
    expect(terrain.group.children.every(mesh => mesh.frustumCulled)).toBe(true)
    expect(terrain.restartAtStart()).toBe(false)
    terrain.dispose()
    expect(terrain.group.children).toHaveLength(0)
  })

  it('disposes prefetched geometry when a seek or route exit interrupts the approach', () => {
    const terrain = new TerrainMesh(field)
    terrain.preloadRestart(0, 0, Infinity)
    const tile = terrain.group.children[0] as Mesh
    const dispose = vi.spyOn(tile.geometry, 'dispose')
    terrain.cancelRestart()
    expect(dispose).toHaveBeenCalledOnce()
    expect(terrain.restartAtStart()).toBe(false)
    terrain.preloadRestart(0, 0, Infinity)
    terrain.dispose()
    expect(terrain.group.children).toHaveLength(0)
  })

  it('warms snow without exposing it and restores draw ranges and rain state', () => {
    const weather = new Precipitation()
    const [rain, snow] = weather.group.children as Mesh[]
    weather.set('rain', 1.5)
    const count = snow.geometry.drawRange.count
    weather.warm(() => {
      expect(snow.visible).toBe(true)
      expect(snow.geometry.drawRange.count).toBe(1)
      expect((snow.material as Material).colorWrite).toBe(false)
      expect(rain.geometry.drawRange.count).toBe(count * 2)
    })
    expect(rain.visible).toBe(true)
    expect(snow.visible).toBe(false)
    expect(snow.geometry.drawRange.count).toBe(count)
    weather.set('snow', 1.5)
    expect(snow.visible).toBe(true)
    expect((snow.material as Material).colorWrite).toBe(true)
    weather.dispose()
  })
})

describe('village access clearance', () => {
  const flat = { distanceToEdge: (x: number) => 7 - x, surfaceAt: () => 0 }
  const door = { x: 0, z: 0, nx: 1, nz: 0, floor: 0.18 }

  it('connects a supported landing to the verge and stops before the lane', () => {
    const access = planEntrance(door, flat, () => false)!
    expect(access.level).toBe(0.04)
    expect(access.rows.at(-1)![1].x).toBeCloseTo(5.65)
    expect(access.rows.flat().every(p => flat.distanceToEdge(p.x) >= 0.35)).toBe(true)
  })

  it('opens a door beside the street onto a shortened landing, and skips one with no room', () => {
    const access = planEntrance({ ...door, x: 5.5 }, flat, () => false)!
    expect(access.rows).toHaveLength(1)
    expect(Math.max(...access.landing.map(p => p.x))).toBeCloseTo(6.55)
    expect(access.landing.every(p => flat.distanceToEdge(p.x) >= 0.35)).toBe(true)
    expect(planEntrance({ ...door, x: 6.3 }, flat, () => false)).toBeUndefined()
  })

  it('rejects a high door, steep slopes and an obstruction across one side', () => {
    expect(planEntrance({ ...door, floor: 1 }, flat, () => false)).toBeUndefined()
    expect(planEntrance(door, { ...flat, surfaceAt: (x: number) => Math.max(0, x - 2) * 0.45 }, () => false)).toBeUndefined()
    expect(planEntrance(door, flat, (x, z) => x > 3 && z > 0.5)).toBeUndefined()
  })
})
