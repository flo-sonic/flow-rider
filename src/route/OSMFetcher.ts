import { bridge } from '../bridge'
import type { Waypoint } from './RouteBuilder'

const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter']

interface OverpassWay { type: 'way'; geometry?: { lat: number; lon: number }[] }
interface OverpassRelation { type: 'relation'; members: { type: string; role?: string; geometry?: { lat: number; lon: number }[] }[] }
type OverpassElement = OverpassWay | OverpassRelation | { type: 'node' }

export const relationQuery = (relationId: number) => `[out:json][timeout:60];relation(${relationId});out geom;`

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Road geometry from Overpass (public, no key), trying a mirror if the main server fails.
 * Responses are cached under Electron userData so a route only downloads once.
 */
export async function fetchRoute(overpassQuery: string): Promise<Waypoint[]> {
  const cacheKey = 'overpass_' + hashString(overpassQuery)
  const cached = await bridge?.cacheRead(cacheKey)
  if (cached) return parseOverpass(JSON.parse(cached))

  let waypoints: Waypoint[] = []
  const text = await queryOverpass(overpassQuery, (json) => { waypoints = parseOverpass(json as { elements: OverpassElement[] }) })
    .catch((e) => { throw new Error(`Could not load the route from Overpass: ${(e as Error)?.message ?? e}`) })
  await bridge?.cacheWrite(cacheKey, text)
  return waypoints
}

/**
 * Runs a query, trying the mirror if the main server fails; the response text. `check` sees the
 * parsed answer and throws to try the next server (mirrors answer some errors as HTML).
 */
export async function queryOverpass(query: string, check: (json: unknown) => void = () => {}, timeoutMs?: number): Promise<string> {
  let lastError: unknown
  for (const [i, url] of ENDPOINTS.entries()) {
    if (i > 0) await sleep(1000) // be polite between requests
    try {
      const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: query }), signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined })
      if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`)
      const text = await res.text()
      check(JSON.parse(text))
      return text
    } catch (e) {
      lastError = e
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}

/**
 * Orders nodes by way sequence, then node sequence within each way. Ways in a route
 * relation are not consistently oriented, so each way is flipped when that makes it
 * join the previous one.
 */
export function parseOverpass(json: { elements: OverpassElement[] }): Waypoint[] {
  const ways: { lat: number; lon: number }[][] = []
  for (const el of json.elements) {
    if (el.type === 'relation') {
      for (const m of el.members) if (m.type === 'way' && m.geometry?.length && !m.role?.match(/^(platform|stop)/)) ways.push(m.geometry)
    } else if (el.type === 'way' && el.geometry?.length) {
      ways.push(el.geometry)
    }
  }
  if (!ways.length) throw new Error('The query returned no road geometry')

  const same = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
    Math.abs(a.lat - b.lat) < 1e-7 && Math.abs(a.lon - b.lon) < 1e-7

  const out: Waypoint[] = []
  for (const [i, way] of ways.entries()) {
    let w = way
    if (i === 0 && ways.length > 1) {
      const next = ways[1]
      const endTouches = same(w[w.length - 1], next[0]) || same(w[w.length - 1], next[next.length - 1])
      if (!endTouches) w = [...w].reverse()
    } else if (out.length) {
      const tail = out[out.length - 1]
      if (!same(w[0], tail) && same(w[w.length - 1], tail)) w = [...w].reverse()
    }
    for (const p of w) {
      if (!out.length || !same(out[out.length - 1], p)) out.push({ lat: p.lat, lon: p.lon })
    }
  }
  return out
}

export function hashString(s: string): string {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return (h >>> 0).toString(16)
}
