import { describe, expect, it } from 'vitest'
import { buildFindings, type FindingsInput } from './findings'

const input = (over: Partial<FindingsInput> = {}): FindingsInput => ({
  total: 100_000,
  days: 30,
  current: new Map(),
  anomaliesInPeriod: [],
  ...over,
})

describe('buildFindings — spend-moved', () => {
  it('reports a move that clears one per cent of the period total', () => {
    const found = buildFindings(input({ total: 100_000, previousTotal: 90_000 }))

    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({
      code: 'spend-moved',
      basis: 'period',
      absolute: 10_000,
    })
  })

  it('drops a move below the floor rather than reporting noise', () => {
    // $500 on a $100,000 period is 0.5%, under the 1% floor.
    const found = buildFindings(input({ total: 100_000, previousTotal: 99_500 }))

    expect(found).toHaveLength(0)
  })

  it('says nothing when there is no comparison to divide by', () => {
    // A previous total of zero is not "up infinity per cent". The absolute
    // figure is on the hero tile either way.
    expect(buildFindings(input({ total: 100_000, previousTotal: 0 }))).toHaveLength(0)
    expect(buildFindings(input({ total: 100_000 }))).toHaveLength(0)
  })
})
