// Keep the full shadow footprint populated, including rear cells on hairpins.
export const FOREST_HALF_M = 112
export const FOREST_AHEAD_M = 60
export const FOREST_CASTERS_M = Math.ceil(FOREST_AHEAD_M + Math.SQRT2 * FOREST_HALF_M) + 20
// A shorter shadow box keeps exactly the original 5.47 cm per texel under
// the rider. The same edge fade hides the perimeter through a turn.
export const RIDE_HALF_M = 70
export const RIDE_AHEAD_M = 36
export const RIDE_SHADOW_SIZE = 2560
export const RIDE_CASTERS_M = Math.ceil(RIDE_AHEAD_M + Math.SQRT2 * RIDE_HALF_M) + 20
export const DAYLIGHT_EXPOSURE = 0.86
