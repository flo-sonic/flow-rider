import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { RiderAvatar } from '../../src/world/RiderAvatar'

type Internals = {
  bottle: THREE.Mesh
  cagePos: THREE.Vector3
  head: THREE.Group
  arms: { side: number; bones: THREE.Bone[] }[]
  standing: number
}
const inside = (r: RiderAvatar) => r as unknown as Internals

/** Where the right hand is: end of the forearm bone (its +y axis, FOREARM = 0.27 m long). */
function rightHand(r: RiderAvatar): THREE.Vector3 {
  const fore = inside(r).arms.find((a) => a.side < 0)!.bones[1]
  return new THREE.Vector3(0, 0.27, 0).applyQuaternion(fore.quaternion).add(fore.position)
}

function rideFor(r: RiderAvatar, seconds: number, opts: { speed?: number; standing?: boolean } = {}) {
  for (let t = 0; t < seconds; t += 1 / 60) r.update(1 / 60, opts.speed ?? 8, 85, 3, 0, opts.standing)
}

describe('rider avatar drinking', () => {
  it('reaches the bottle, drinks from it at the mouth and puts it back', () => {
    const r = new RiderAvatar()
    const cage = inside(r).cagePos.clone()
    r.drink()
    rideFor(r, 0.92) // just after grabbing it
    expect(inside(r).bottle.position.distanceTo(cage)).toBeLessThan(0.03) // no jump out of the cage
    rideFor(r, 1.8) // drinking
    const head = inside(r).head
    const cap = new THREE.Vector3(0, 0.1, 0).applyQuaternion(inside(r).bottle.quaternion).add(inside(r).bottle.position)
    expect(cap.distanceTo(head.position.clone().add(new THREE.Vector3(0, -0.055, 0.115)))).toBeLessThan(0.03)
    expect(head.rotation.x).toBeLessThan(-0.2) // head tipped back
    expect(rightHand(r).distanceTo(head.position)).toBeLessThan(0.25)
    rideFor(r, 3.2)
    expect(r.drinking).toBe(false)
    expect(inside(r).bottle.position.distanceTo(cage)).toBeLessThan(1e-9)
    expect(head.rotation.x).toBeGreaterThan(-0.1) // no longer tipped back
    expect(rightHand(r).distanceTo(new THREE.Vector3(-0.185, 0.987, 0.575))).toBeLessThan(0.01) // back on the hood
  }, 15_000) // ~1.5 s alone (the first avatar sculpts the bike and hands); past the 5 s default when every core is busy

  it('drinks on its own every few minutes of riding, but not when stopped', () => {
    const stopped = new RiderAvatar()
    rideFor(stopped, 600, { speed: 0 })
    expect(stopped.drinking).toBe(false)
    const r = new RiderAvatar()
    let drinks = 0
    for (let t = 0; t < 20 * 60; t += 0.1) {
      const was = r.drinking
      r.update(0.1, 8, 85)
      if (r.drinking && !was) drinks++
    }
    expect(drinks).toBeGreaterThanOrEqual(2)
    expect(drinks).toBeLessThanOrEqual(5)
  })
})

describe('rider avatar standing', () => {
  it('follows the standing signal from the rider when given', () => {
    const r = new RiderAvatar()
    rideFor(r, 3, { standing: true })
    expect(inside(r).standing).toBeGreaterThan(0.95)
    rideFor(r, 3, { standing: false })
    expect(inside(r).standing).toBeLessThan(0.05)
  })
})
