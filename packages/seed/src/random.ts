/**
 * Deterministic PRNG (mulberry32).
 *
 * The seed dataset must regenerate byte-identically in CI, or Playwright's
 * visual assertions and the golden-output MCP tests become flaky. Nothing in
 * this package may call `Math.random()`.
 */
export interface Rng {
  /** Uniform in [0, 1). */
  next(): number
  /** Uniform in [min, max). */
  between(min: number, max: number): number
  /** Uniform integer in [min, max]. */
  int(min: number, max: number): number
  /** True with probability `p`. */
  chance(p: number): boolean
  /** Uniform choice from a non-empty list. */
  pick<T>(items: readonly T[]): T
  /** Approximately normal, via the mean of 3 uniforms. */
  jitter(spread: number): number
}

export function createRng(seed: number): Rng {
  let state = seed >>> 0

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  const between = (min: number, max: number): number => min + next() * (max - min)

  return {
    next,
    between,
    int: (min, max) => Math.floor(between(min, max + 1)),
    chance: (p) => next() < p,
    pick: <T>(items: readonly T[]): T => {
      const item = items[Math.floor(next() * items.length)]
      if (item === undefined) throw new Error('pick() called with an empty list')
      return item
    },
    jitter: (spread) => ((next() + next() + next()) / 3 - 0.5) * 2 * spread,
  }
}
