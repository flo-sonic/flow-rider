import { createRoot } from 'react-dom/client'
import App from './App'
import { setActiveSource } from './sensors/activeSource'
import { bleSource } from './sensors/bleSource'
import { SettingsStore } from './settings/SettingsStore'
import { installDiagnostics } from './support/diagnostics'
import './styles.css'

installDiagnostics()
void SettingsStore.getState().load()
// Listen to Bluetooth devices from the start: this reconnects remembered devices in the background.
void setActiveSource(bleSource)
// No StrictMode: its double-mount would build two WebGL worlds on the ride canvas in dev.
createRoot(document.getElementById('root')!).render(<App />)
