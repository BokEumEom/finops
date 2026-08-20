import { describe, expect, it } from 'vitest'
import { buildFindings, type FindingsInput } from './findings'
import type { Commitment, ExpiryGroup } from './commitment'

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

  it('reports the same movement identically however the range is sliced', () => {
    // Same account, same run rate, same 11% move — read over six months and over
    // one week. The sort key is monthly, so neither the weight's meaning nor its
    // rank depends on the date picker. Guards the conversion in `sortKey`.
    const halfYear = buildFindings(input({ total: 600_000, days: 182, previousTotal: 540_000 }))
    const week = buildFindings(input({ total: 23_000, days: 7, previousTotal: 20_700 }))

    expect(halfYear).toHaveLength(1)
    expect(week).toHaveLength(1)
    expect(halfYear[0]?.code).toBe('spend-moved')
    expect(week[0]?.code).toBe('spend-moved')
  })
})

const expiryGroup = (over: Partial<ExpiryGroup> = {}): ExpiryGroup => ({
  endDate: '2026-09-08',
  daysRemaining: 19,
  commitments: [] as readonly Commitment[],
  monthlyCommitment: 1_000,
  ...over,
})

describe('buildFindings — monthly basis', () => {
  it('measures a cliff against the monthly rate, not the period total', () => {
    // Six months at ~$100k/month. A $2,000/month cliff is 2% of monthly spend
    // and would be 0.33% of the period total — under a period floor it would
    // vanish, which is the sixfold understatement this rule exists to stop.
    const found = buildFindings(
      input({
        total: 600_000,
        days: 182,
        expiry: [expiryGroup({ monthlyCommitment: 2_000 })],
      }),
    )

    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ code: 'cliff', basis: 'monthly', monthlyAmount: 2_000 })
  })

  it('still drops a cliff that is immaterial against monthly spend', () => {
    const found = buildFindings(
      input({ total: 600_000, days: 182, expiry: [expiryGroup({ monthlyCommitment: 100 })] }),
    )

    expect(found).toHaveLength(0)
  })

  it('reports identified savings and how much of it is reachable now', () => {
    const found = buildFindings(
      input({
        total: 600_000,
        days: 182,
        optimization: { identifiedMonthly: 5_000, quickWinMonthly: 3_200 },
      }),
    )

    expect(found[0]).toMatchObject({
      code: 'optimization',
      basis: 'monthly',
      amount: 5_000,
      quickWinAmount: 3_200,
    })
  })

  it('ranks across kinds by money alone', () => {
    const found = buildFindings(
      input({
        total: 600_000,
        days: 182,
        previousTotal: 560_000,
        expiry: [expiryGroup({ monthlyCommitment: 2_000 })],
      }),
    )

    // $40,000 over 182 days is $6,690/month, which outranks a $2,000/month
    // cliff. The sort key is monthly-equivalent for both, so this order does
    // not depend on the range the reader happens to have selected.
    expect(found.map((f) => f.code)).toEqual(['spend-moved', 'cliff'])
  })

  it('keeps that order when the same account is read over one week', () => {
    // Same run rate, same cliff, a seventh of the window. A basis-blind sort
    // would flip these; the monthly-equivalent key cannot.
    const found = buildFindings(
      input({
        total: 23_000,
        days: 7,
        previousTotal: 21_500,
        expiry: [expiryGroup({ monthlyCommitment: 2_000 })],
      }),
    )

    expect(found.map((f) => f.code)).toEqual(['spend-moved', 'cliff'])
  })
})
