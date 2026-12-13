// Structured interval trainings. Power targets are fractions of FTP; a step either holds
// one target or ramps linearly from `from` to `to` (warm-up, cool-down).

export type StepKind = 'warmup' | 'work' | 'rest' | 'cooldown'

export interface Step {
  kind: StepKind
  label: string
  durationS: number
  from: number // fraction of FTP at the step's start
  to: number // ... and at its end (same as `from` for a steady step)
}

export interface Workout {
  id: string
  name: string
  summary: string
  focus: string[] // what it trains, shown as tags
  improves: string // why you'd ride it
  steps: Step[]
  /** An FTP test: ERG holds every step (no sprint cut-off) and the result is a new FTP. */
  test?: 'ramp'
}

const min = (m: number) => Math.round(m * 60)

const warmup = (minutes = 10): Step => ({ kind: 'warmup', label: 'Warm-up', durationS: min(minutes), from: 0.5, to: 0.75 })
const cooldown = (): Step => ({ kind: 'cooldown', label: 'Cool-down', durationS: min(5), from: 0.6, to: 0.45 })
const rest = (durationS: number, label = 'Recovery', power = 0.5): Step => ({ kind: 'rest', label, durationS, from: power, to: power })
const work = (durationS: number, power: number, label: string): Step => ({ kind: 'work', label, durationS, from: power, to: power })
const rampWork = (durationS: number, from: number, to: number, label: string): Step => ({ kind: 'work', label, durationS, from, to })

/** `count` efforts with a recovery between them (none after the last one). */
function repeats(count: number, effort: (i: number) => Step[], recovery: Step): Step[] {
  const out: Step[] = []
  for (let i = 1; i <= count; i++) {
    out.push(...effort(i))
    if (i < count) out.push(recovery)
  }
  return out
}

const intervals = (count: number, workS: number, power: number, restS: number, restPower = 0.5) =>
  repeats(count, (i) => [work(workS, power, `Interval ${i} of ${count}`)], rest(restS, 'Recovery', restPower))

/** `sets` sets of `reps` on/off efforts, with a longer recovery between sets. */
const microSets = (sets: number, reps: number, onS: number, onPower: number, offS: number, setRestS: number) =>
  repeats(
    sets,
    (s) => repeats(reps, (r) => [work(onS, onPower, `Set ${s} · ${r} of ${reps}`)], rest(offS, 'Float')),
    rest(setRestS, 'Between sets'),
  )

/** Ramp test: 1-minute steps, each 6 % of FTP harder, until the rider can't hold the target. */
export const RAMP_STEP_S = 60
const RAMP_START = 0.6
const RAMP_INCREMENT = 0.06
const RAMP_STEPS = 24 // up to 198 % of FTP: far beyond anyone's current FTP guess

