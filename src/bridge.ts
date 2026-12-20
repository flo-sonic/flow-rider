// Typed access to the Electron preload bridge. `bridge` is undefined when the renderer
// runs in a plain browser (e.g. `vite` alone), so every caller has a browser fallback.

import type { PhoneSnapshot } from './companion/model'
import type { GhostTrace } from './ride/ghost'
import type { SegmentCandidate } from './route/segments'

export interface BleDeviceInfo { id: string; name: string }

/** `segments`: the connection may read public segments (older connections only granted uploads). */
export interface StravaStatus { configured: boolean; clientId: string; connected: boolean; athlete: string | null; segments: boolean }
export interface StravaSegmentRecords { id: number; kom: string | null; qom: string | null; prS: number | null }
export interface StravaUploadMeta { name: string; description: string; externalId: string }

/** The friends server (shared ghosts, leaderboards). `server` stays set after leaving, to rejoin. */
export interface FriendsStatus { joined: boolean; server: string; name: string | null }
export interface LeaderboardEntry { riderId: string; name: string; lapS: number; startedAt: number; me: boolean }
export interface SharedGhost { name: string; lapS: number; startedAt: number; trace: GhostTrace }
/** `kept`: this lap is now the rider's ghost on the route; rank and count are for their best lap. */
export interface SubmitResult { kept: boolean; lapS: number; bestS: number; rank: number; of: number }

export interface PhoneStatus { enabled: boolean; includeRoutes: boolean }
export interface PhonePair { code: string; expiresAt: number; server: string }

export interface Bridge {
  onBleDevices(cb: (devices: BleDeviceInfo[]) => void): () => void
  selectBleDevice(deviceId: string): void
  /** Runs `window.__spinroadGesture()` as if the user had clicked (background device scans). */
  bleUserGesture(): Promise<void>
  saveFit(bytes: Uint8Array, defaultName: string): Promise<string | null>
  saveVideo(bytes: Uint8Array, defaultName: string): Promise<string | null>
  /** The window as shown, as JPEG bytes. */
  captureScreen(): Promise<Uint8Array>
  /** Writes `<baseName>-1.jpg`, `-2.jpg` ... to a folder the athlete picks; the first file's path, or null if cancelled. */
  saveScreenshots(jpegs: Uint8Array[], baseName: string): Promise<string | null>
  revealFile(filePath: string): Promise<void>
  /** While on: the display doesn't sleep and the screen saver doesn't start. */
  keepAwake(on: boolean): Promise<void>
  loadSettings(): Promise<unknown>
  saveSettings(settings: unknown): Promise<void>
  loadRides(): Promise<unknown>
  saveRides(rides: unknown[]): Promise<void>
  cacheRead(key: string): Promise<string | null>
  cacheWrite(key: string, text: string): Promise<void>
  /** One 1024² block of ESA WorldCover classes (WorldCover tile name, block column and row); null over open sea. */
  landCoverBlock(name: string, col: number, row: number): Promise<Uint8Array | null>
  stravaStatus(): Promise<StravaStatus>
  /** Opens Strava's consent page in the browser; resolves once the athlete has approved. */
  stravaConnect(clientId: string, clientSecret: string): Promise<StravaStatus>
  stravaDisconnect(): Promise<StravaStatus>
  stravaUpload(bytes: Uint8Array, meta: StravaUploadMeta): Promise<{ activityId: string; duplicate: boolean }>
  /** Segments in each box (`[south, west, north, east]`), without duplicates. */
  stravaExploreSegments(boxes: [number, number, number, number][]): Promise<SegmentCandidate[]>
  /** Starred ride segments that start and end inside `bounds` (`[south, west, north, east]`) plus `ids`, with their records. */
  stravaKnownSegments(bounds: [number, number, number, number], ids: number[]): Promise<{ candidates: SegmentCandidate[]; records: StravaSegmentRecords[] }>
  stravaSegmentRecords(ids: number[]): Promise<StravaSegmentRecords[]>
  openStravaActivity(activityId: string): Promise<void>
  phoneStatus(): Promise<PhoneStatus>
  phonePair(): Promise<PhonePair>
  phoneIncludeRoutes(enabled: boolean): Promise<PhoneStatus>
  phoneSync(snapshot: PhoneSnapshot): Promise<{ syncedAt: number } | null>
  phoneDisable(): Promise<PhoneStatus>
  friendsStatus(): Promise<FriendsStatus>
  friendsJoin(server: string, name: string, invite: string): Promise<FriendsStatus>
  /** Deletes the rider and their ghosts from the server. */
  friendsLeave(): Promise<FriendsStatus>
  friendsSubmit(routeKey: string, ride: { routeName: string; startedAt: number; trace: GhostTrace }): Promise<SubmitResult>
  friendsLeaderboard(routeKey: string): Promise<LeaderboardEntry[]>
  friendsGhost(routeKey: string, riderId: string): Promise<SharedGhost>
  /** Installed speech voices (macOS); empty where speech can't be rendered to audio. */
  ttsVoices(): Promise<{ name: string; lang: string }[]>
  /** `text` spoken by `voice` (empty: the system voice) at `rate` words per minute, as WAV bytes; null where unsupported. */
  ttsRender(text: string, voice: string, rate: number): Promise<Uint8Array | null>
}

/** Error text from a failed bridge call, without Electron's "Error invoking remote method" prefix. */
export function bridgeError(e: unknown): string {
  return String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

export const bridge: Bridge | undefined =
  typeof window !== 'undefined' ? (window as unknown as { bridge?: Bridge }).bridge : undefined
