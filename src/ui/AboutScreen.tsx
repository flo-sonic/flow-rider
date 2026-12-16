import { useNavigate } from 'react-router-dom'
import { APP_VERSION } from '../support/diagnostics'
import AppHeader from './AppHeader'

/** About, supported hardware, privacy, health notice and third-party licences. */
export default function AboutScreen() {
  const navigate = useNavigate()
  return (
    <div className="screen about">
      <AppHeader />
      <main className="settings-main about-main">
        <div>
          <button className="ghost-button back-link" onClick={() => navigate(-1)}>← Back</button>
          <h1>About Switchback</h1>
          <p className="muted">Version {APP_VERSION}. Solo indoor cycling on real roads rebuilt in 3D.</p>
        </div>

        <section className="settings-section" id="trainers">
          <h2>Supported devices</h2>
          <p>
            Switchback talks to devices over <b>Bluetooth Low Energy</b>. Smart trainers need the standard Fitness Machine
            Service (<b>FTMS</b>) for resistance and ERG control. Most smart trainers made since about 2020 support it; keep
            your trainer's firmware up to date, as some models only gained FTMS through an update.
          </p>
          <p>
            Also supported: Bluetooth power meters (Cycling Power), cadence sensors (Speed &amp; Cadence) and heart-rate
            straps or watches that broadcast heart rate.
          </p>
          <p>
            Not supported: ANT+ (including ANT+ FE-C) and trainers that only speak an older, brand-specific Bluetooth
            protocol. Wheel-on trainers should be calibrated with a spin-down from the Devices panel.
          </p>
        </section>

        <section className="settings-section" id="privacy">
          <h2>Privacy</h2>
          <p>
            Switchback needs no account and has no analytics or tracking. Your settings, paired devices and ride history are stored
            only on this computer.
          </p>
          <p>The app connects to the internet only in these cases:</p>
          <ul className="about-list">
            <li><b>Loading a route from OpenStreetMap</b>: the relation ID is sent to a public Overpass API server.</li>
            <li><b>Importing a route without elevation</b>: the route's coordinates are sent to the Open-Elevation service to look up heights.</li>
            <li>
              <b>Strava</b>, only after you connect your account: rides you choose to upload (power, heart rate, cadence,
              speed and the virtual route's GPS track) are sent to Strava. Strava's tokens are encrypted with the macOS
              Keychain. Disconnecting revokes Switchback's access.
            </li>
            <li>
              <b>Friends leaderboard</b>, only after you join a friends server: your name and, for each route, your fastest
              lap's time, date and distance over time are sent to that server and shown to everyone on it. No power, heart
              rate or location. Leaving deletes them from the server.
            </li>
          </ul>
          <p>
            The diagnostics report in Settings is created on your computer and only leaves it if you paste it somewhere. It
            contains app and device information and recent events, no ride data.
          </p>
        </section>

        <section className="settings-section" id="health">
          <h2>Health and safety</h2>
          <p>
            Indoor training can be strenuous, and FTP tests and high-intensity trainings in particular. Check with a doctor
            before starting a training programme, especially if you have a medical condition. Stop if you feel pain,
            dizziness or shortness of breath. Power, heart-rate and FTP figures are estimates for training, not medical
            measurements.
          </p>
        </section>

        <section className="settings-section" id="licences">
          <h2>Data and licences</h2>
          <ul className="about-list">
            <li>Road geometry © OpenStreetMap contributors, available under the Open Database Licence (ODbL).</li>
            <li>
              Elevation: Terrain Tiles on AWS Open Data (Mapzen), from SRTM (NASA) and EU-DEM (produced using Copernicus data
              and information funded by the European Union); Open-Elevation for imported routes.
            </li>
            <li>Land cover of the preset and imported routes, resampled from ESA WorldCover 2021 v200 (CC BY 4.0).
              © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium.</li>
            <li>Strava is a trademark of Strava, Inc. Switchback is not affiliated with or endorsed by Strava.</li>
            <li>Surface and foliage detail use CC0 assets from Poly Haven. Powered by Poly Haven.</li>
            <li>React, React Router, three.js, Zustand and Electron: MIT licence.</li>
            <li>DM Sans, Space Grotesk and JetBrains Mono fonts: SIL Open Font Licence 1.1.</li>
          </ul>
        </section>
      </main>
    </div>
  )
}
