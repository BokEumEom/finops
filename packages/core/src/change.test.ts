import { describe, expect, it } from 'vitest'
import { explainChange, foldContributions, periodChanges } from './change'

describe('periodChanges', () => {
  it('computes change against the immediately preceding period', () => {
    const changes = periodChanges([
      { period: '2026-05', cost: 1000 },
      { period: '2026-06', cost: 1200 },
      { period: '2026-07', cost: 900 },
    ])

    expect(changes[0]?.change).toBeUndefined()
    expect(changes[1]?.change).toBeCloseTo(0.2, 6)
    expect(changes[2]?.change).toBeCloseTo(-0.25, 6)
    expect(changes[2]?.absoluteChange).toBe(-300)
  })

  it('leaves growth from zero undefined rather than infinite', () => {
    // "Up infinity percent" is not something anyone can act on. A service that
    // just started is read as an absolute number instead.
    const changes = periodChanges([
      { period: '2026-06', cost: 0 },
      { period: '2026-07', cost: 500 },
    ])

    expect(changes[1]?.change).toBeUndefined()
    expect(changes[1]?.absoluteChange).toBe(500)
  })

  it('sorts before comparing, so input order cannot invert a trend', () => {
    const changes = periodChanges([
      { period: '2026-07', cost: 900 },
      { period: '2026-05', cost: 1000 },
      { period: '2026-06', cost: 1200 },
    ])
    expect(changes.map((c) => c.period)).toEqual(['2026-05', '2026-06', '2026-07'])
  })
})

describe('explainChange', () => {
  const previous = new Map([
    ['RDS', 757],
    ['CloudWatch', 1719],
    ['Fargate', 686],
  ])
  const current = new Map([
    ['RDS', 1782],
    ['CloudWatch', 926],
    ['Fargate', 1032],
    ['MSK', 890],
  ])

  it('reconciles: contributions sum to the delta', () => {
    // The property that makes the number arguable in a review. A decomposition
    // that does not add up invites "so where did the rest go", and there is no
    // good answer to that.
    const result = explainChange(previous, current, { currentPeriod: '2026-07' })
    const summed = result.contributions.reduce((sum, c) => sum + c.change, 0)

    expect(summed).toBeCloseTo(result.absoluteChange, 8)
    expect(result.absoluteChange).toBeCloseTo(4630 - 3162, 8)
  })

  it('counts a service that disappeared', () => {
    // Taking keys from the current period only would silently drop every
    // decommission — and a service ending moves the bill as much as one starting.
    const result = explainChange(new Map([['Redshift', 400]]), new Map(), {
      currentPeriod: '2026-07',
    })

    expect(result.contributions).toHaveLength(1)
    expect(result.contributions[0]?.change).toBe(-400)
    expect(result.absoluteChange).toBe(-400)
  })

  it('ranks by movement, not by size', () => {
    // A service that is 2% of the bill can be 80% of the reason it moved.
    const result = explainChange(
      new Map([['Big', 10_000], ['Small', 10]]),
      new Map([['Big', 10_050], ['Small', 900]]),
      { currentPeriod: '2026-07' },
    )

    expect(result.contributions[0]?.key).toBe('Small')
    expect(result.contributions[0]?.shareOfChange).toBeGreaterThan(0.9)
  })

  it('splits increases from decreases, each ordered by magnitude', () => {
    const result = explainChange(previous, current, { currentPeriod: '2026-07' })

    expect(result.increases.map((c) => c.key)).toEqual(['RDS', 'MSK', 'Fargate'])
    expect(result.decreases.map((c) => c.key)).toEqual(['CloudWatch'])
    expect(result.decreases[0]?.change).toBe(-793)
  })

  it('treats a sub-cent movement as no movement', () => {
    const result = explainChange(new Map([['A', 100]]), new Map([['A', 100.001]]), {
      currentPeriod: '2026-07',
    })
    expect(result.increases).toEqual([])
  })
})

describe('foldContributions', () => {
  const contributions = [
    { key: 'a', current: 0, previous: 0, change: 100, shareOfChange: 0.5 },
    { key: 'b', current: 0, previous: 0, change: 60, shareOfChange: 0.3 },
    { key: 'c', current: 0, previous: 0, change: 25, shareOfChange: 0.12 },
    { key: 'd', current: 0, previous: 0, change: -15, shareOfChange: 0.08 },
  ]

  it('keeps the tail as a labelled step rather than dropping it', () => {
    // A waterfall whose bars stop short of the closing total is arithmetic
    // nobody can check.
    const { kept, foldedChange, foldedCount } = foldContributions(contributions, 2)

    expect(kept.map((c) => c.key)).toEqual(['a', 'b'])
    expect(foldedChange).toBe(10)
    expect(foldedCount).toBe(2)

    const total = kept.reduce((sum, c) => sum + c.change, 0) + foldedChange
    expect(total).toBe(contributions.reduce((sum, c) => sum + c.change, 0))
  })

  it('folds nothing when everything fits', () => {
    const { kept, foldedChange, foldedCount } = foldContributions(contributions, 10)
    expect(kept).toHaveLength(4)
    expect(foldedChange).toBe(0)
    expect(foldedCount).toBe(0)
  })
})
