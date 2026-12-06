// Types for strava.mjs (used by the tests; the main process itself is plain JavaScript).
type FetchFn = (url: string, init?: RequestInit) => Promise<Response>
export interface Credentials { clientId: string; clientSecret: string }
export interface Tokens { accessToken: string; refreshToken: string; expiresAt: number; athlete?: { id: number; name: string } }

export const SCOPE: string
export function authorizeUrl(clientId: string, redirectUri: string, state: string): string
export function grantedUpload(scopeParam: string | null | undefined): boolean
export function grantedRead(scopeParam: string | null | undefined): boolean
export function exchangeCode(fetchFn: FetchFn, creds: Credentials, code: string): Promise<Tokens>
export function freshTokens(fetchFn: FetchFn, creds: Credentials, tokens: Tokens, nowS?: number): Promise<Tokens>
export function deauthorize(fetchFn: FetchFn, accessToken: string): Promise<void>
export function startUpload(
  fetchFn: FetchFn,
  accessToken: string,
  upload: { bytes: Uint8Array; name: string; description?: string; externalId: string },
): Promise<string>
export function waitForActivity(
  fetchFn: FetchFn,
  accessToken: string,
  uploadId: string,
  opts?: { intervalMs?: number; timeoutMs?: number; sleep?: (ms: number) => Promise<void> },
): Promise<{ activityId: string; duplicate: boolean }>
export interface ExploredSegment { id: number; name: string; distanceM: number; avgGrade: number; climbCategory: number; polyline: string }
export function exploreSegments(fetchFn: FetchFn, accessToken: string, bounds: [number, number, number, number]): Promise<ExploredSegment[]>
export interface SegmentRecords { id: number; kom: string | null; qom: string | null; prS: number | null }
export function segmentDetails(fetchFn: FetchFn, accessToken: string, id: number): Promise<{ candidate: ExploredSegment | null; records: SegmentRecords }>
export function starredSegments(
  fetchFn: FetchFn,
  accessToken: string,
  opts?: { perPage?: number; maxPages?: number },
): Promise<{ id: number; start: [number, number]; end: [number, number] }[]>
export function segmentRecords(
  fetchFn: FetchFn,
  accessToken: string,
  id: number,
): Promise<{ id: number; kom: string | null; qom: string | null; prS: number | null }>
