import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { Birds, wingAngle } from '../../src/world/Birds'
import { windVector } from '../../src/world/sway'

describe('wind for the plants', () => {
  it('blows away from where it comes from (three.js: x = east, z = -north)', () => {
    const north = windVector(10, 0) // from the north: towards the south, +z
    expect(north.x).toBeCloseTo(0, 6)
    expect(north.z).toBeCloseTo(1, 6)
    const west = windVector(10, 270) // from the west: towards the east, +x
    expect(west.x).toBeCloseTo(1, 6)
    expect(west.z).toBeCloseTo(0, 6)
  })

  it('grows with the wind speed and stops growing in a gale', () => {
    expect(windVector(0, 0).strength).toBe(0)
    expect(windVector(7.5, 0).strength).toBeCloseTo(0.5, 6)
    expect(windVector(40, 0).strength).toBe(1)
  })
})

describe('wing beats', () => {
  it('holds the wings slightly up while gliding', () => {
    // glide 1: never flaps.
    for (let t = 0; t < 10; t += 0.13) expect(wingAngle(t, 0.3, 7, 1)).toBeCloseTo(0.14, 6)
  })

  it('flaps within a natural range and changes smoothly', () => {
    let prev = wingAngle(0, 0.2, 7, 0.3)
    for (let t = 0.001; t < 20; t += 0.001) {
      const a = wingAngle(t, 0.2, 7, 0.3)
      expect(a).toBeGreaterThan(-0.7)
      expect(a).toBeLessThan(1)
      expect(Math.abs(a - prev)).toBeLessThan(0.06) // no jumps between flapping and gliding
      prev = a
    }
  })
})

describe('birds around the rider', () => {
  const flat = () => 100
  const heading = new THREE.Vector3(0, 0, -1)

  function ride(birds: Birds, seconds: number, from = new THREE.Vector3(), speed = 8) {
    const pos = from.clone()
    for (let t = 0; t < seconds; t += 1 / 30) {
      pos.addScaledVector(heading, speed / 30)
      birds.update(1 / 30, pos, heading, speed, flat)
    }
    return pos
  }

  it('sends flocks over the road ahead, in the air', () => {
    const birds = new Birds(7)
    const rider = ride(birds, 4)
    expect(birds.birdCount).toBeGreaterThan(0)
    for (const p of birds.flockPositions) {
      expect(p.y).toBeGreaterThan(100) // above the ground
      expect(p.clone().sub(rider).dot(heading)).toBeGreaterThan(0) // ahead of the rider
    }
  })

  it('keeps only a few flocks and removes those left far behind', () => {
    const birds = new Birds(3)
    const rider = ride(birds, 600)
    expect(birds.birdCount).toBeLessThanOrEqual(48)
    for (const p of birds.flockPositions) expect(Math.hypot(p.x - rider.x, p.z - rider.z)).toBeLessThan(450)
  })

  it('flies only by day', () => {
    const birds = new Birds(5)
    birds.setDaylight(false)
    ride(birds, 120)
    expect(birds.birdCount).toBe(0)
  })
})
