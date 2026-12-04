import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import PairingScreen from './ui/PairingScreen'
import RideScreen from './ui/RideScreen'
import RouteSelectScreen from './ui/RouteSelectScreen'
import SettingsScreen from './ui/SettingsScreen'
import SummaryScreen from './ui/SummaryScreen'
import Toasts from './ui/Toasts'

// Hash routing: the packaged app loads index.html from file://.
export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={<PairingScreen />} />
        <Route path="/route" element={<RouteSelectScreen />} />
        <Route path="/ride" element={<RideScreen />} />
        <Route path="/summary" element={<SummaryScreen />} />
        <Route path="/settings" element={<SettingsScreen />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toasts />
    </HashRouter>
  )
}
