import { powerZone, totalDurationS, type Workout } from '../workout/workouts'

/**
 * A training as blocks: width = time, height = % FTP, colour = power zone. `atS` draws a
 * progress marker and dims what has been ridden.
 */
export default function WorkoutChart({ workout, width, height, atS, className = '' }: {
  workout: Workout
  width: number
  height: number
  atS?: number
  className?: string
}) {
  const total = totalDurationS(workout)
  const top = Math.max(1.3, ...workout.steps.map((s) => Math.max(s.from, s.to))) * 1.05
  const x = (t: number) => (t / total) * width
  const y = (f: number) => height - (f / top) * height
  let t = 0
  return (
    <svg className={`workout-chart ${className}`} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img"
      aria-label={`${workout.name}, ${Math.round(total / 60)} minutes`}>
      <line className="ftp-line" x1={0} x2={width} y1={y(1)} y2={y(1)} />
      {workout.steps.map((s, i) => {
        const x0 = x(t)
        t += s.durationS
        const x1 = x(t)
        const done = atS !== undefined && t <= atS
        return (
          <polygon
            key={i}
            className={`z${powerZone(Math.max(s.from, s.to))} ${done ? 'done' : ''}`}
            points={`${x0},${height} ${x0},${y(s.from)} ${x1},${y(s.to)} ${x1},${height}`}
          />
        )
      })}
      {atS !== undefined && <line className="chart-marker" x1={x(Math.min(atS, total))} x2={x(Math.min(atS, total))} y1={0} y2={height} />}
    </svg>
  )
}
