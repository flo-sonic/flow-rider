/** A live ride's rendering scale, independent of CSS and fixed-size export.
 * New instances start a fresh measurement after route changes. */
export class RideResolution {
  private elapsed = 0
  private samples: number[] = []
  private over = 0
  private headroom = 0
  private cooldown = 0
  private levels: number[]
  private index = 0

  constructor(readonly pixels: number, native: number) {
    const cap = Math.min(2, native)
    this.levels = [...new Set([1, 1.25, 1.5, 1.75, cap].filter(n => n <= cap))]
    // Keep small windows sharp when they fit the same 1.25 MP starting budget.
    while (this.index + 1 < this.levels.length && pixels * this.levels[this.index + 1] ** 2 <= 1_250_000) this.index++
  }

  get scale() { return this.levels[this.index] }

  interrupt() {
    this.elapsed = this.over = this.headroom = 0
    this.samples.length = 0
  }

  sample(ms: number) {
    if (ms <= 0 || !Number.isFinite(ms)) return
    if (this.cooldown > 0) {
      this.cooldown -= ms
      return
    }
    this.samples.push(ms)
    this.elapsed += ms
    if (this.elapsed < 3000) return
    this.samples.sort((a, b) => a - b)
    const p95 = this.samples[Math.ceil(this.samples.length * 0.95) - 1]
    const p99 = this.samples[Math.ceil(this.samples.length * 0.99) - 1]
    this.over = p95 > 33.3 || p99 > 50 ? this.over + 1 : 0
    const next = this.levels[this.index + 1]
    // Conservative prediction assumes pixel-bound shading. Require 10% spare time.
    this.headroom = next && p99 < 33.3 && p95 * (next / this.scale) ** 2 < 30 ? this.headroom + this.elapsed : 0
    this.samples.length = this.elapsed = 0
    const delta = this.over >= 2 && this.index > 0 ? -1 : this.headroom >= 20_000 ? 1 : 0
    if (!delta) return
    const previous = this.scale
    this.index += delta
    this.interrupt()
    this.cooldown = 10_000
    return { previous, scale: this.scale, p95, p99, pixels: Math.round(this.pixels * this.scale ** 2) }
  }
}
