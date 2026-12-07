// Types for app.mjs (used by the tests; the server itself is plain JavaScript).
import type { Server } from 'node:http'

export function createApp(opts: { dbPath: string; inviteCode: string }): Server
export function lapTimeS(trace: unknown): number | null
