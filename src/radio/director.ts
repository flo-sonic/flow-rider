// The team director in the rider's ear: decides what to say, and when, from the route, the
// wind, the pace partner and the rider's power. Lines are written to be spoken: short
// bursts, rounded numbers, a few wordings each so they don't repeat. "|" marks a breath.

import { sampleRoute, type RoutePoint } from '../route/RouteBuilder'
import type { Climb } from './climbs'

export type Urgency = 'calm' | 'firm' | 'urgent'
export interface RadioLine { key: string; text: string; urgency: Urgency; priority: number }

export interface DirectorInput {
  nowS: number // moving time
  routeM: number // position within the lap
  lap: number
  lapLengthM: number
  points: RoutePoint[]
  climbs: Climb[]
  wind: { speedMs: number; fromDeg: number } | null // 10 m wind
  gapS: number | null // to the pace partner: > 0 the rider is ahead
  pacerKind: 'ghost' | 'plan' | null
  powerW: number
  targetW: number | null // pacing plan or training target the rider has to hold themselves (not ERG)
  units: 'metric' | 'imperial'
}

const MIN_GAP_S = 15 // quiet time between lines…
const BYPASS_PRIORITY = 80 // …unless it's this important
const GAP_EVERY_S = 180
const GAP_CHANGE_S = 15
const FUEL_FIRST_S = 20 * 60
const FUEL_EVERY_S = 30 * 60
const POWER_COOLDOWN_S = 90
const WIND_COOLDOWN_S = 240
const WIND_MIN_MS = 5 // 10 m wind below ~18 km/h: not worth a word
const POWER_TAU_S = 15

export class Director {
  private spoken = new Set<string>()
  private lastLineS = -Infinity
  private lastAt = new Map<string, number>()
  private lastGap: { atS: number; gapS: number } | null = null
  private fuelCount = 0
  private power: number | null = null
  private target: number | null = null
  private lastS: number | null = null

  constructor(private readonly rand: () => number = Math.random) {}

  /** The line to say now, or null. Call about once a second, and only while nothing is playing. */
  update(input: DirectorInput): RadioLine | null {
    this.trackPower(input)
    const candidates = [
      this.finish(input),
      this.climb(input),
      this.wind(input),
      this.coachPower(input),
      this.gap(input),
      this.fuel(input),
    ].filter((c): c is RadioLine => c !== null)
    candidates.sort((a, b) => b.priority - a.priority)
    const line = candidates.find((c) => c.priority >= BYPASS_PRIORITY || input.nowS - this.lastLineS >= MIN_GAP_S)
    if (!line) return null
    this.spoken.add(line.key)
    this.lastLineS = input.nowS
    this.lastAt.set(line.key.split(':')[0], input.nowS)
    if (line.key.startsWith('gap')) this.lastGap = { atS: input.nowS, gapS: input.gapS ?? 0 }
    if (line.key.startsWith('fuel')) this.fuelCount++
    return line
  }

  private pick(...variants: string[]): string {
    return variants[Math.min(variants.length - 1, Math.floor(this.rand() * variants.length))]
  }

  private fresh(key: string): boolean {
    return !this.spoken.has(key)
  }

  private cooledDown(kind: string, nowS: number, cooldownS: number): boolean {
    return nowS - (this.lastAt.get(kind) ?? -Infinity) >= cooldownS
  }

  private trackPower({ nowS, powerW, targetW }: DirectorInput): void {
    const dt = this.lastS === null ? 0 : Math.max(0, nowS - this.lastS)
    this.lastS = nowS
    const k = 1 - Math.exp(-dt / POWER_TAU_S)
    this.power = this.power === null ? powerW : this.power + (powerW - this.power) * k
    if (targetW === null) this.target = null
    else this.target = this.target === null ? targetW : this.target + (targetW - this.target) * k
  }

