import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { fetchElevations } from '../route/ElevationSource'
import { fetchRoute, relationQuery } from '../route/OSMFetcher'
import { buildRoute, resampleWaypoints, routeStats, type RoutePoint } from '../route/RouteBuilder'
import { RouteStore } from '../route/RouteStore'
import { PRESETS } from '../route/presets'
import { SettingsStore, distanceUnit, elevationUnit, fmtDistance, fmtElevation } from '../settings/SettingsStore'
import ElevationProfile from './ElevationProfile'
import { toast } from './toast'

export default function RouteSelectScreen() {
  const navigate = useNavigate()
  const units = SettingsStore((s) => s.units)
  const [customOpen, setCustomOpen] = useState(false)

  const ride = (points: RoutePoint[], name: string) => {
    RouteStore.getState().load(points, name)
    navigate('/ride')
  }

  return (
    <div className="screen route-select">
      <header className="screen-header">
        <Link className="ghost-button" to="/">← Devices</Link>
        <div className="brand">Spin<span>road</span></div>
        <Link className="ghost-button" to="/settings">Settings</Link>
      </header>
      <main className="route-main">
        <div className="route-heading">
          <h1>Pick a climb</h1>
          <button className="secondary-button" onClick={() => setCustomOpen(true)}>Load an OSM route…</button>
        </div>
        <div className="route-grid">
          {PRESETS.map((p) => (
            <button key={p.id} className="route-card" onClick={() => ride(p.points, p.name)}>
              <ElevationProfile points={p.points} width={360} height={110} className="route-thumb" />
              <div className="route-name">{p.name}</div>
              <div className="route-sub">{p.subtitle}</div>
              <div className="route-stats">
                <span><b>{fmtDistance(p.distanceM, units).toFixed(1)}</b> {distanceUnit(units)}</span>
                <span><b>{Math.round(fmtElevation(p.elevationGainM, units))}</b> {elevationUnit(units)} ↑</span>
                <span><b>{((p.elevationGainM / p.distanceM) * 100).toFixed(1)}</b> % avg</span>
              </div>
            </button>
          ))}
        </div>
        <p className="attribution">
          Road geometry © OpenStreetMap contributors (ODbL). Elevation: SRTM / EU-DEM terrain data. Preset routes work offline.
        </p>
      </main>
      {customOpen && <CustomRouteModal onClose={() => setCustomOpen(false)} onLoaded={ride} />}
    </div>
  )
}

function CustomRouteModal({ onClose, onLoaded }: { onClose: () => void; onLoaded: (p: RoutePoint[], name: string) => void }) {
  const [relationId, setRelationId] = useState('')
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'loading'; step: string } | { kind: 'error'; message: string }>({ kind: 'idle' })

  const load = async () => {
    const id = Number(relationId.trim())
    if (!Number.isInteger(id) || id <= 0) {
      setState({ kind: 'error', message: 'Enter a numeric OSM relation ID.' })
      return
    }
    try {
      setState({ kind: 'loading', step: 'Fetching road geometry from OpenStreetMap…' })
      const raw = await fetchRoute(relationQuery(id))
      if (raw.length < 2) throw new Error('The relation has fewer than two points')
      setState({ kind: 'loading', step: 'Looking up elevation…' })
      const withElevation = await fetchElevations(resampleWaypoints(raw, 10), (msg) => toast(msg, 'error'))
      const points = buildRoute(withElevation)
      const { distanceM } = routeStats(points)
      if (distanceM < 200) throw new Error('That route is shorter than 200 m')
      onLoaded(points, `OSM relation ${id}`)
    } catch (e) {
      setState({ kind: 'error', message: (e as Error).message })
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Load a route from OpenStreetMap</h2>
        <p className="muted">
          Paste the ID of an OSM route relation (e.g. a cycling route: openstreetmap.org/relation/<b>ID</b>). Elevation is
          looked up live when possible; otherwise the route is interpolated or ridden flat.
        </p>
        <input
          className="text-input"
          placeholder="OSM relation ID"
          value={relationId}
          onChange={(e) => setRelationId(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void load()}
          autoFocus
        />
        {state.kind === 'loading' && <p className="muted">{state.step}</p>}
        {state.kind === 'error' && <p className="error-text">{state.message}</p>}
        <div className="modal-actions">
          <button className="ghost-button" onClick={onClose}>Cancel</button>
          <button className="primary-button" disabled={state.kind === 'loading'} onClick={() => void load()}>
            {state.kind === 'error' ? 'Retry' : 'Load & ride'}
          </button>
        </div>
      </div>
    </div>
  )
}
