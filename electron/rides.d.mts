// Types for rides.mjs (used by the tests; the main process itself is plain JavaScript).
export function readRides(file: string): Promise<unknown[]>
export function writeRides(file: string, rides: unknown[]): Promise<void>