  // Final kilometres of the lap, and the line itself.
  private finish({ routeM, lap, lapLengthM, units }: DirectorInput): RadioLine | null {
    if (lapLengthM < 3000) return null
    if (lap > 0 && routeM < 300 && this.fresh(`finish:${lap - 1}:line`))
      return {
        key: `finish:${lap - 1}:line`, urgency: 'urgent', priority: 100,
        text: this.pick('Yes! | You did it! | What a ride!', 'Over the line! | Chapeau, | chapeau!', "That's it, | you're there! | Brilliant riding!"),
      }
    const toGo = lapLengthM - routeM
    if (toGo <= 250 && this.fresh(`finish:${lap}:sprint`))
      return { key: `finish:${lap}:sprint`, urgency: 'urgent', priority: 100, text: this.pick('Sprint! | Go, go, go!', 'Now! | Sprint, | all the way to the line!') }
    if (toGo > 500 && toGo <= 1000 && this.fresh(`finish:${lap}:1k`))
      return {
        key: `finish:${lap}:1k`, urgency: 'urgent', priority: 90,
        text: this.pick('Last kilometre! | Everything now, | everything!', 'Flamme rouge! | Empty the tank, | nothing left for later!', 'One k to go! | Give it everything!'),
      }
    if (lapLengthM >= 10_000 && toGo > 3500 && toGo <= 5000 && this.fresh(`finish:${lap}:5k`))
      return {
        key: `finish:${lap}:5k`, urgency: 'firm', priority: 30,
        text: this.pick(
          `${km(toGo, units)} to go. | Start moving up, | stay out of the wind.`,
          `Okay, | ${km(toGo, units)} to the line. | Stay calm, | be ready for the final.`,
        ),
      }
    return null
  }

  private climb(input: DirectorInput): RadioLine | null {
    const { routeM, lap, lapLengthM, climbs, units } = input
    for (let idx = 0; idx < climbs.length; idx++) {
      const c = climbs[idx]
      const ahead = c.startM >= routeM ? c.startM - routeM : c.startM + lapLengthM - routeM
      const climbLap = c.startM >= routeM ? lap : lap + 1
      const key = (stage: string) => `climb:${climbLap}:${idx}:${stage}`
      const onClimb = routeM >= c.startM && routeM < c.topM
      const toTop = c.topM - routeM

      if (onClimb && c.lengthM >= 1200 && toTop <= 500 && this.fresh(`climb:${lap}:${idx}:top`))
        return {
          key: `climb:${lap}:${idx}:top`, urgency: 'urgent', priority: 70,
          text: this.pick(
            `${metres(500, units)} to the top! | Empty it, | you can recover on the descent.`,
            'Nearly there! | Five hundred to the top, | push over it!',
          ),
        }
      const footKey = onClimb ? `climb:${lap}:${idx}:foot` : key('foot')
      if ((ahead <= 150 || (onClimb && routeM - c.startM <= 250)) && this.fresh(footKey))
        return {
          key: footKey, urgency: 'firm', priority: 80,
          text: this.pick(
            "Here we go, | this is the climb. | Find your rhythm, | don't go too hard in the first k.",
            `Climb starts now. | ${km(c.lengthM, units, 1)}, | ${pct(c.avgGrade)}. | Ride your own pace.`,
            "Okay, | we're on the climb. | Settle in, | breathe, | your tempo.",
          ),
        }
      if (ahead > 300 && ahead <= 1000 && this.fresh(key('near')))
        return {
          key: key('near'), urgency: 'firm', priority: 60,
          text: this.pick(
            `${km(1000, units)} to the climb. | Move up now, | be at the front at the bottom.`,
            `One k to the foot. | Drink something, | and get yourself in position.`,
          ),
        }
      if (ahead > 2500 && ahead <= 5000 && this.fresh(key('far'))) {
        const steep = c.maxGrade >= c.avgGrade + 3 ? ` | Steepest bit is ${pct(c.maxGrade)}, | ${where(c)}.` : ''
        return {
          key: key('far'), urgency: 'calm', priority: 35,
          text: this.pick(
            `Okay, | ${km(ahead, units)} to the foot of the climb. | It's ${km(c.lengthM, units, 1)} at ${pct(c.avgGrade)}.${steep}`,
            `Listen, | climb coming up in ${km(ahead, units)}. | ${cap(km(c.lengthM, units, 1))}, | average ${pct(c.avgGrade)}.${steep} | Save something for it.`,
          ),
        }
      }
    }
    return null
  }

