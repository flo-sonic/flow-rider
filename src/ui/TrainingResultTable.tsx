import { fmtDuration } from '../settings/format'
import { effortCount, effortFit, type EffortResult, type TrainingResult } from '../workout/result'
import { WORKOUTS } from '../workout/workouts'

/**
 * Each effort of a training: target vs. what was ridden, with a power bar per row (one scale for
 * all rows: the strongest effort or target) and the target as a tick. Used by the summary and the history.
 */
export default function TrainingResultTable({ result, showHeartRate = true }: {
  result: Pick<TrainingResult, 'efforts'>; showHeartRate?: boolean
}) {
  if (!result.efforts.length) return <p className="muted">The ride ended before the first effort.</p>
  const top = Math.max(1, ...result.efforts.flatMap((e) => [e.avgPower, e.targetW]))
  return (
    <table className="training-table effort-table">
      <thead>
        <tr><th>Effort</th><th>Time</th><th>Target</th><th className="effort-power">Avg power</th>{showHeartRate && <th>Heart rate</th>}</tr>
      </thead>
      <tbody>
        {result.efforts.map((e) => {
          const fit = effortFit(e)
          return (
            <tr key={e.label}>
              <td>{e.label}</td>
              <td>{fmtDuration(e.durationS)}</td>
              <td>{e.targetW} W</td>
              <td className="effort-power">
                <div className="effort-power-cell">
                  <span className="effort-row-track" aria-hidden>
                    <span className={`effort-row-fill fit-${fit}`} style={{ width: `${(e.avgPower / top) * 100}%` }} />
                    {e.targetW > 0 && <span className="effort-row-target" style={{ left: `${(e.targetW / top) * 100}%` }} />}
                  </span>
                  <span className={`effort-power-value fit-${fit}`}>
                    {e.avgPower} W <small>{e.targetW ? `${Math.round((e.avgPower / e.targetW) * 100)} %` : ''}</small>
                  </span>
                </div>
              </td>
              {showHeartRate && <td>{e.avgHeartRate ? `${e.avgHeartRate} bpm` : '--'}</td>}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

/** Average power of each effort as a bar (coloured by how close to target), with the target as a tick. */
export function EffortBars({ efforts, compact = false }: { efforts: EffortResult[]; compact?: boolean }) {
  const top = Math.max(1, ...efforts.flatMap((e) => [e.avgPower, e.targetW]))
  return (
    <div className={`effort-bars ${compact ? 'compact' : ''}`} role="img" aria-label="Average power per effort against its target">
      {efforts.map((e, i) => {
        const fit = effortFit(e)
        return (
          <div key={e.label} className="effort-bar" title={`${e.label}: ${e.avgPower} W avg · target ${e.targetW} W`}>
            <span className={`effort-value fit-${fit}`}>{e.avgPower}</span>
            <span className="effort-track">
              <span className={`effort-fill fit-${fit}`} style={{ height: `${(e.avgPower / top) * 100}%` }} />
              {e.targetW > 0 && <span className="effort-target" style={{ bottom: `${(e.targetW / top) * 100}%` }} />}
            </span>
            <span className="effort-label">{i + 1}</span>
          </div>
        )
      })}
    </div>
  )
}

/** "Completed · FTP 250 W" or "Ended early · 2 of 4 efforts". */
export function trainingStatus(result: TrainingResult): string {
  const workout = WORKOUTS.find((w) => w.id === result.id)
  const of = workout ? ` · ${result.efforts.length} of ${effortCount(workout)} efforts` : ''
  const done = result.completed ? 'Completed' : `Ended early${of}`
  return `${done} · targets at FTP ${result.ftpW} W`
}