export const WORKOUTS: Workout[] = [
  {
    id: 'ramp-test',
    name: 'Ramp FTP Test',
    summary: 'One-minute steps, each a bit harder, until you can\'t go on',
    focus: ['FTP test'],
    improves:
      'Finds your FTP, so every training\'s targets fit you. After a 5-minute warm-up the target rises by 6 % of your current FTP each minute. Ride until you can\'t hold it, then end the test: your new FTP is 75 % of your best minute.',
    test: 'ramp',
    steps: [
      { kind: 'warmup', label: 'Warm-up', durationS: min(5), from: 0.45, to: 0.55 },
      ...Array.from({ length: RAMP_STEPS }, (_, i) => work(RAMP_STEP_S, RAMP_START + i * RAMP_INCREMENT, `Ramp · step ${i + 1}`)),
      cooldown(),
    ],
  },
  {
    id: 'threshold-2x20',
    name: '2 × 20 min Threshold',
    summary: 'Two long efforts just below FTP',
    focus: ['FTP', 'Fatigue resistance'],
    improves:
      'The classic FTP builder. Twenty steady minutes just under threshold raise the power you can hold for an hour and teach you to stay smooth as fatigue builds.',
    steps: [warmup(), ...intervals(2, min(20), 0.95, min(5), 0.55), cooldown()],
  },
  {
    id: 'threshold-descending',
    name: '2 × 20 min Descending Threshold',
    summary: 'Each block starts just over FTP and steps down every 5 minutes',
    focus: ['FTP', 'Pacing'],
    improves:
      'Threshold work that starts hard (103 % FTP) and eases in 5-minute steps to 91 %, so the block gets easier just as you tire. A change of pace from steady 2 × 20: slightly more work on average (97 %), with the hardest part while you are fresh.',
    steps: [
      warmup(),
      ...repeats(2, (b) => [1.03, 0.99, 0.95, 0.91].map((p, i) => work(min(5), p, `Block ${b} of 2 · step ${i + 1} of 4`)), rest(min(5), 'Recovery', 0.55)),
      cooldown(),
    ],
  },
  {
    id: 'sweetspot-3x15',
    name: '3 × 15 min Sweet Spot',
    summary: 'Hard but sustainable, lots of time near threshold',
    focus: ['FTP', 'Aerobic endurance'],
    improves:
      'Sweet spot (88–93 % FTP) gives a big aerobic stimulus for less fatigue than threshold work, so you can repeat it often. Builds FTP and the ability to ride long at a strong pace.',
    steps: [warmup(), ...intervals(3, min(15), 0.9, min(5), 0.55), cooldown()],
  },
  {
    id: 'sweetspot-bursts',
    name: 'Sweet Spot with Bursts',
    summary: '3 × 12 min at sweet spot with a 20 s surge every 2 minutes',
    focus: ['FTP', 'Race surges'],
    improves:
      'Sweet spot (90 % FTP) broken up by short surges to 120 %, like the accelerations of a group ride. You learn to absorb a surge and settle straight back to a hard pace, and the bursts make long sweet-spot blocks pass faster.',
    steps: [
      warmup(),
      ...repeats(3, (b) => Array.from({ length: 6 }, (_, i) => [
        work(20, 1.2, `Block ${b} of 3 · burst ${i + 1} of 6`),
        work(100, 0.9, `Block ${b} of 3 · sweet spot`),
      ]).flat(), rest(min(5), 'Recovery', 0.55)),
      cooldown(),
    ],
  },
  {
    id: 'sweetspot-express',
    name: '30 min Sweet Spot Express',
    summary: 'Two 9-minute sweet-spot efforts in half an hour',
    focus: ['FTP', 'Short on time'],
    improves:
      'For days with only half an hour: a 5-minute warm-up, then 2 × 9 min at 92 % FTP. Less stimulus than the longer sweet-spot sessions, but far better than skipping the ride, and easy to fit in.',
    steps: [warmup(5), ...intervals(2, min(9), 0.92, min(2), 0.55), cooldown()],
  },
  {
    id: 'threshold-3x8',
    name: '3 × 8 min Above Threshold',
    summary: 'Three efforts slightly over FTP',
    focus: ['FTP', 'VO2max'],
    improves:
      'Riding a little above FTP pushes your threshold up from above and gets you used to the burn of hard climbs and breakaways that last several minutes.',
    steps: [warmup(), ...intervals(3, min(8), 1.05, min(4)), cooldown()],
  },
  {
    id: 'vo2-4x8',
    name: '4 × 8 min Seiler Intervals',
    summary: 'Four 8-minute efforts with only 2 minutes between them',
    focus: ['VO2max', 'FTP'],
    improves:
      'In a study by Stephen Seiler, recreational cyclists who rode 4 × 8 min at the hardest pace they could hold for all four improved more than those riding shorter, harder 4 × 4 min intervals. Thirty-two minutes of hard work, a little less intense than short VO2max intervals. If the last one is out of reach, ease it with −.',
    steps: [warmup(), ...intervals(4, min(8), 1.05, min(2)), cooldown()],
  },
  {
    id: 'vo2-4x5',
    name: '4 × 5 min VO2max',
    summary: 'Hard five-minute efforts with equal recovery',
    focus: ['VO2max', 'Climbing'],
    improves:
      'Five minutes at 110–115 % FTP keeps your heart and lungs near their maximum for minutes at a time. Raises VO2max, the ceiling that limits how high your FTP can go.',
    steps: [warmup(), ...intervals(4, min(5), 1.12, min(5)), cooldown()],
  },
  {
    id: 'vo2-hard-starts',
    name: '4 × 5 min Hard Starts',
    summary: 'Each effort opens with 30 s hard, then eases down',
    focus: ['VO2max', 'Race surges'],
    improves:
      'A fast start drives your breathing and heart rate up within seconds, so more of each effort is spent near your maximum. After 30 s at 135 % FTP the target eases from 108 % to 98 %. Feels like going clear in an attack and then holding the gap.',
    steps: [
      warmup(),
      ...repeats(4, (i) => [
        work(30, 1.35, `Effort ${i} of 4 · hard start`),
        rampWork(min(4.5), 1.08, 0.98, `Effort ${i} of 4 · hold`),
      ], rest(min(4))),
      cooldown(),
    ],
  },
  {
    id: 'vo2-pyramid',
    name: 'VO2max Pyramid',
    summary: '1-2-3-4-3-2-1 min, shorter efforts harder',
    focus: ['VO2max', 'Anaerobic capacity'],
    improves:
      'Efforts from 1 to 4 minutes and back down, from 120 % FTP for the short ones to 105 % for the longest, with 2 easy minutes between them. Sixteen minutes of hard work with a target that keeps changing: good for variety more than for any extra gain over steady VO2max intervals.',
    steps: [
      warmup(),
      ...repeats(7, (i) => {
        const m = [1, 2, 3, 4, 3, 2, 1][i - 1]
        return [work(min(m), [1.2, 1.15, 1.1, 1.05][m - 1], `Effort ${i} of 7 · ${m} min`)]
      }, rest(min(2))),
      cooldown(),
    ],
  },
  {
    id: 'vo2-express',
    name: '30 min VO2max Express',
    summary: '5 × 2 min hard in under half an hour',
    focus: ['VO2max', 'Short on time'],
    improves:
      'Five 2-minute efforts at 115 % FTP with 2 minutes easy between them, after a short 5-minute warm-up. A quick top-end session for busy days; keep the first effort controlled since you start less warmed up.',
    steps: [warmup(5), ...intervals(5, min(2), 1.15, min(2)), cooldown()],
  },
  {
    id: 'vo2-30-30',
    name: '30/30s VO2max',
    summary: '2 sets of 10 × 30 s hard / 30 s easy',
    focus: ['VO2max', 'Repeatability'],
    improves:
      'Short on/off efforts keep oxygen uptake high for longer than steady intervals at the same effort. Great for VO2max and for recovering quickly between repeated surges.',
    steps: [warmup(), ...microSets(2, 10, 30, 1.2, 30, min(5)), cooldown()],
  },
  {
    id: 'vo2-30-15',
    name: '30/15s VO2max',
    summary: '3 sets of 13 × 30 s hard / 15 s easy',
    focus: ['VO2max', 'Repeatability'],
    improves:
      'The Rønnestad session: short recoveries keep oxygen uptake near its maximum for most of each set, so you pile up more time at VO2max than with longer intervals. One of the best-researched ways to raise VO2max.',
    steps: [warmup(), ...microSets(3, 13, 30, 1.2, 15, min(3)), cooldown()],
  },
  {
    id: 'vo2-40-20',
    name: '40/20s VO2max',
    summary: '3 sets of 10 × 40 s hard / 20 s easy',
    focus: ['VO2max', 'Race surges'],
    improves:
      'Longer surges with short breathers: harder to recover between than 30/30s, closer to the repeated attacks of a race. Builds VO2max and the ability to keep responding when the pace never settles.',
    steps: [warmup(), ...microSets(3, 10, 40, 1.2, 20, min(5)), cooldown()],
  },
  {
    id: 'micro-20x15',
    name: '20 × 15 s Micro-bursts',
    summary: '2 sets of 10 × 15 s on / 15 s off',
    focus: ['Anaerobic capacity', 'Repeatability'],
    improves:
      'Very short, very hard bursts with short floats between them. Trains your ability to respond to attacks over and over and to clear lactate while still riding.',
    steps: [warmup(), ...microSets(2, 10, 15, 1.5, 15, min(5)), cooldown()],
  },
  {
    id: 'tabata',
    name: 'Tabata',
    summary: '2 sets of 8 × 20 s hard / 10 s easy',
    focus: ['Anaerobic capacity', 'VO2max'],
    improves:
      'Built on Izumi Tabata\'s protocol: 20-second efforts with only 10 seconds between them, so you never quite recover. His study (one all-out set) found gains in both VO2max and anaerobic capacity; here two sets at 150 % FTP, which ERG can hold. Brutal and short.',
    steps: [warmup(), ...microSets(2, 8, 20, 1.5, 10, min(5)), cooldown()],
  },
  {
    id: 'over-under-3x9',
    name: '3 × 9 min Over-Unders',
    summary: 'Alternate 2 min just under and 1 min just over FTP',
    focus: ['Lactate clearance', 'Race surges', 'FTP'],
    improves:
      'Surging over threshold and settling just under it teaches your body to clear lactate while still riding hard: what you need when the pace keeps changing in a race or group ride.',
    steps: [
      warmup(),
      ...repeats(3, (b) => [
        work(min(2), 0.95, `Block ${b} of 3 · under`), work(min(1), 1.08, `Block ${b} of 3 · over`),
        work(min(2), 0.95, `Block ${b} of 3 · under`), work(min(1), 1.08, `Block ${b} of 3 · over`),
        work(min(2), 0.95, `Block ${b} of 3 · under`), work(min(1), 1.08, `Block ${b} of 3 · over`),
      ], rest(min(5), 'Recovery', 0.55)),
      cooldown(),
    ],
  },
  {
    id: 'tempo-2x30',
    name: '2 × 30 min Tempo',
    summary: 'Two long blocks at a solid, steady pace',
    focus: ['Muscular endurance', 'Fatigue resistance'],
    improves:
      'Long blocks at 80–85 % FTP build muscular endurance and fatigue resistance: holding good power late in a long ride, not just when you are fresh.',
    steps: [warmup(), ...intervals(2, min(30), 0.82, min(5), 0.55), cooldown()],
  },
  {
    id: 'anaerobic-6x1',
    name: '6 × 1 min Anaerobic',
    summary: 'One-minute efforts far above FTP',
    focus: ['Anaerobic capacity', 'Attacks'],
    improves:
      'One minute at ~140 % FTP taxes your anaerobic system. Improves the power for short climbs, bridging gaps and attacks that last up to a couple of minutes.',
    steps: [warmup(), ...intervals(6, min(1), 1.4, min(3)), cooldown()],
  },
  {
    id: 'sprints-6x15',
    name: '6 × 15 s Sprints',
    summary: 'All-out sprints with full recovery',
    focus: ['Sprint', 'Neuromuscular power'],
    improves:
      'Maximal 15-second sprints with long recoveries, so every one is at full power. Builds peak power, sprint speed and the snap to jump out of the saddle.',
    steps: [
      warmup(),
      ...repeats(6, (i) => [work(15, 2.0, `Sprint ${i} of 6 · all out`)], rest(min(4.75), 'Recovery', 0.45)),
      cooldown(),
    ],
  },
  {
    id: 'openers',
    name: 'Race Openers',
    summary: 'A short, sharp ride for the day before a race',
    focus: ['Race prep'],
    improves:
      'Three 1-minute efforts at 110 % FTP and two short sprints, with plenty of easy riding around them. A common habit among racers the day before an event: it wakes the legs up without tiring them. Don\'t add more.',
    steps: [
      warmup(),
      ...intervals(3, min(1), 1.1, min(2)),
      rest(min(3)),
      ...repeats(2, (i) => [work(10, 2.0, `Sprint ${i} of 2 · all out`)], rest(min(2), 'Recovery', 0.45)),
      cooldown(),
    ],
  },
  {
    id: 'endurance-65',
    name: 'Endurance Ride',
    summary: 'A long, steady ride in zone 2',
    focus: ['Aerobic endurance', 'Base'],
    improves:
      'An hour at 65–70 % FTP, easy enough to chat. The backbone of every training plan: builds the aerobic engine, burns more fat for fuel and adds volume without the fatigue of hard sessions.',
    steps: [warmup(), work(min(65), 0.68, 'Endurance'), cooldown()],
  },
  {
    id: 'endurance-blocks-2h',
    name: '2 h Zone 2 Blocks',
    summary: '9 × 10 min at the top of zone 2, easy minutes between',
    focus: ['Aerobic endurance', 'Base'],
    improves:
      'Two hours of aerobic work for the days you have the time, in 10-minute blocks at 75 % FTP with 2 easy minutes between them. Long zone 2 is what builds the aerobic engine. The breaks don\'t add to that, but they make two hours indoors much easier to sit through.',
    steps: [warmup(), ...intervals(9, min(10), 0.75, min(2), 0.55), cooldown()],
  },
  {
    id: 'recovery-30',
    name: 'Recovery Spin',
    summary: 'Half an hour of very easy pedalling',
    focus: ['Recovery'],
    improves:
      'Keeps the legs moving at about 50 % FTP the day after a hard session. Gets blood flowing and helps you recover without adding training stress. Keep it easy even if you feel good.',
    steps: [
      { kind: 'warmup', label: 'Warm-up', durationS: min(5), from: 0.4, to: 0.5 },
      work(min(30), 0.5, 'Easy spin'),
      { kind: 'cooldown', label: 'Cool-down', durationS: min(5), from: 0.5, to: 0.4 },
    ],
  },
]

