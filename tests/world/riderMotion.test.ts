import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { RiderAvatar } from '../../src/world/RiderAvatar'

type Bones = { bones: THREE.Bone[] }
type Internals = {
  bike: THREE.Group
  crankAngle: number
  torsoBones: THREE.Bone[]
  head: THREE.Group
  legs: (Bones & { side: number; shoe: THREE.Mesh })[]
  arms: (Bones & { side: number; t: number; to: string })[]
  grip: string
  glance: unknown
}
const inside = (r: RiderAvatar) => r as unknown as Internals
const THIGH = 0.45, SHIN = 0.45, UPPER_ARM = 0.29, FOREARM = 0.27

/** End of a two-bone chain: the second bone's +y, `len` long. */
const chainEnd = (b: THREE.Bone, len: number) => new THREE.Vector3(0, len, 0).applyQuaternion(b.quaternion).add(b.position)

/** Rides one pedal stroke in small steps, calling `each` after every step. */
function stroke(r: RiderAvatar, cadence: number, opts: { standing?: boolean; effort?: number; speed?: number; gradient?: number }, each: () => void) {
  const steps = 72
  for (let i = 0; i < steps; i++) {
    r.update(60 / cadence / steps, opts.speed ?? 6, cadence, opts.gradient ?? 0, 0, opts.standing, opts.effort)
    each()
  }
}

function settle(r: RiderAvatar, seconds: number, opts: { standing?: boolean; effort?: number; speed?: number; gradient?: number; cadence?: number }) {
  for (let t = 0; t < seconds; t += 1 / 60) r.update(1 / 60, opts.speed ?? 6, opts.cadence ?? 85, opts.gradient ?? 0, 0, opts.standing, opts.effort)
}

