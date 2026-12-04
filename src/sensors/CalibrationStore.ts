import { create } from 'zustand'

/**
 * Spin-down calibration of the trainer (FTMS). The rider speeds up into the target range,
 * then stops pedalling and lets the flywheel coast; the trainer measures its own friction.
 */
export type SpinDownPhase = 'idle' | 'starting' | 'speedup' | 'coast' | 'success' | 'error'

interface CalibrationState {
  phase: SpinDownPhase
  targetLowKmh: number
  targetHighKmh: number
  speedKmh: number // trainer-reported wheel speed while calibrating
  message: string
  /** The trainer says it supports spin-down (FTMS feature bit); null = unknown. */
  supported: boolean | null
}

export const CalibrationStore = create<CalibrationState>(() => ({
  phase: 'idle', targetLowKmh: 0, targetHighKmh: 0, speedKmh: 0, message: '', supported: null,
}))

export const calibrating = () => {
  const p = CalibrationStore.getState().phase
  return p === 'starting' || p === 'speedup' || p === 'coast'
}
