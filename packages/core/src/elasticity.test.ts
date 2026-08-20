import { describe, expect, it } from 'vitest'
import { MIN_ELASTICITY_PERIODS, measureElasticity, type ElasticityPoint } from './elasticity'

/** `n` periods of `cost = fixed + marginal × volume`, with volume rising. */
function line(n: number, fixed: number, marginal: number, noise = 0): ElasticityPoint[] {
  return Array.from({ length: n }, (_, i) => {
    const volume = 1_000 + i * 100
    // Deterministic wobble, alternating sign, so the fit is imperfect without
    // being random — a test that depends on Math.random cannot be believed.
    const wobble = noise * (i % 2 === 0 ? 1 : -1) * (1 + (i % 3))
    return { period: `2026-07-${String(i + 1).padStart(2, '0')}`, volume, cost: fixed + marginal * volume + wobble }
  })
}

describe('measureElasticity', () => {
  it('recovers the fixed floor and the marginal rate from a clean line', () => {
    const result = measureElasticity(line(30, 400, 0.5))

    expect(result?.fixedCost).toBeCloseTo(400, 6)
    expect(result?.marginalCost).toBeCloseTo(0.5, 6)
    expect(result?.fit).toBeCloseTo(1, 6)
  })

  /**
   * The number that makes this worth building.
   *
   * "62% of the bill is there whether or not anybody uses the product" is a
   * sentence an engineering team can act on, and no cost chart says it.
   */
  it('reports what share of the bill does not move with traffic', () => {
    // Mean volume is 2,450 across 30 periods, so the variable half averages
    // $1,225 against a $2,000 floor: 62% fixed.
    const result = measureElasticity(line(30, 2_000, 0.5))

    expect(result?.fixedShare).toBeCloseTo(0.62, 2)
    expect(result?.posture).toBe('partly-elastic')
  })

  it('calls cost that tracks traffic one-for-one elastic', () => {
    // No fixed floor at all: cost is purely proportional, so elasticity is 1.
    const result = measureElasticity(line(30, 0, 0.5))

    expect(result?.elasticity).toBeCloseTo(1, 6)
    expect(result?.posture).toBe('elastic')
  })

  it('calls a bill that ignores traffic fixed', () => {
    const flat = line(30, 5_000, 0)

    expect(measureElasticity(flat)?.posture).toBe('fixed')
    expect(measureElasticity(flat)?.fixedShare).toBeCloseTo(1, 6)
  })

  /**
   * Cost outrunning traffic is the finding unit cost reports as a number
   * without a cause. Efficiency falls exactly as the product succeeds.
   */
  it('calls cost growing faster than traffic superlinear', () => {
    const superlinear: ElasticityPoint[] = Array.from({ length: 30 }, (_, i) => {
      const volume = 1_000 + i * 100
      return { period: `2026-07-${i}`, volume, cost: 0.5 * volume + 0.0004 * volume * volume }
    })

    const result = measureElasticity(superlinear)

    expect(result?.elasticity).toBeGreaterThan(1.15)
    expect(result?.posture).toBe('superlinear')
  })

  /**
   * The failure mode of this entire technique.
   *
   * Least squares through unrelated numbers returns a slope and an intercept to
   * four decimal places, and every figure on a FinOps screen is believed by
   * default. Naming no posture is the only honest output.
   */
  it('refuses to name a posture when volume does not explain the cost movement', () => {
    const noise: ElasticityPoint[] = [
      9_000, 1_200, 7_400, 2_100, 8_800, 1_050, 6_900, 2_400, 9_500, 1_300,
    ].map((cost, i) => ({ period: `2026-07-${i}`, volume: 1_000 + i * 100, cost }))

    const result = measureElasticity(noise)

    expect(result?.fit).toBeLessThan(0.3)
    expect(result?.posture).toBe('unrelated')
  })

  it('declines a window too short to fit a line through', () => {
    expect(measureElasticity(line(MIN_ELASTICITY_PERIODS - 1, 400, 0.5))).toBeUndefined()
    expect(measureElasticity(line(MIN_ELASTICITY_PERIODS, 400, 0.5))).toBeDefined()
  })

  /**
   * Volume that never moved cannot explain cost that did. Reporting `fixed`
   * would credit an elasticity measurement that was never made.
   */
  it('declines when volume never varied', () => {
    const constant = Array.from({ length: 20 }, (_, i) => ({
      period: `2026-07-${i}`,
      volume: 5_000,
      cost: 1_000 + i * 37,
    }))

    expect(measureElasticity(constant)).toBeUndefined()
  })

  it('declines when there was no spend to explain', () => {
    const free = line(30, 0, 0).map((p) => ({ ...p, cost: 0 }))

    expect(measureElasticity(free)).toBeUndefined()
  })

  it('drops a period whose numbers are not numbers rather than returning NaN', () => {
    const dirty = [
      ...line(20, 400, 0.5),
      { period: '2026-08-01', volume: Number.NaN, cost: 900 },
      { period: '2026-08-02', volume: 1_000, cost: Number.POSITIVE_INFINITY },
    ]

    const result = measureElasticity(dirty)

    expect(result?.periods).toBe(20)
    expect(Number.isFinite(result?.elasticity ?? Number.NaN)).toBe(true)
  })

  it('is not thrown off by a negative intercept, which is a shape not a refund', () => {
    // Cost accelerating hard enough that the best-fit line crosses below zero.
    const result = measureElasticity(
      Array.from({ length: 30 }, (_, i) => {
        const volume = 1_000 + i * 100
        return { period: `2026-07-${i}`, volume, cost: 0.002 * volume * volume }
      }),
    )

    expect(result?.fixedCost).toBeLessThan(0)
    expect(result?.fixedShare).toBe(0)
    expect(result?.posture).toBe('superlinear')
  })
})
