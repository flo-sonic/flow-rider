import { useState } from 'react'
import { MIN_SECTION_M, practiceEntryM, validSection, type PracticeSection } from '../ride/sectionPractice'
import { SettingsStore, distanceUnit, fmtDistance } from '../settings/SettingsStore'

export default function PracticePicker({ lengthM, initial, disabled, asDemo, onStart }: {
  lengthM: number
  initial?: PracticeSection
  disabled: boolean
  asDemo: boolean
  onStart: (section: PracticeSection) => void
}) {
  const units = SettingsStore((s) => s.units)
  const position = (m: number) => fmtDistance(m, units).toFixed(3)
  const exact = initial ?? { startM: Math.max(0, lengthM - 4000), endM: lengthM }
  const [startText, setStart] = useState(() => position(exact.startM))
  const [endText, setEnd] = useState(() => position(exact.endM))
  const metres = (value: string, originalM: number) => {
    if (value === position(originalM)) return originalM
    return value.trim() ? Math.min(lengthM, Number(value) / fmtDistance(1, units)) : NaN
  }
  const section = { startM: metres(startText, exact.startM), endM: metres(endText, exact.endM) }
  const valid = validSection(section, lengthM)
  const unit = distanceUnit(units)
  return (
    <details className="practice-picker" open={initial ? true : undefined}>
      <summary>Practice a section</summary>
      <div className="practice-bounds">
        <label className="field"><span>Start ({unit})</span>
          <input type="number" min={0} max={position(lengthM)} step="any" value={startText}
            onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="field"><span>Finish ({unit})</span>
          <input type="number" min={0} max={position(lengthM)} step="any" value={endText}
            onChange={(e) => setEnd(e.target.value)} />
        </label>
      </div>
      <button className="link-button" onClick={() => {
        setStart(position(Math.max(0, lengthM - 4000)))
        setEnd(position(lengthM))
      }}>
        {lengthM >= 4000 ? 'Select final 4 km' : 'Select full route'}
      </button>
      {valid ? <p className="muted">{fmtDistance(section.endM - section.startM, units).toFixed(2)} {unit} timed
        {' · '}{Math.round(section.startM - practiceEntryM(section))} m run-in · Calm conditions</p>
        : <p className="error-text">Choose at least {MIN_SECTION_M} m between start and finish.</p>}
      <button className="secondary-button" disabled={disabled || !valid} onClick={() => onStart(section)}>
        {asDemo ? 'Start demo section' : 'Start section'}
      </button>
    </details>
  )
}
