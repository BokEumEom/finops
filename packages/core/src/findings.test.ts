import { describe, expect, it } from 'vitest'
import { buildFindings, type FindingsInput } from './findings'
import type { Commitment, ExpiryGroup } from './commitment'
import type { Anomaly, Budget } from './provider/types'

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

const anomaly = (over: Partial<Anomaly> = {}): Anomaly => ({
  id: 'a1',
  detectedOn: '2026-07-14',
  startDate: '2026-07-14',
  endDate: '2026-07-15',
  accountName: 'prod',
  serviceName: 'AmazonRDS',
  impact: 4_000,
  baseline: 1_000,
  cause: 'spike',
  ...over,
})

const budget = (over: Partial<Budget> = {}): Budget => ({
  id: 'b1',
  name: 'Platform',
  scope: 'team',
  scopeValue: 'platform',
  monthlyLimit: 10_000,
  actual: 12_000,
  forecast: 13_000,
  ...over,
})

describe('buildFindings — period sources', () => {
  it('names the largest mover in each direction, not every mover', () => {
    const found = buildFindings(
      input({
        total: 100_000,
        previous: new Map([
          ['AmazonRDS', 10_000],
          ['AmazonEC2', 30_000],
          ['AmazonS3', 20_000],
        ]),
        current: new Map([
          ['AmazonRDS', 40_000],
          ['AmazonEC2', 10_000],
          ['AmazonS3', 19_000],
        ]),
      }),
    )

    const drivers = found.filter((f) => f.code === 'driver')
    // One up, one down. /changes has both tables in full; a summary crowded by
    // one kind stops summarising the others.
    expect(drivers).toHaveLength(2)
    expect(drivers.map((d) => (d.code === 'driver' ? d.service : ''))).toEqual([
      'AmazonRDS',
      'AmazonEC2',
    ])
  })

  it('reports anomalies as one line, because /anomalies enumerates them', () => {
    const found = buildFindings(
      input({ total: 100_000, anomaliesInPeriod: [anomaly(), anomaly({ id: 'a2', impact: 3_000 })] }),
    )

    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ code: 'anomaly', count: 2, impact: 7_000 })
  })

  it('separates untagged cost from the total it is a share of', () => {
    const found = buildFindings(
      input({ total: 100_000, coverage: { totalCost: 100_000, fullyTaggedCost: 70_000 } }),
    )

    expect(found[0]).toMatchObject({ code: 'untagged', amount: 30_000, ratio: 0.3 })
  })

  it('treats a budget as monthly, because its limit is', () => {
    const found = buildFindings(input({ total: 600_000, days: 182, budgets: [budget()] }))

    expect(found[0]).toMatchObject({
      code: 'budget',
      basis: 'monthly',
      name: 'Platform',
      overBy: 2_000,
      breached: true,
      others: 0,
    })
  })

  /**
   * The defect rendering found and the mocks could not.
   *
   * Budgets were the only source able to emit one line per row, and the seeded
   * estate has six over or forecast over. The digest printed three of them as
   * separate findings immediately above a Budgets section listing all six — a
   * summary spending three of its lines saying the same thing about different
   * teams. The live account it was verified against has no budgets at all, so
   * nothing on real data would have shown it either.
   */
  it('names the worst overrun and counts the rest, rather than one line each', () => {
    const found = buildFindings(
      input({
        total: 600_000,
        days: 182,
        budgets: [
          budget({ id: 'b1', name: 'Platform', actual: 12_000, forecast: 12_000 }),
          budget({ id: 'b2', name: 'Data', actual: 18_000, forecast: 18_000 }),
          budget({ id: 'b3', name: 'Delivery', actual: 11_000, forecast: 11_000 }),
          // Under its limit on both measures, so it is not one of the others.
          budget({ id: 'b4', name: 'Search', actual: 500, forecast: 900 }),
        ],
      }),
    )

    expect(found.filter((f) => f.code === 'budget')).toHaveLength(1)
    expect(found[0]).toMatchObject({ code: 'budget', name: 'Data', overBy: 8_000, others: 2 })
  })

  it('reports a forecast breach that has not happened yet', () => {
    const found = buildFindings(
      input({
        total: 600_000,
        days: 182,
        budgets: [budget({ actual: 9_000, forecast: 13_000 })],
      }),
    )

    expect(found[0]).toMatchObject({ code: 'budget', overBy: 3_000, breached: false })
  })

  it('produces nothing at all when every optional input is absent', () => {
    // Named for what it does. It was called "is empty when nothing clears its
    // floor", which it never tested: every producer returns early on missing
    // input, so no value reached the filter. What it actually guards is that a
    // caller supplying only the required fields gets an empty list rather than
    // a crash — worth keeping, under its real name.
    expect(buildFindings(input({ total: 100_000 }))).toEqual([])
  })

  it('drops period and monthly sources alike when each is under its own floor', () => {
    // The floor test the one above was mistaken for. Every value here is
    // supplied and material-looking in isolation, and each is under 1% of the
    // total it is compared against: $1,000 period floor, $1,014.56 monthly.
    const found = buildFindings(
      input({
        total: 100_000,
        days: 30,
        anomaliesInPeriod: [anomaly({ impact: 500 })],
        coverage: { totalCost: 100_000, fullyTaggedCost: 99_500 },
        budgets: [budget({ monthlyLimit: 10_000, actual: 10_500, forecast: 10_500 })],
        optimization: { identifiedMonthly: 900, quickWinMonthly: 400 },
      }),
    )

    expect(found).toEqual([])
  })

  it('keeps those same sources once each clears its own floor', () => {
    // The mirror of the test above, changing only the amounts. Without this the
    // one above would pass if the producers were silently broken.
    const found = buildFindings(
      input({
        total: 100_000,
        days: 30,
        anomaliesInPeriod: [anomaly({ impact: 5_000 })],
        coverage: { totalCost: 100_000, fullyTaggedCost: 95_000 },
        budgets: [budget({ monthlyLimit: 10_000, actual: 15_000, forecast: 15_000 })],
        optimization: { identifiedMonthly: 9_000, quickWinMonthly: 4_000 },
      }),
    )

    expect(found.map((f) => f.code).sort()).toEqual([
      'anomaly',
      'budget',
      'optimization',
      'untagged',
    ])
  })
})

