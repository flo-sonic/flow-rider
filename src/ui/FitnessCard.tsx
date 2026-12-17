// Fitness, fatigue and form from each ride's training stress, over the last 12 weeks.
import type { RideRecord } from '../ride/history'
import { formState, loadSeries, type FormState } from '../ride/load'
import { SettingsStore } from '../settings/SettingsStore'

const DAYS = 84
const W = 1000
const TOP = 12
const BASE = 150
const LABEL_EVERY = 21 // days between date labels

const FORM_TEXT: Record<FormState, string> = {
  fresh: 'Fresh: rested, a good day for a hard session or a test',
  balanced: 'Balanced: training and recovery in step',
  building: 'Building: tired from recent training, which is how fitness grows',
  overreaching: 'Overreaching: a lot of load lately, take a few easy days',
}

export default function FitnessCard({ rides, nowMs }: { rides: RideRecord[]; nowMs: number }) {
  const ftpW = SettingsStore((s) => s.ftpW)
  const days = loadSeries(rides, ftpW, nowMs, DAYS)
  const today = days[days.length - 1]
  if (!days.some((d) => d.tss > 0 || d.fitness >= 1)) return null // no rides with power yet

  const top = Math.max(1, ...days.map((d) => Math.max(d.tss, d.fitness, d.fatigue)))
  const x = (i: number) => (i + 0.5) * (W / DAYS)
  const y = (v: number) => BASE - (v / top) * (BASE - TOP)
  const line = (key: 'fitness' | 'fatigue') => days.map((d, i) => `${x(i).toFixed(1)},${y(d[key]).toFixed(1)}`).join(' ')
  const date = (s: number) => new Date(s * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
  const form = Math.round(today.form)

  return (
    <section className="progress-card fitness-card" aria-labelledby="fitness-title">
      <div className="progress-head">
        <h2 id="fitness-title">Fitness and form</h2>
      </div>
      <div className="fitness-stats">
        <div className="fitness-stat fitness"><span>Fitness</span><b>{Math.round(today.fitness)}</b></div>
        <div className="fitness-stat fatigue"><span>Fatigue</span><b>{Math.round(today.fatigue)}</b></div>
        <div className="fitness-stat"><span>Form</span><b>{form > 0 ? `+${form}` : form}</b></div>
        <p className="fitness-verdict">{FORM_TEXT[formState(today.form)]}</p>
      </div>
      <svg className="progress-chart fitness-chart" viewBox={`0 0 ${W} 180`} role="img" aria-label="Fitness, fatigue and daily training stress, last 12 weeks">
        <line className="axis" x1={0} x2={W} y1={BASE} y2={BASE} />
        {days.map((d, i) => d.tss > 0 && (
          <rect key={d.startS} className="tss-bar" x={x(i) - 3} y={y(d.tss)} width={6} height={BASE - y(d.tss)} rx={1}>
            <title>{`${date(d.startS)}: ${Math.round(d.tss)} TSS`}</title>
          </rect>
        ))}
        <polyline className="load-line fatigue" points={line('fatigue')} />
        <polyline className="load-line fitness" points={line('fitness')} />
        {days.map((d, i) => (DAYS - 1 - i) % LABEL_EVERY === 0 && (
          <text key={d.startS} className="bar-label" x={x(i)} y={172} textAnchor={i === DAYS - 1 ? 'end' : 'middle'}>
            {i === DAYS - 1 ? 'Today' : date(d.startS)}
          </text>
        ))}
      </svg>
      <p className="progress-caption">
        <span>Bars: each day's training stress (TSS, 100 = an hour at FTP)</span>
        <span>Fitness (line): your load over about six weeks</span>
        <span>Fatigue (dashed): over the last week</span>
        <span>Form: fitness minus fatigue</span>
        <span>From your rides in Switchback only</span>
      </p>
    </section>
  )
}
