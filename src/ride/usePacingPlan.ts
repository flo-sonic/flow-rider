import { useEffect, useState } from 'react'
import type { PacingPlan } from './pacing'
import PacingWorker from './pacing.worker?worker&inline'
import type { PlanRequest } from './pacing.worker'
import type { RoutePoint } from '../route/RouteBuilder'

// The points array is immutable for a loaded geometry revision. Old revisions can be collected.
const cache = new WeakMap<RoutePoint[], Map<string, PacingPlan | null>>()

export function usePacingPlan(request: PlanRequest | null) {
  const [result, setResult] = useState<{ request: PlanRequest; plan: PacingPlan | null } | null>(null)
  useEffect(() => {
    if (!request) return
    const { points, mode, value, config, wind, capW } = request
    let routeCache = cache.get(points)
    if (!routeCache) {
      routeCache = new Map()
      cache.set(points, routeCache)
    }
    const key = JSON.stringify([mode, value, config, wind, capW])
    if (routeCache.has(key)) {
      setResult({ request, plan: routeCache.get(key) ?? null })
      return
    }
    const saved = routeCache
    let worker: Worker | undefined
    const timer = setTimeout(() => {
      try {
        worker = new PacingWorker()
        worker.onmessage = ({ data }: MessageEvent<PacingPlan | null>) => {
          if (saved.size >= 12) saved.delete(saved.keys().next().value!)
          saved.set(key, data)
          setResult({ request, plan: data })
          worker?.terminate()
        }
        worker.onerror = () => {
          setResult({ request, plan: null })
          worker?.terminate()
        }
        worker.postMessage(request)
      } catch {
        setResult({ request, plan: null })
      }
    }, 175)
    return () => { clearTimeout(timer); worker?.terminate() }
  }, [request])
  return {
    calculating: request !== null && result?.request !== request,
    plan: request && result?.request === request ? result.plan : null,
  }
}