  // A change of wind on the road ahead: a crosswind or headwind section after a turn.
  private wind({ wind, points, routeM, lap, lapLengthM, nowS, units }: DirectorInput): RadioLine | null {
    if (!wind || wind.speedMs < WIND_MIN_MS || points.length < 2 || !this.cooledDown('wind', nowS, WIND_COOLDOWN_S)) return null
    const now = windAt(points, routeM, lapLengthM, wind)
    for (const ahead of [1500, 2000, 2500]) {
      const next = windAt(points, routeM + ahead, lapLengthM, wind)
      const after = windAt(points, routeM + ahead + 400, lapLengthM, wind)
      if (next === now || next !== after || next === 'tail' || next === 'mixed') continue
      const key = `wind:${lap}:${Math.round((routeM + ahead) / 1000)}`
      if (!this.fresh(key)) continue
      const dist = km(ahead, units)
      if (next === 'head')
        return {
          key, urgency: 'firm', priority: 50,
          text: this.pick(
            `Headwind after the turn, | in ${dist}. | Stay sheltered, | don't waste anything.`,
            `Heads up, | in ${dist} we turn into the wind. | Small gear, | keep it smooth.`,
          ),
        }
      const side = next === 'cross-left' ? 'left' : 'right'
      return {
        key, urgency: 'firm', priority: 50,
        text: this.pick(
          `Careful, | crosswind from the ${side} in ${dist}. | Be on the front, | don't get caught in the gutter.`,
          `Wind from the ${side} after the turn, | ${dist}. | Be in the front, | echelons could go.`,
        ),
      }
    }
    return null
  }

  private coachPower({ nowS, targetW }: DirectorInput): RadioLine | null {
    if (targetW === null || this.target === null || this.power === null || nowS < 60 || this.target < 50) return null
    if (!this.cooledDown('power', nowS, POWER_COOLDOWN_S)) return null
    const target = watts(this.target)
    const power = watts(this.power)
    if (this.power > this.target * 1.12)
      return {
        key: `power:${nowS}`, urgency: 'firm', priority: 40,
        text: this.pick(
          `Hold ${target}. | Don't go into the red yet, | it's a long way.`,
          `Easy, | easy. | You're at ${power}, | we want ${target}. | Save it.`,
        ),
      }
    if (this.power < this.target * 0.85)
      return {
        key: `power:${nowS}`, urgency: 'firm', priority: 40,
        text: this.pick(
          `Come on, | you're at ${power}. | We need ${target}, | lift it a bit.`,
          `A bit more, | ${target} is the number. | You've got it in the legs.`,
        ),
      }
    return null
  }

  private gap({ gapS, pacerKind, nowS, climbs, routeM }: DirectorInput): RadioLine | null {
    if (gapS === null || pacerKind === null || nowS < 30) return null
    const last = this.lastGap
    const due = !last || nowS - last.atS >= GAP_EVERY_S || (Math.abs(gapS - last.gapS) >= GAP_CHANGE_S && nowS - last.atS >= 60)
    if (!due || Math.abs(gapS) < 5) return null
    const key = `gap:${nowS}`
    const t = duration(Math.abs(gapS))
    const trend = last && pacerKind === 'ghost' ? (Math.abs(gapS) < Math.abs(last.gapS) - 3 ? 'closing' : Math.abs(gapS) > Math.abs(last.gapS) + 3 ? 'growing' : 'steady') : 'steady'
    if (pacerKind === 'plan')
      return gapS > 0
        ? { key, urgency: 'calm', priority: 30, text: this.pick(`${cap(t)} up on the schedule. | Good, | stay calm.`, `You're ${t} ahead of plan. | Don't overdo it.`) }
        : { key, urgency: 'calm', priority: 30, text: this.pick(`${cap(t)} down on the schedule. | Lift it a little.`, `We're ${t} behind the plan. | Small steps, | bring it back.`) }
    if (gapS > 0)
      return {
        key, urgency: 'calm', priority: 30,
        text: trend === 'growing'
          ? this.pick(`You've got ${t} on your ghost now, | and it's growing. | Super, | keep going.`)
          : this.pick(`You've got ${t} on your ghost. | Keep it steady, | don't get excited.`, `${cap(t)} ahead of your ghost. | Good riding.`),
      }
    const climbSoon = climbs.some((c) => c.startM > routeM && c.startM - routeM < 5000)
    return {
      key, urgency: 'calm', priority: 30,
      text: trend === 'closing'
        ? this.pick(`Gap is ${t}, | it's coming down. | Keep pressing.`, `${cap(t)} to the break now. | You're closing, | stay on it.`)
        : trend === 'growing'
          ? this.pick(`Gap is going out, | ${t} now. | You need to lift it a bit.`)
          : this.pick(
            `Gap to the break is ${t}.${climbSoon ? ' | We bring it back on the climb.' : ' | Steady, | no panic.'}`,
            `Your ghost is ${t} up the road. | Stay calm, | ride your pace.`,
          ),
    }
  }

