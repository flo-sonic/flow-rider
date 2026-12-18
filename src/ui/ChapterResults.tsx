import { useMemo, useState } from 'react'
import { ChapterStore } from '../ride/ChapterStore'
import { chapterComparisons, comparableChapters, type ChapterAttempt } from '../ride/chapterTiming'
import { HistoryStore } from '../ride/HistoryStore'
import { routeCheckpoints } from '../route/chapters'
import type { RoutePoint } from '../route/RouteBuilder'
import { SettingsStore, fmtDuration, fmtDistance, distanceUnit } from '../settings/SettingsStore'

function gap(seconds: number): string {
  const rounded = Math.round(Math.abs(seconds))
  return rounded === 0 ? 'Even' : `${fmtDuration(rounded)} ${seconds > 0 ? 'slower' : 'faster'}`
}

export function ChapterPreview({ points, id, hairpins, calm, onCalm }: {
  points: RoutePoint[]; id: string; hairpins?: number; calm: boolean; onCalm: (calm: boolean) => void
}) {
  const checkpoints = useMemo(() => routeCheckpoints(points, id, hairpins), [points, id, hairpins])
  const units = SettingsStore((s) => s.units)
  if (!checkpoints.length) return null
  return (
    <details className="route-chapters">
      <summary>Climb chapters</summary>
      <label className="erg-toggle">
        <input type="checkbox" checked={calm} onChange={(e) => onCalm(e.target.checked)} />
        Use calm wind for checkpoint comparisons
      </label>
      <ol>{checkpoints.map(({ label, distanceM }) => (
        <li key={distanceM}>{label} <small>{fmtDistance(distanceM, units).toFixed(2)} {distanceUnit(units)}</small></li>
      ))}</ol>
    </details>
  )
}

export function ChapterCue() {
  const checkpoints = ChapterStore((s) => s.checkpoints)
  const attempt = ChapterStore((s) => s.attempt)
  const rides = HistoryStore((s) => s.rides)
  const count = attempt?.splits.length ?? 0
  const next = checkpoints[count + 1]
  if (!next) return null
  const reference = attempt && rides.find((ride) => ride.chapters && comparableChapters(attempt, ride.chapters))?.chapters
  const last = attempt && chapterComparisons(attempt, reference || undefined).at(-1)
  return (
    <div className="ride-banner">
      <strong>Next checkpoint · {next.label}</strong>
      {last && <span>{last.label} · {fmtDuration(last.elapsedS)}{last.gapS !== null && ` · ${last.gapS === 0 ? 'Level with last time' : gap(last.gapS)}`}</span>}
    </div>
  )
}

export function ChapterResults({ attempt, rideId }: { attempt: ChapterAttempt; rideId: string | null }) {
  const rides = HistoryStore((s) => s.rides)
  const earlier = rides.filter((ride) => (!rideId || ride.startedAt < Number(rideId)) &&
    ride.chapters && comparableChapters(attempt, ride.chapters))
  const [referenceId, setReferenceId] = useState('')
  const reference = earlier.find((ride) => ride.id === referenceId) ?? earlier[0]
  const rows = chapterComparisons(attempt, reference?.chapters)
  const largestLoss = rows.reduce<(typeof rows)[number] | undefined>((worst, row) =>
    (row.changeS ?? 0) > Math.max(0.5, worst?.changeS ?? 0) ? row : worst, undefined)

  return (
    <section className="chapter-results">
      <h2>Climb chapters</h2>
      <p className="muted">{attempt.conditions}</p>
      {reference ? (
        <label>Compare with <select value={reference.id} onChange={(e) => setReferenceId(e.target.value)}>
          {earlier.map((ride) => <option key={ride.id} value={ride.id}>{new Date(ride.startedAt * 1000).toLocaleString()}</option>)}
        </select></label>
      ) : <p className="muted">No earlier effort with the same course and conditions.</p>}
      {largestLoss && <p>Most time lost in the section ending at {largestLoss.label} · {fmtDuration(Math.round(largestLoss.changeS!))}</p>}
      <div className="chapter-table">
        <table>
          <thead><tr><th scope="col">Checkpoint</th><th scope="col">Split</th><th scope="col">Elapsed</th>
            <th scope="col">Avg power</th>{reference && <><th scope="col">Section change</th><th scope="col">Overall gap</th></>}
          </tr></thead>
          <tbody>{rows.map((row) => (
            <tr key={row.distanceM}>
              <th scope="row">{row.label}</th><td>{fmtDuration(row.splitS)}</td><td>{fmtDuration(row.elapsedS)}</td>
              <td>{row.avgPowerW === null ? '—' : `${row.avgPowerW} W`}
                {row.powerCoverage < 0.995 && <small> · {Math.round(row.powerCoverage * 100)}% recorded</small>}
              </td>
              {reference && <><td>{row.changeS === null ? '—' : gap(row.changeS)}</td><td>{row.gapS === null ? '—' : gap(row.gapS)}</td></>}
            </tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  )
}
