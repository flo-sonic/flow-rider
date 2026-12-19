// Runs the handler as a plain Node HTTP server (local use and the tests; Vercel calls api/index.mjs).
import http from 'node:http'
import { Readable } from 'node:stream'
import { createClient } from '@libsql/client'
import { createHandler } from './app.mjs'
import { companionAsset } from './companion-static.mjs'

/** An HTTP server (not yet listening) on a libSQL database: a `file:` path, ':memory:' or a Turso URL. */
export function createNodeServer({ dbUrl, authToken, inviteCode }) {
  const db = createClient({ url: dbUrl, authToken })
  const handle = createHandler({ db, inviteCode })
  const server = http.createServer(async (req, res) => {
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
    const request = new Request(`http://${req.headers.host ?? 'localhost'}${req.url}`, {
      method: req.method,
      headers: req.headers,
      body: hasBody ? Readable.toWeb(req) : undefined,
      duplex: 'half',
    })
    const response = await companionAsset(request, new URL('./dist/', import.meta.url)).catch((error) => {
      console.error(error)
      return new Response('Could not load the companion', { status: 500 })
    }) ?? await handle(request)
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  })
  server.on('close', () => db.close())
  return server
}
