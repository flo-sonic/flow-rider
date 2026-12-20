// Vercel function: API paths are rewritten here (vercel.json), with the original path in `?path=`.
// Env (Vercel project settings): SPINROAD_INVITE, TURSO_DATABASE_URL, TURSO_AUTH_TOKEN.
import { createClient } from '@libsql/client'
import { createHandler } from '../app.mjs'

const handle = createHandler({
  db: createClient({ url: process.env.TURSO_DATABASE_URL, authToken: process.env.TURSO_AUTH_TOKEN }),
  inviteCode: process.env.SPINROAD_INVITE,
})

export const GET = handle
export const POST = handle
export const PUT = handle
export const DELETE = handle