  // Eat and drink, at a quiet moment.
  private fuel({ nowS, climbs, routeM, units }: DirectorInput): RadioLine | null {
    const dueS = FUEL_FIRST_S + this.fuelCount * FUEL_EVERY_S
    if (nowS < dueS) return null
    const onClimb = climbs.some((c) => routeM >= c.startM - 1000 && routeM < c.topM)
    if (onClimb) return null
    const next = climbs.find((c) => c.startM - routeM >= 3000 && c.startM - routeM <= 15_000)
    const key = `fuel:${this.fuelCount}`
    if (this.fuelCount % 2 === 1)
      return { key, urgency: 'calm', priority: 20, text: this.pick('Drink. | Take a few sips, | while it\'s easy.', 'Have a drink now, | little and often.') }
    return {
      key, urgency: 'calm', priority: 20,
      text: next
        ? this.pick(`Eat now, | it's quiet until the climb. | ${cap(km(next.startM - routeM, units))} to go to the foot.`, 'Eat something now, | before the climb. | Not later.')
        : this.pick('Time to eat something. | Little and often.', 'Eat now, | while it\'s quiet.'),
    }
  }
}

type WindClass = 'head' | 'tail' | 'cross-left' | 'cross-right' | 'mixed'

/** How the wind hits the road over the 300 m from `atM` (wrapping into the next lap). */
export function windAt(points: RoutePoint[], atM: number, lapLengthM: number, wind: { fromDeg: number }): WindClass {
  const a = sampleRoute(points, ((atM % lapLengthM) + lapLengthM) % lapLengthM)
  const b = sampleRoute(points, (((atM + 300) % lapLengthM) + lapLengthM) % lapLengthM)
  if (Math.hypot(b.x - a.x, b.z - a.z) < 100) return 'mixed' // hairpins or the lap's end: no clear direction
  const bearing = (Math.atan2(b.x - a.x, b.z - a.z) * 180) / Math.PI
  const rel = ((wind.fromDeg - bearing) * Math.PI) / 180
  const head = Math.cos(rel)
  const cross = Math.sin(rel) // > 0: from the right
  if (head >= 0.7) return 'head'
  if (head <= -0.7) return 'tail'
  if (Math.abs(cross) >= 0.7) return cross > 0 ? 'cross-right' : 'cross-left'
  return 'mixed'
}

// --- Numbers as a director says them -------------------------------------------------------

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const watts = (w: number) => String(Math.round(w / 5) * 5)
const pct = (g: number) => `${g < 10 ? Math.round(g * 10) / 10 : Math.round(g)} percent`

/** "5 k", "7.2 k", "800 metres"; imperial: "3 miles", "half a mile". */
export function km(m: number, units: 'metric' | 'imperial', decimals = 0): string {
  if (units === 'imperial') {
    const mi = m / 1609.344
    if (mi < 0.75) return mi < 0.375 ? 'a quarter mile' : 'half a mile'
    const r = decimals && mi < 10 ? Math.round(mi * 10) / 10 : Math.round(mi)
    return `${r} ${r === 1 ? 'mile' : 'miles'}`
  }
  if (m < 950) return metres(m, units)
  const k = m / 1000
  const r = decimals && k < 10 ? Math.round(k * 10) / 10 : Math.round(k)
  return `${r} k`
}

export function metres(m: number, units: 'metric' | 'imperial'): string {
  return units === 'imperial' ? `${Math.round((m * 1.0936) / 50) * 50} yards` : `${Math.round(m / 50) * 50} metres`
}

/** "45 seconds", "a minute 20", "2 minutes". */
export function duration(s: number): string {
  if (s < 60) return `${Math.max(5, Math.round(s / 5) * 5)} seconds`
  const r = Math.round(s / 10) * 10
  const min = Math.floor(r / 60)
  const sec = r % 60
  const minutes = min === 1 ? 'a minute' : `${min} minutes`
  return sec ? `${minutes} ${sec}` : minutes
}

function where(c: Climb): string {
  const f = (c.maxGradeAtM - c.startM) / Math.max(1, c.lengthM)
  return f < 0.33 ? 'right at the bottom' : f < 0.66 ? 'in the middle' : 'near the top'
}
