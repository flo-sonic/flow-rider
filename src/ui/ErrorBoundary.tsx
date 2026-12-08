import { Component, type ErrorInfo, type ReactNode } from 'react'
import { logEvent } from '../support/diagnostics'
import { saveRideSnapshot } from '../ride/recovery'

interface Props {
  /** Shown instead of the children once they have thrown. */
  fallback: ReactNode
  children: ReactNode
}

/**
 * Catches a render error below it, logs it for the diagnostics report and saves the ride in
 * progress straight away (Home offers to recover it), instead of leaving a blank window.
 */
export default class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    logEvent(`render error: ${error.name}: ${error.message}${info.componentStack?.split('\n')[1] ?? ''}`)
    console.error(error)
    void saveRideSnapshot()
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

/** The whole-app fallback: start again from Home, where an unfinished ride can be recovered. */
export function AppCrashed() {
  const restart = () => {
    location.hash = '#/'
    location.reload()
  }
  return (
    <div className="overlay-center">
      <div className="overlay-card">
        <h2>Something went wrong</h2>
        <p>Switchback hit an error it couldn't recover from. If you were riding, the ride so far is saved and Home offers to recover it.</p>
        <div className="modal-actions">
          <button className="primary-button" onClick={restart}>Back to Home</button>
        </div>
      </div>
    </div>
  )
}
