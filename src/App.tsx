import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { DeviceDrawer, DevicePicker } from './ui/DeviceDrawer'
import HistoryScreen from './ui/HistoryScreen'
import AboutScreen from './ui/AboutScreen'
import HomeScreen from './ui/HomeScreen'
import RideScreen from './ui/RideScreen'
import SettingsScreen from './ui/SettingsScreen'
import SummaryScreen from './ui/SummaryScreen'
import Toasts from './ui/Toasts'
import ErrorBoundary, { AppCrashed } from './ui/ErrorBoundary'
import WelcomeScreen from './ui/WelcomeScreen'
import { SettingsStore } from './settings/SettingsStore'

// Hash routing: the packaged app loads index.html from file://.
export default function App() {
  // Wait for the saved settings: they decide between the welcome flow and Home.
  const loaded = SettingsStore((s) => s.loaded)
  if (!loaded) return null
  return (
    <ErrorBoundary fallback={<AppCrashed />}>
      <HashRouter>
        <Routes>
          <Route path="/" element={<HomeScreen />} />
          <Route path="/welcome" element={<WelcomeScreen />} />
          <Route path="/ride" element={<RideScreen />} />
          <Route path="/summary" element={<SummaryScreen />} />
          <Route path="/history" element={<HistoryScreen />} />
          <Route path="/settings" element={<SettingsScreen />} />
          <Route path="/about" element={<AboutScreen />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <DeviceDrawer />
        <DevicePicker />
        <Toasts />
      </HashRouter>
    </ErrorBoundary>
  )
}