describe('rider avatar motion', () => {
  it.each([[false, 90, 0.7], [true, 65, 1.2]])('keeps feet on the pedals and hands on the bars (standing: %s)', (standing, cadence, effort) => {
    const r = new RiderAvatar()
    settle(r, 3, { standing, cadence, effort })
    const { bike, legs, arms } = inside(r)
    stroke(r, cadence, { standing, effort }, () => {
      for (const { bones, shoe } of legs) {
        // Ankle: from the shoe (its origin is the pedal axle), in the shoe's frame, on the rocking bike.
        const ankle = new THREE.Vector3(0, 0.085, -0.075).applyQuaternion(shoe.quaternion).add(shoe.position).applyQuaternion(bike.quaternion)
        expect(chainEnd(bones[1], SHIN).distanceTo(ankle)).toBeLessThan(2e-3)
        expect(bones[0].position.distanceTo(bones[1].position)).toBeCloseTo(THIGH, 3)
      }
      for (const { side, bones } of arms) {
        const hood = new THREE.Vector3(0.185 * side, 0.987, 0.575).applyQuaternion(bike.quaternion)
        expect(chainEnd(bones[1], FOREARM).distanceTo(hood)).toBeLessThan(2e-3)
        expect(bones[0].position.distanceTo(bones[1].position)).toBeCloseTo(UPPER_ARM, 3)
      }
    })
  }, 15_000) // ~1.5 s alone (the first avatar sculpts the bike and hands); past the 5 s default when every core is busy

  it('out of the saddle, rocks the bike away from the pushing leg under a steady body', () => {
    const r = new RiderAvatar()
    settle(r, 3, { standing: true, cadence: 65, effort: 1.1 })
    const { bike, torsoBones } = inside(r)
    const sway: number[] = []
    const hipX: number[] = []
    const hipY: number[] = []
    stroke(r, 65, { standing: true, effort: 1.1 }, () => {
      const push = Math.sin(inside(r).crankAngle) // +x leg pushing down
      if (Math.abs(push) > 0.9) expect(Math.sign(bike.rotation.z)).toBe(Math.sign(push)) // leans to -x when +x pushes
      sway.push(bike.rotation.z)
      hipX.push(torsoBones[0].position.x)
      hipY.push(torsoBones[0].position.y)
    })
    const range = (v: number[]) => Math.max(...v) - Math.min(...v)
    expect(range(sway)).toBeGreaterThan(0.12) // several degrees each way
    expect(range(hipX)).toBeLessThan(0.05) // the hips stay over the bike's line
    expect(range(hipY)).toBeGreaterThan(0.02) // and drop onto each downstroke
  })

  it('sits still in the saddle: no rocking bike, no bobbing hips', () => {
    const r = new RiderAvatar()
    settle(r, 3, { cadence: 90, effort: 0.6 })
    const sway: number[] = []
    const hipY: number[] = []
    stroke(r, 90, { effort: 0.6 }, () => {
      sway.push(inside(r).bike.rotation.z)
      hipY.push(inside(r).torsoBones[0].position.y)
    })
    expect(Math.max(...sway.map(Math.abs))).toBeLessThan(0.005)
    expect(Math.max(...hipY) - Math.min(...hipY)).toBeLessThan(0.002)
  })

  it('keeps the upper body quiet seated at threshold: no swaying shoulders, no pumping arms', () => {
    const r = new RiderAvatar()
    settle(r, 5, { cadence: 85, effort: 1, speed: 9 })
    const shoulderX: number[] = []
    const hipX: number[] = []
    const elbowBend: number[] = []
    stroke(r, 85, { effort: 1, speed: 9 }, () => {
      const arm = inside(r).arms.find((a) => a.side > 0)!
      const [upper, fore] = arm.bones
      const hand = chainEnd(fore, FOREARM)
      shoulderX.push(upper.position.x)
      hipX.push(inside(r).torsoBones[0].position.x)
      elbowBend.push(upper.position.clone().sub(fore.position).angleTo(hand.sub(fore.position)))
    })
    const range = (v: number[]) => Math.max(...v) - Math.min(...v)
    expect(range(shoulderX)).toBeLessThan(0.01) // under a centimetre of sway
    expect(range(hipX)).toBeLessThan(0.003) // sitting on the saddle
    expect(range(elbowBend)).toBeLessThan(0.1) // elbows hold their bend
  })

  it('works the upper body harder at high effort and low cadence', () => {
    const shoulderRoll = (cadence: number, effort: number) => {
      const r = new RiderAvatar()
      settle(r, 5, { cadence, effort })
      const rolls: number[] = []
      stroke(r, cadence, { effort }, () => rolls.push(new THREE.Vector3(1, 0, 0).applyQuaternion(inside(r).torsoBones[1].quaternion).y))
      return Math.max(...rolls) - Math.min(...rolls)
    }
    expect(shoulderRoll(60, 1.3)).toBeGreaterThan(2 * shoulderRoll(95, 0.5))
  })

  it('freewheeling through a corner, puts the outside pedal down', () => {
    const r = new RiderAvatar()
    for (let t = 0; t < 4; t += 1 / 60) r.update(1 / 60, 10, 0, 0, 0.3) // left-hand corner
    const a = inside(r).crankAngle
    // The +x (left, inside) crank at the top, the right one down.
    expect(Math.cos(a)).toBeGreaterThan(0.99)
  })

  it.each([
    ['drops', 14, 0],
    ['tops', 4, 7],
    ['hoods', 8, 2],
  ])('moves the hands to the %s (%s m/s at %s percent)', (grip, speed, gradient) => {
    const r = new RiderAvatar()
    settle(r, 12, { speed, gradient, cadence: 80 })
    expect(inside(r).grip).toBe(grip)
    expect(inside(r).arms.every((a) => a.t === 1 && a.to === grip)).toBe(true)
  })

  it('stands on the hoods', () => {
    const r = new RiderAvatar()
    settle(r, 12, { speed: 14 }) // in the drops
    settle(r, 2, { speed: 14, standing: true }) // sprint
    expect(inside(r).grip).toBe('hoods')
  })

  it('glances around now and then when riding calmly, but holds the head still out of the saddle', () => {
    const r = new RiderAvatar()
    const yaw: number[] = []
    const pitch: number[] = []
    for (let t = 0; t < 180; t += 1 / 30) {
      r.update(1 / 30, 8, 85, 0, 0, false)
      yaw.push(Math.abs(inside(r).head.rotation.y))
      pitch.push(inside(r).head.rotation.x)
    }
    expect(Math.max(...yaw)).toBeGreaterThan(0.25) // to the side
    expect(Math.max(...pitch)).toBeGreaterThan(0.3) // down at the computer
    expect(yaw.filter((y) => y < 0.1).length / yaw.length).toBeGreaterThan(0.75) // mostly down the road

    const s = new RiderAvatar()
    settle(s, 3, { standing: true, cadence: 65 })
    for (let t = 0; t < 60; t += 1 / 30) {
      s.update(1 / 30, 5, 65, 0, 0, true)
      expect(Math.abs(inside(s).head.rotation.y)).toBeLessThan(0.05)
    }
  })
})
