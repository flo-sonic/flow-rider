import type { EnvironmentStyle } from './Environment'

export type EnvironmentAssets = EnvironmentStyle['assets']

/** Resolve only actual dependencies; rocks and shoulders never depend on trees. */
export function assetPlan(assets: EnvironmentAssets): EnvironmentAssets {
  for (const [key, value] of Object.entries(assets)) {
    if (typeof value === 'number' && (!Number.isFinite(value) || value < 0)) throw Error(`Invalid asset setting: ${key}`)
  }
  if (assets.shoulderBlend > 1 || (assets.closeConiferM > 0 &&
    (assets.closeConiferFadeM <= 0 || assets.closeConiferFadeM >= assets.closeConiferM))) throw Error('Invalid asset blend range')
  return { ...assets, coniferViews: assets.coniferViews || assets.closeConiferM > 0,
    groundDetail: assets.groundDetail || assets.groundColour }
}
