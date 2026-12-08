// Runs the friends server locally: SPINROAD_INVITE=<code> node server/index.mjs
// Env: SPINROAD_INVITE (required), PORT (default 8787), SPINROAD_DB (default file:spinroad.db; a
// Turso libsql:// URL works too, with TURSO_AUTH_TOKEN). Deployed, it runs on Vercel (api/index.mjs).
import { createNodeServer } from './node.mjs'

const port = Number(process.env.PORT) || 8787
const dbUrl = process.env.SPINROAD_DB || 'file:spinroad.db'
createNodeServer({ dbUrl, authToken: process.env.TURSO_AUTH_TOKEN, inviteCode: process.env.SPINROAD_INVITE }).listen(port, () => {
  console.log(`Switchback friends server on :${port} (database ${dbUrl})`)
})
