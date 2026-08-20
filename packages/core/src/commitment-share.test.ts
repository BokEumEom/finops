import { describe, expect, it } from 'vitest'
import { redistributeCommitmentWaste } from './commitment-share'

describe('redistributeCommitmentWaste', () => {
  it('charges the waste in proportion to the discount each owner took', () => {
    const result = redistributeCommitmentWaste(1_000, [
      { key: 'order', benefit: 7_500 },
      { key: 'search', benefit: 2_500 },
    ])

    expect(result.shares.map((s) => [s.key, s.amount])).toEqual([
      ['order', 750],
      ['search', 250],
    ])
    expect(result.unattributed).toBe(0)
  })

  /**
   * The screen this feeds states that its parts reconcile. A reconciliation
   * that holds to within a rounding error is one somebody eventually has to
   * explain, so the last share takes the remainder instead of its own quotient.
   */
  it('sums to the pool exactly, not to the pool minus float dust', () => {
    const result = redistributeCommitmentWaste(100, [
      { key: 'a', benefit: 1 },
      { key: 'b', benefit: 1 },
      { key: 'c', benefit: 1 },
    ])

    expect(result.shares.reduce((sum, s) => sum + s.amount, 0)).toBe(100)
  })

  /**
   * A commitment bought and used by nothing at all is a real state, and the one
   * where this apportionment has no basis. Spreading it evenly would invent an
   * attribution out of the absence of one.
   */
  it('reports the pool as unattributed when nobody took a discount', () => {
    const result = redistributeCommitmentWaste(1_000, [
      { key: 'order', benefit: 0 },
      { key: 'search', benefit: 0 },
    ])

    expect(result.shares).toEqual([])
    expect(result.unattributed).toBe(1_000)
  })

  it('ignores a negative discount rather than letting it hand somebody the pool twice', () => {
    // A credit or a refund can put effective above list. As a weight it would be
    // negative, which drives another owner's share past 100% of the pool.
    const result = redistributeCommitmentWaste(1_000, [
      { key: 'order', benefit: 1_000 },
      { key: 'credited', benefit: -400 },
    ])

    expect(result.shares).toHaveLength(1)
    expect(result.shares[0]).toMatchObject({ key: 'order', amount: 1_000 })
  })

  it('says nothing when there is no waste to redistribute', () => {
    const result = redistributeCommitmentWaste(0, [{ key: 'order', benefit: 5_000 }])

    expect(result).toEqual({ pool: 0, shares: [], unattributed: 0 })
  })

  it('orders by benefit, so the owner carrying most of it reads first', () => {
    const result = redistributeCommitmentWaste(90, [
      { key: 'small', benefit: 10 },
      { key: 'large', benefit: 80 },
    ])

    expect(result.shares.map((s) => s.key)).toEqual(['large', 'small'])
  })
})
