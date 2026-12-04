// Ride history file for the main process: a JSON array of ride records in userData/rides.json.
import fs from 'node:fs/promises'

/** The stored list; [] when there is none. A damaged file is moved aside, never overwritten. */
export async function readRides(file) {
  let text
  try {
    text = await fs.readFile(file, 'utf8')
  } catch (e) {
    if (e.code === 'ENOENT') return []
    throw e
  }
  try {
    const data = JSON.parse(text)
    if (Array.isArray(data)) return data
  } catch {
    // fall through
  }
  await fs.rename(file, `${file}.corrupt-${Date.now()}`)
  return []
}

/** Writes to a temp file and renames it over the old one, so a crash can't leave half a file. */
export async function writeRides(file, rides) {
  if (!Array.isArray(rides)) throw new TypeError('rides must be an array')
  const tmp = `${file}.${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`
  await fs.writeFile(tmp, JSON.stringify(rides))
  await fs.rename(tmp, file)
}
