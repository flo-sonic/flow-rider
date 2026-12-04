import { createRoot } from 'react-dom/client'
import App from './App'
import { SettingsStore } from './settings/SettingsStore'
import './styles.css'

void SettingsStore.getState().load()
// No StrictMode: its double-mount would build two WebGL worlds on the ride canvas in dev.
createRoot(document.getElementById('root')!).render(<App />)
