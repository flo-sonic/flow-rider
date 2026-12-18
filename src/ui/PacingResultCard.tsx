import type { PacingResult } from '../ride/pacingResult'
import { fmtDuration } from '../settings/SettingsStore'

export default function PacingResultCard({ result }: { result: PacingResult }) {
  const delta = result.actualS === undefined ? null : Math.round(result.actualS - result.expectedS)
  return (
    <section className="summary-card">
      <div>
        <h3>Pacing plan · first lap</h3>
        <p>Estimated {fmtDuration(result.expectedS)} at {result.averageW} W average · {result.capW} W cap
          {result.targetS !== undefined && ` · Requested ${fmtDuration(result.targetS)}`}</p>
        <p className="muted">
          {result.wind ? `Start-area wind ${result.wind.windSpeedMs.toFixed(1)} m/s from ${result.wind.windFromDeg}°`
            : result.conditions === 'unavailable' ? 'Calm · wind unavailable' : 'Calm'}
          {result.actualS !== undefined && ` · Ridden in ${fmtDuration(result.actualS)}`}
          {delta !== null && (delta === 0 ? ' · On estimate' : ` · ${fmtDuration(Math.abs(delta))} ${delta < 0 ? 'faster' : 'slower'} than estimated`)}
        </p>
      </div>
    </section>
  )
}