export const totalDurationS = (w: Workout) => w.steps.reduce((t, s) => t + s.durationS, 0)

/** Time-weighted average target, as a fraction of FTP (ramps count at their midpoint). */
export function averageFraction(w: Workout): number {
  return w.steps.reduce((a, s) => a + s.durationS * (s.from + s.to) / 2, 0) / totalDurationS(w)
}

export interface WorkoutPosition {
  index: number
  step: Step
  next: Step | null
  remainingS: number // in this step
  target: number // fraction of FTP right now
}

/** Where `elapsedS` falls in the workout, or null once it's over. */
export function positionAt(w: Workout, elapsedS: number): WorkoutPosition | null {
  let start = 0
  for (let i = 0; i < w.steps.length; i++) {
    const step = w.steps[i]
    if (elapsedS < start + step.durationS) {
      const into = Math.max(0, elapsedS - start)
      return {
        index: i,
        step,
        next: w.steps[i + 1] ?? null,
        remainingS: step.durationS - into,
        target: step.from + (step.to - step.from) * (into / step.durationS),
      }
    }
    start += step.durationS
  }
  return null
}

export const POWER_ZONE_NAMES = ['Recovery', 'Endurance', 'Tempo', 'Threshold', 'VO2max', 'Anaerobic', 'Neuromuscular']

