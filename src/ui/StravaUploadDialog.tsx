import { useEffect, useState } from 'react'
import { bridge, bridgeError } from '../bridge'
import { encodeRide, saveFitFile } from '../ride/export'
import { metricsBuffer } from '../ride/MetricsBuffer'
import { ScreenshotStore } from '../ride/screenshots'
import { SettingsStore } from '../settings/SettingsStore'
import { StravaStore } from '../strava/StravaStore'
import StravaConnect from './StravaConnect'

type Step =
  | { kind: 'confirm' }
  | { kind: 'uploading' }
  | { kind: 'done'; activityId: string; duplicate: boolean }
  | { kind: 'error'; message: string }

/**
 * End-of-ride prompt: upload the ride to Strava? Like Zwift, the upload is the full FIT
 * activity (virtual ride, GPS track, power / HR / cadence / speed / elevation, laps) marked
 * as a trainer ride, titled "<app> - <route>". Title and description can be edited first.
 */
export default function StravaUploadDialog({ routeName, onClose, onUploaded }: {
  routeName: string
  onClose: () => void
  onUploaded: (activityId: string) => void
}) {
  const status = StravaStore((s) => s.status)
  const weightKg = SettingsStore((s) => s.riderMassKg)
  const [name, setName] = useState(`Switchback - ${routeName}`)
  const [description, setDescription] = useState('')
  const [step, setStep] = useState<Step>({ kind: 'confirm' })
  const shots = ScreenshotStore((s) => s.shots.length)

  useEffect(() => {
    void StravaStore.getState().load()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && step.kind !== 'uploading') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [step.kind, onClose])

  const upload = async () => {
    if (!bridge || !metricsBuffer.length || metricsBuffer.samples.some((sample) => sample.simulated)) return
    setStep({ kind: 'uploading' })
    try {
      const res = await bridge.stravaUpload(encodeRide(weightKg), {
        name: name.trim() || `Switchback - ${routeName}`,
        description: description.trim(),
        externalId: `spinroad-${metricsBuffer.samples[0].timestampS}`,
      })
      setStep({ kind: 'done', ...res })
      onUploaded(res.activityId)
    } catch (e) {
      setStep({ kind: 'error', message: bridgeError(e) })
    }
  }

  const saveInstead = () => void saveFitFile(routeName, weightKg)

  return (
    <div className="modal-backdrop">
      <div className="modal strava-dialog" role="dialog" aria-labelledby="strava-title">
        {step.kind === 'done' ? (
          <>
            <h2 id="strava-title">{step.duplicate ? 'Already on Strava' : 'Uploaded to Strava'}</h2>
            <p>{step.duplicate ? 'This ride was uploaded before.' : `"${name}" is on your Strava feed.`}</p>
            {shots > 0 && <p className="muted">To add your {shots === 1 ? 'screenshot' : `${shots} screenshots`}, save {shots === 1 ? 'it' : 'them'} from the summary, then edit the activity on Strava.</p>}
            <div className="modal-actions">
              <button className="ghost-button" onClick={onClose}>Done</button>
              <button className="primary-button" onClick={() => void bridge?.openStravaActivity(step.activityId)}>View on Strava ↗</button>
            </div>
          </>
        ) : step.kind === 'uploading' ? (
          <>
            <h2 id="strava-title">Uploading to Strava…</h2>
            <p>Sending the ride and waiting for Strava to process it. This takes a few seconds.</p>
            <div className="progress"><span /></div>
          </>
        ) : step.kind === 'error' ? (
          <>
            <h2 id="strava-title">Upload failed</h2>
            <p className="error-text">{step.message}</p>
            <div className="modal-actions">
              <button className="ghost-button" onClick={onClose}>Close</button>
              <button className="secondary-button" onClick={saveInstead}>Save FIT file instead</button>
              <button className="primary-button" onClick={() => void upload()}>Retry</button>
            </div>
          </>
        ) : (
          <>
            <h2 id="strava-title">Upload this ride to Strava?</h2>
            {!bridge ? (
              <>
                <p>Strava upload needs the desktop app.</p>
                <div className="modal-actions">
                  <button className="ghost-button" onClick={onClose}>Not now</button>
                  <button className="secondary-button" onClick={saveInstead}>Save FIT file</button>
                </div>
              </>
            ) : !status?.connected ? (
              <>
                <StravaConnect />
                <div className="modal-actions">
                  <button className="ghost-button" onClick={onClose}>Not now</button>
                </div>
              </>
            ) : (
              <form
                className="strava-form"
                onSubmit={(e) => {
                  e.preventDefault()
                  void upload()
                }}
              >
                <p>Uploads as a virtual ride to {status.athlete ?? 'your account'}: GPS track, power, heart rate, cadence, speed and elevation.</p>
                <label className="field">
                  <span>Title</span>
                  <input value={name} maxLength={255} onChange={(e) => setName(e.target.value)} autoFocus />
                </label>
                <label className="field">
                  <span>Description <em>optional</em></span>
                  <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
                </label>
                <div className="modal-actions">
                  <button type="button" className="ghost-button" onClick={onClose}>Not now</button>
                  <button type="submit" className="primary-button">Upload to Strava</button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  )
}
