import { lazy, Suspense } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { DeviceDrawer, DevicePicker } from './ui/DeviceDrawer'
import HomeScreen from './ui/HomeScreen'
import Toasts from './ui/Toasts'
import ErrorBoundary, { AppCrashed } from './ui/ErrorBoundary'
import WelcomeScreen from './ui/WelcomeScreen'
import { SettingsStore } from './settings/SettingsStore'

const RideScreen = lazy(() => import('./ui/RideScreen'))
const SummaryScreen = lazy(() => import('./ui/SummaryScreen'))
const HistoryScreen = lazy(() => import('./ui/HistoryScreen'))
const SettingsScreen = lazy(() => import('./ui/SettingsScreen'))
const AboutScreen = lazy(() => import('./ui/AboutScreen'))
// Hash routing: the packaged app loads index.html from file://.
export default function App() {
  // Wait for the saved settings: they decide between the welcome flow and Home.
  const loaded = SettingsStore((s) => s.loaded)
  if (!loaded) return null
  return (
    <ErrorBoundary fallback={<AppCrashed />}>
      <HashRouter>
        <Suspense fallback={<div className="screen route-loading" role="status">Loading…</div>}>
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
        </Suspense>
        <DeviceDrawer />
        <DevicePicker />
        <Toasts />
      </HashRouter>
    </ErrorBoundary>
  )
}