/** Coggan power zone (1–7) for a fraction of FTP; used for colours. */
export function powerZone(fraction: number): number {
  const limits = [0.55, 0.76, 0.91, 1.06, 1.21, 1.51]
  const i = limits.findIndex((l) => fraction < l)
  return i === -1 ? 7 : i + 1
}

export const watts = (fraction: number, ftpW: number) => Math.round(fraction * ftpW)

/** Start of the step at `index`, in workout time. */
export const stepStartS = (w: Workout, index: number) => w.steps.slice(0, index).reduce((t, s) => t + s.durationS, 0)

/** FTP from a ramp test: 75 % of the best 1-minute power. Null if less than a minute was ridden. */
export function rampTestFtp(power: number[]): { bestMinuteW: number; ftpW: number } | null {
  if (power.length < RAMP_STEP_S) return null
  let sum = 0
  let best = 0
  for (let i = 0; i < power.length; i++) {
    sum += power[i]
    if (i >= RAMP_STEP_S) sum -= power[i - RAMP_STEP_S]
    if (i >= RAMP_STEP_S - 1) best = Math.max(best, sum)
  }
  const bestMinuteW = Math.round(best / RAMP_STEP_S)
  return { bestMinuteW, ftpW: Math.round(bestMinuteW * 0.75) }
}
