// Types for landcover.mjs (used by the tests; the main process itself is plain JavaScript).
export const BLOCK: number
export function tileUrl(name: string): string
export function tileName(lat: number, lon: number): string
export function readLayout(read: (offset: number, length: number) => Promise<Uint8Array>): Promise<{
  width: number; height: number; across: number; offsets: number[]; counts: number[]
}>
export function decodeBlock(compressed: Uint8Array): Uint8Array
export function landCoverReader(
  fetchRange: (url: string, offset: number, length: number) => Promise<Uint8Array | null>,
  store: { read(key: string): Promise<Uint8Array | null>; write(key: string, bytes: Uint8Array): Promise<void> },
): (name: string, col: number, row: number) => Promise<Uint8Array | null>
