import { NavLink } from 'react-router-dom'
import { DeviceBar } from './DeviceDrawer'

/** Brand, the Home / History tabs, device status and Settings. Shared by every screen except the ride. */
export default function AppHeader() {
  return (
    <header className="screen-header app-header">
      <div className="header-left">
        <div className="brand">switch<span>back</span></div>
        <nav className="tabs" aria-label="Main">
          <NavLink to="/" end className="tab">Home</NavLink>
          <NavLink to="/history" className="tab">History</NavLink>
        </nav>
      </div>
      <div className="header-right">
        <DeviceBar />
        <NavLink to="/settings" className="ghost-button">Settings</NavLink>
      </div>
    </header>
  )
}
