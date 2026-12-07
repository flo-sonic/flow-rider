import type { Server } from 'node:http'

export function createNodeServer(opts: { dbUrl: string; authToken?: string; inviteCode: string }): Server
