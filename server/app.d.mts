// Types for the server modules (used by the tests; the server itself is plain JavaScript).

export function createHandler(opts: { db: unknown; inviteCode: string; maxRiders?: number }): (request: Request) => Promise<Response>
export function lapTimeS(trace: unknown): number | null
export function fitsRouteKey(routeKey: string, routeLengthM: unknown): boolean
