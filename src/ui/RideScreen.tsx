import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { metricsBuffer } from '../ride/MetricsBuffer'
import { RideEngine } from '../ride/RideEngine'
import { RideStore } from '../ride/RideStore'
import { RouteStore } from '../route/RouteStore'
import { DeviceStore } from '../sensors/DeviceStore'
import { MockSensorSource } from '../sensors/MockSensorSource'
import { getActiveSource } from '../sensors/activeSource'
import { WorldScene } from '../world/WorldScene'
import HUD from './HUD'

export default function RideScreen() {
  const hasRoute = RouteStore((s) => s.points.length > 1)
  const source = getActiveSource()
  if (!source) return <Navigate to="/" replace />
  if (!hasRoute) return <Navigate to="/route" replace />
  return <Ride />
}

function Ride() {
  const navigate = useNavigate()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const engineRef = useRef<RideEngine | null>(null)
  const worldRef = useRef<WorldScene | null>(null)
  const endRideRef = useRef<() => void>(() => {})
  const [paused, setPaused] = useState(false)
  const [debug, setDebug] = useState(false)
  const [confirmEnd, setConfirmEnd] = useState(false)

  // Engine starts on mount and stops on unmount.
  useEffect(() => {
    const src = getActiveSource()
    RideStore.getState().reset()
    metricsBuffer.clear()
    const route = RouteStore.getState()
    route.load(route.points, route.name) // restart from the beginning
    const world = new WorldScene(canvasRef.current!)
    world.setRoute(route.points)
    const engine = new RideEngine(world, src, () => navigate('/summary'))
    worldRef.current = world
    engineRef.current = engine
    engine.start()
    return () => {
      engine.stop()
      world.dispose()
    }
  }, [navigate])

  useEffect(() => {
    const endRide = () => {
      engineRef.current?.stop()
      RideStore.getState().setStatus('finished')
      navigate('/summary')
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return
      const engine = engineRef.current
      if (confirmEnd) {
        if (e.key === 'Enter') endRide()
        else if (e.key === 'Escape') setConfirmEnd(false)
        return
      }
      if (e.code === 'Space') {
        e.preventDefault()
        if (!engine) return
        if (engine.isPaused) engine.resume()
        else engine.pause()
        setPaused(engine.isPaused)
      } else if (e.key === 'Escape') {
        setConfirmEnd(true)
      } else if (e.key === 'f' || e.key === 'F') {
        if (document.fullscreenElement) void document.exitFullscreen()
        else void document.documentElement.requestFullscreen()
      } else if (e.key === 'd' || e.key === 'D') {
        setDebug((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    endRideRef.current = endRide
    return () => window.removeEventListener('keydown', onKey)
  }, [confirmEnd, navigate])

  return (
    <div className="ride-screen">
      <canvas ref={canvasRef} className="world-canvas" />
      <HUD />
      <div className="ride-help">Space pause · Esc end · F fullscreen · D debug</div>
      {debug && <DebugOverlay engine={engineRef} world={worldRef} />}
      {paused && !confirmEnd && (
        <div className="overlay-center">
          <div className="overlay-card"><h2>Paused</h2><p>Press Space to resume</p></div>
        </div>
      )}
      {confirmEnd && (
        <div className="overlay-center">
          <div className="overlay-card">
            <h2>End ride?</h2>
            <p>Your ride will be summarised and can be saved as a FIT file.</p>
            <div className="modal-actions">
              <button className="ghost-button" onClick={() => setConfirmEnd(false)}>Keep riding (Esc)</button>
              <button className="primary-button" onClick={() => endRideRef.current()}>End ride (Enter)</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function DebugOverlay({ engine, world }: { engine: React.RefObject<RideEngine | null>; world: React.RefObject<WorldScene | null> }) {
  const [, force] = useState(0)
  useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), 250)
    return () => clearInterval(id)
  }, [])
  const dev = DeviceStore.getState()
  const route = RouteStore.getState()
  const dbg = engine.current?.debug
  const src = getActiveSource()
  const rows: [string, string][] = [
    ['fps', (world.current?.fps ?? 0).toFixed(0)],
    ['source', `${dev.sourceMode}${src instanceof MockSensorSource ? ` (${src.behaviour})` : ''}`],
    ['raw power / cad / hr', `${dev.power} W / ${dev.cadence} rpm / ${dev.heartRate} bpm`],
    ['data age', dev.lastDataAtMs ? `${((Date.now() - dev.lastDataAtMs) / 1000).toFixed(1)} s${dbg?.stale ? ' (STALE → 0 W)' : ''}` : 'none'],
    ['speed', `${(dbg?.speedMs ?? 0).toFixed(2)} m/s`],
    ['route grade (current)', `${route.currentGradient().toFixed(2)} %`],
    ['look-ahead target', `${(dbg?.targetGrade ?? 0).toFixed(2)} %`],
    ['last commanded grade', `${(dbg?.commandedGrade ?? 0).toFixed(2)} %`],
    ['distance / index', `${route.currentDistanceM.toFixed(1)} m / ${route.currentIndex}`],
    ['samples logged', String(metricsBuffer.length)],
  ]
  return (
    <div className="debug-overlay">
      {rows.map(([k, v]) => (
        <div key={k}><span>{k}</span><b>{v}</b></div>
      ))}
    </div>
  )
}
