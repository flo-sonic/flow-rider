import { BLESensorSource } from './BLESensorSource'

/** One BLE source for the app's lifetime, so paired devices survive navigating around. */
export const bleSource = new BLESensorSource()
