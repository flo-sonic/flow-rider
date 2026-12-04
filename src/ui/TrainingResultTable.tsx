import { fmtDuration } from '../settings/SettingsStore'
import { effortCount, effortFit, type TrainingResult } from '../workout/result'
import { WORKOUTS } from '../workout/workouts'

/** Each effort of a training: target vs. what was ridden. Used by the summary and the history. */
export default function TrainingResultTable({ result }: { result: TrainingResult }) {
  if (!result.efforts.length) return <p className="muted">The ride ended before the first effort.</p>
  return (
    <table className="training-table">
      <thead>
        <tr><th>Effort</th><th>Time</th><th>Target</th><th>Avg power</th><th>Heart rate</th></tr>
      </thead>
      <tbody>
        {result.efforts.map((e) => {
          const fit = effortFit(e)
          return (
            <tr key={e.label}>
              <td>{e.label}</td>
              <td>{fmtDuration(e.durationS)}</td>
              <td>{e.targetW} W</td>
              <td className={`fit-${fit}`}>
                {e.avgPower} W <small>{e.targetW ? `${Math.round((e.avgPower / e.targetW) * 100)} %` : ''}</small>
              </td>
              <td>{e.avgHeartRate ? `${e.avgHeartRate} bpm` : '--'}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

/** "Completed · FTP 250 W" or "Ended early · 2 of 4 efforts". */
export function trainingStatus(result: TrainingResult): string {
  const workout = WORKOUTS.find((w) => w.id === result.id)
  const of = workout ? ` · ${result.efforts.length} of ${effortCount(workout)} efforts` : ''
  const done = result.completed ? 'Completed' : `Ended early${of}`
  return `${done} · targets at FTP ${result.ftpW} W`
}