describe('buildFindings — cost per unit', () => {
  it('weights a per-unit change by the units it applied to', () => {
    // $0.40 → $0.45 across 1,000,000 orders is $50,000 of period money.
    const found = buildFindings(
      input({
        total: 1_000_000,
        unitCost: { label: 'order', unit: 'orders', current: 0.45, previous: 0.4, volume: 1_000_000 },
      }),
    )

    expect(found[0]).toMatchObject({ code: 'unit-cost', label: 'order', weight: 50_000 })
    expect(found[0]?.code === 'unit-cost' && found[0].change).toBeCloseTo(0.125)
  })

  it('says nothing without a previous figure to compare against', () => {
    const found = buildFindings(
      input({
        total: 1_000_000,
        unitCost: { label: 'order', unit: 'orders', current: 0.45, volume: 1_000_000 },
      }),
    )

    expect(found).toEqual([])
  })

  it('drops a per-unit move that is immaterial once multiplied out', () => {
    // A tenth of a cent across 1,000,000 orders is $1,000, under the $10,000
    // floor for this period. The raw per-unit delta looks tiny either way; the
    // point is that the comparison happens in money, not in cents per order.
    const found = buildFindings(
      input({
        total: 1_000_000,
        unitCost: { label: 'order', unit: 'orders', current: 0.401, previous: 0.4, volume: 1_000_000 },
      }),
    )

    expect(found).toEqual([])
  })
})

describe('buildFindings — a weight of zero is not a finding', () => {
  it('says nothing when the metric covered no units', () => {
    // Cost per order cannot have moved 12.5% across zero orders in any sense
    // that costs money. Reported by the Task 5 implementer against its own fix.
    const found = buildFindings(
      input({
        total: 0,
        unitCost: { label: 'order', unit: 'orders', current: 0.45, previous: 0.4, volume: 0 },
      }),
    )

    expect(found).toEqual([])
  })

  it('says nothing when the move rounds away to no money at all', () => {
    // A nanodollar per order across one order. The floor cannot catch this,
    // because an empty period has a floor of zero — which is the one case where
    // the finding would be the only thing on the page.
    const found = buildFindings(
      input({
        total: 0,
        unitCost: { label: 'order', unit: 'orders', current: 0.4 + 1e-9, previous: 0.4, volume: 1 },
      }),
    )

    expect(found).toEqual([])
  })
})
