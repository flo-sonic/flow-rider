import { createRoot } from 'react-dom/client'
import App from './App'
import { startPhoneSync } from './companion/PhoneStore'
import { setActiveSource } from './sensors/activeSource'
import { bleSource } from './sensors/bleSource'
import { SettingsStore } from './settings/SettingsStore'
import { installDiagnostics } from './support/diagnostics'
import './styles.css'

installDiagnostics()
// Settings › Appearance: styles.css switches the colour tokens on this attribute.
SettingsStore.subscribe((s) => { document.documentElement.dataset.theme = s.theme })
void SettingsStore.getState().load().then(startPhoneSync)
// Listen to Bluetooth devices from the start: this reconnects remembered devices in the background.
void setActiveSource(bleSource)
// No StrictMode: its double-mount would build two WebGL worlds on the ride canvas in dev.
createRoot(document.getElementById('root')!).render(<App />)
