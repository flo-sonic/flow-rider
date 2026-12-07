// Starts the friends server: SPINROAD_INVITE=<code> node server/index.mjs
// Env: SPINROAD_INVITE (required), PORT (default 8787), SPINROAD_DB (default ./spinroad.db).
// Serve it behind HTTPS (the app only accepts plain http for localhost).
import { createApp } from './app.mjs'

const port = Number(process.env.PORT) || 8787
const dbPath = process.env.SPINROAD_DB || 'spinroad.db'
createApp({ dbPath, inviteCode: process.env.SPINROAD_INVITE }).listen(port, () => {
  console.log(`Spinroad friends server on :${port} (database ${dbPath})`)
})
