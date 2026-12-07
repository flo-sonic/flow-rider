// Types for friends.mjs (used by the tests; the main process itself is plain JavaScript).
import type { GhostTrace } from '../src/ride/ghost'
import type { LeaderboardEntry, SharedGhost, SubmitResult } from '../src/bridge'

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>

export function serverUrl(input: string): string
export function join(fetchFn: FetchFn, base: string, name: string, invite: string): Promise<{ id: string; name: string; token: string }>
export function me(fetchFn: FetchFn, base: string, token: string): Promise<{ id: string; name: string }>
export function leave(fetchFn: FetchFn, base: string, token: string): Promise<null>
export function submitGhost(
  fetchFn: FetchFn, base: string, token: string, routeKey: string,
  ride: { routeName: string; startedAt: number; trace: GhostTrace },
): Promise<SubmitResult>
export function leaderboard(fetchFn: FetchFn, base: string, token: string, routeKey: string): Promise<LeaderboardEntry[]>
export function ghost(fetchFn: FetchFn, base: string, token: string, routeKey: string, riderId: string): Promise<SharedGhost>
