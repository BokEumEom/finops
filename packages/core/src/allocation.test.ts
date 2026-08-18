import { describe, expect, it } from 'vitest'
import { allocate, type AllocationInput, type SharedCostStrategy } from './allocation'

const STRATEGIES: SharedCostStrategy[] = ['unallocated', 'proportional', 'even']

const SAMPLE: AllocationInput[] = [
  { key: 'order', cost: 12_450.37 },
  { key: 'search', cost: 8_113.02 },
  { key: 'payments', cost: 3_004.99 },
  { key: null, cost: 2_211.61 },
  { key: '', cost: 118.4 },
]

describe('allocate', () => {
  it.each(STRATEGIES)('conserves the total under the %s strategy', (strategy) => {
    const result = allocate(SAMPLE, strategy)
    const summed = result.lines.reduce((sum, line) => sum + line.totalCost, 0)

    expect(summed + result.unallocated).toBeCloseTo(result.total, 2)
  })

  it('keeps untagged cost visible by default rather than spreading it', () => {
    const result = allocate(SAMPLE)

    expect(result.unallocated).toBeCloseTo(2_330.01, 2)
    expect(result.lines.every((line) => line.sharedCost === 0)).toBe(true)
  })

  it('weights a proportional split by direct cost', () => {
    const result = allocate(SAMPLE, 'proportional')
    const order = result.lines.find((l) => l.key === 'order')
    const payments = result.lines.find((l) => l.key === 'payments')

    expect(result.unallocated).toBe(0)
    // order spends ~4.1x what payments does, so it absorbs ~4.1x the shared pool.
    expect(order!.sharedCost / payments!.sharedCost).toBeCloseTo(
      12_450.37 / 3_004.99,
      1,
    )
  })

  it('ignores relative size under an even split', () => {
    const result = allocate(SAMPLE, 'even')
    const shares = result.lines.map((l) => l.sharedCost)

    // One line absorbs the rounding remainder, so allow a cent of spread.
    expect(Math.max(...shares) - Math.min(...shares)).toBeLessThanOrEqual(0.02)
  })

  it('falls back to an even split rather than dividing by zero', () => {
    const result = allocate(
      [
        { key: 'a', cost: 0 },
        { key: 'b', cost: 0 },
        { key: null, cost: 100 },
      ],
      'proportional',
    )

    expect(result.lines.map((l) => l.totalCost).sort()).toEqual([50, 50])
  })

  it('returns an empty result for empty input', () => {
    const result = allocate([], 'proportional')

    expect(result.lines).toEqual([])
    expect(result.total).toBe(0)
  })

  it('leaves entirely-untagged cost unallocated even when asked to spread it', () => {
    const result = allocate([{ key: null, cost: 500 }], 'proportional')

    // There is nobody to spread it to; inventing a recipient would be worse.
    expect(result.lines).toEqual([])
    expect(result.total).toBe(500)
  })
})
