import { describe, expect, it } from 'vitest'
import {
  averageRatio,
  expiryImpact,
  commitmentState,
  daysUntil,
  groupByExpiry,
  monthlyRate,
  nonRenewalImpact,
  recentMonthlyRates,
  summarizeLoss,
  type Commitment,
  type CommitmentPeriod,
} from './commitment'

const TODAY = '2026-08-13'

function commitment(overrides: Partial<Commitment> & Pick<Commitment, 'id' | 'endDate'>): Commitment {
  return {
    type: 'Compute Savings Plan',
    category: 'Spend',
    scope: 'Fargate / EC2 / Lambda',
    paymentOption: 'NoUpfront',
    monthlyCommitment: 1106,
    startDate: '2025-09-08',
    ...overrides,
  }
}

describe('commitmentState', () => {
  it('derives state from dates rather than trusting a reported field', () => {
    expect(commitmentState(commitment({ id: 'a', endDate: '2027-01-01' }), TODAY)).toBe('active')
    expect(commitmentState(commitment({ id: 'b', endDate: '2026-09-08' }), TODAY)).toBe('expiring')
    expect(commitmentState(commitment({ id: 'c', endDate: '2026-08-01' }), TODAY)).toBe('expired')
    expect(
      commitmentState(
        commitment({ id: 'd', endDate: '2027-01-01', startDate: '2026-12-01' }),
        TODAY,
      ),
    ).toBe('queued')
  })

  it('treats the end date as exclusive', () => {
    // A commitment ending today provides no cover tomorrow. Calling it active
    // on its last day is how a renewal gets missed by exactly one day.
    expect(commitmentState(commitment({ id: 'e', endDate: TODAY }), TODAY)).toBe('expired')
    expect(daysUntil(TODAY, TODAY)).toBe(0)
  })
})

describe('groupByExpiry', () => {
  // The real exposure in account 571279452153: four commitments, one day.
  const fleet = [
    commitment({ id: 'sp', endDate: '2026-09-08', monthlyCommitment: 1106 }),
    commitment({ id: 'ri-1', endDate: '2026-09-08', monthlyCommitment: 381, type: 'RDS RI' }),
    commitment({ id: 'ri-2', endDate: '2026-09-08', monthlyCommitment: 30, type: 'RDS RI' }),
    commitment({ id: 'ri-3', endDate: '2026-09-08', monthlyCommitment: 41, type: 'RDS RI' }),
    commitment({ id: 'ri-4', endDate: '2027-07-21', monthlyCommitment: 41, type: 'RDS RI' }),
  ]

  it('surfaces a cliff that a size-sorted list would hide', () => {
    const groups = groupByExpiry(fleet, TODAY)

    expect(groups).toHaveLength(1)
    expect(groups[0]?.endDate).toBe('2026-09-08')
    expect(groups[0]?.commitments).toHaveLength(4)
    // $1,558/month landing on one day — the number nobody sees per-commitment.
    expect(groups[0]?.monthlyCommitment).toBe(1558)
    expect(groups[0]?.daysRemaining).toBe(26)
  })

  it('excludes what has already expired and what is far away', () => {
    expect(groupByExpiry(fleet, TODAY).flatMap((g) => g.commitments.map((c) => c.id))).not.toContain(
      'ri-4',
    )
    expect(groupByExpiry([commitment({ id: 'gone', endDate: '2026-01-01' })], TODAY)).toEqual([])
  })

  it('orders by date, so the nearest cliff reads first', () => {
    const groups = groupByExpiry(
      [
        commitment({ id: 'later', endDate: '2026-09-08' }),
        commitment({ id: 'sooner', endDate: '2026-08-20' }),
      ],
      TODAY,
      60,
    )
    expect(groups.map((g) => g.endDate)).toEqual(['2026-08-20', '2026-09-08'])
  })
})

describe('nonRenewalImpact', () => {
  it('is the discount that stops, not the commitment that stops being paid', () => {
    // Letting a $1,106/month plan lapse does not add $1,106 to the bill: the
    // workload reverts to on-demand, so the increase is the discount lost.
    // Reporting the commitment amount overstates it by roughly the inverse of
    // the discount rate, and an overstated number stops being trusted.
    expect(nonRenewalImpact(318, 0)).toBe(318)
  })

  it('nets off commitment that was already being wasted', () => {
    // Unused commitment is money already gone, and it stops being paid too.
    expect(nonRenewalImpact(318, 100)).toBe(218)
  })

  it('never reports a negative impact', () => {
    expect(nonRenewalImpact(50, 200)).toBe(0)
  })
})

describe('expiryImpact', () => {
  const expiring = [
    commitment({ id: 'sp', endDate: '2026-09-08', monthlyCommitment: 1106 }),
    commitment({ id: 'ri-1', endDate: '2026-09-08', monthlyCommitment: 381 }),
    commitment({ id: 'ri-2', endDate: '2026-09-08', monthlyCommitment: 41 }),
  ]
  const portfolio = [
    ...expiring,
    commitment({ id: 'sp-2', endDate: '2027-03-18', monthlyCommitment: 742 }),
    commitment({ id: 'ri-3', endDate: '2027-07-24', monthlyCommitment: 168 }),
  ]

  it('attributes savings proportionally rather than charging the whole portfolio', () => {
    // The first version passed the portfolio's entire monthly savings and
    // reported an impact sixteen times too large — confidently, with no test
    // failing. Expiring commitments are $1,528 of a $2,438 book.
    const impact = expiryImpact(expiring, portfolio, 1000, 0)

    expect(impact.share).toBeCloseTo(1528 / 2438, 4)
    expect(impact.monthlyIncrease).toBeCloseTo(1000 * (1528 / 2438), 2)
    expect(impact.monthlyIncrease).toBeLessThan(1000)
  })

  it('marks the figure as an estimate, because it is', () => {
    // Cost Explorer reports savings for the portfolio, not per commitment, so
    // apportioning by size assumes a uniform discount rate across the book.
    expect(expiryImpact(expiring, portfolio, 1000, 0).estimated).toBe(true)
  })

  it('is zero when nothing is expiring', () => {
    expect(expiryImpact([], portfolio, 1000, 0).monthlyIncrease).toBe(0)
  })

  it('survives an empty portfolio without dividing by zero', () => {
    const impact = expiryImpact([], [], 1000, 0)
    expect(impact.share).toBe(0)
    expect(Number.isFinite(impact.monthlyIncrease)).toBe(true)
  })
})

describe('monthlyRate', () => {
  it('is stable across window lengths', () => {
    // The bug: dividing a total by the number of *periods* in view. A 30-day
    // range at monthly grain has one or two partial buckets, so the same
    // portfolio reported $643/month on the page and $9,637/month over MCP.
    // A rate per elapsed day cannot do that.
    const perDay = 100
    for (const days of [7, 30, 90, 365]) {
      expect(monthlyRate(perDay * days, days)).toBeCloseTo(perDay * 30.436875, 6)
    }
  })

  it('returns zero for an empty window instead of dividing by it', () => {
    expect(monthlyRate(500, 0)).toBe(0)
  })
})

describe('recentMonthlyRates', () => {
  const p = (period: string, savings: number, unused: number): CommitmentPeriod => ({
    period,
    savings,
    unusedCommitment: unused,
    uncoveredOnDemand: 0,
    committedAmount: 0,
    coveredAmount: 0,
  })

  it('follows the current rate rather than the window average', () => {
    // Real shape from account 571279452153: savings ramped from $90 to $318 a
    // month while unused commitment fell to zero. Averaging the whole window
    // reported a fifth of the real exposure — a number about a company that no
    // longer exists.
    const year = [
      p('2025-09', 20, 150),
      p('2025-10', 30, 160),
      p('2026-03', 90, 179),
      p('2026-04', 134, 135),
      p('2026-05', 233, 66),
      p('2026-06', 308, 0),
      p('2026-07', 318, 0),
      p('2026-08', 162, 1), // partial: the range ends mid-month
    ]

    const rates = recentMonthlyRates(year, { excludeLast: true })

    // The last bucket is dropped and the three before it averaged.
    expect(rates.savings).toBeCloseTo((233 + 308 + 318) / 3, 4)
    expect(rates.unusedCommitment).toBeCloseTo((66 + 0 + 0) / 3, 4)

    const windowAverage = year.reduce((sum, x) => sum + x.savings, 0) / year.length
    expect(rates.savings).toBeGreaterThan(windowAverage * 1.5)
  })

  it('drops a partial final period when the caller says there is one', () => {
    const series = [p('2026-06', 300, 0), p('2026-07', 300, 0), p('2026-08', 30, 0)]
    expect(recentMonthlyRates(series, { months: 2, excludeLast: true }).savings).toBe(300)
  })

  it('keeps a complete final period', () => {
    // A range ending on the 1st has a complete final month. Dropping it there
    // discards the most relevant data point and understates the exposure again,
    // in the opposite direction from the bug it was meant to fix.
    const series = [p('2026-05', 233, 0), p('2026-06', 308, 0), p('2026-07', 318, 0)]
    const kept = recentMonthlyRates(series, { excludeLast: false })

    expect(kept.savings).toBeCloseTo((233 + 308 + 318) / 3, 4)
    expect(kept.savings).toBeGreaterThan(recentMonthlyRates(series, { excludeLast: true }).savings)
  })

  it('keeps the only period rather than returning nothing', () => {
    expect(recentMonthlyRates([p('2026-07', 318, 0)], { excludeLast: true }).savings).toBe(318)
  })

  it('returns zero for an empty series instead of dividing by it', () => {
    expect(recentMonthlyRates([])).toEqual({ savings: 0, unusedCommitment: 0 })
  })
})

describe('summarizeLoss', () => {
  const period = (overrides: Partial<CommitmentPeriod>): CommitmentPeriod => ({
    period: '2026-07',
    unusedCommitment: 0,
    uncoveredOnDemand: 0,
    savings: 0,
    committedAmount: 0,
    coveredAmount: 0,
    ...overrides,
  })

  it('names the posture, because the two losses call for opposite actions', () => {
    expect(summarizeLoss([period({ unusedCommitment: 200, uncoveredOnDemand: 10 })]).posture).toBe(
      'over-committed',
    )
    expect(summarizeLoss([period({ unusedCommitment: 10, uncoveredOnDemand: 806 })]).posture).toBe(
      'under-committed',
    )
    expect(summarizeLoss([period({ unusedCommitment: 100, uncoveredOnDemand: 105 })]).posture).toBe(
      'balanced',
    )
  })

  it('never nets the two losses against each other', () => {
    // A single "commitment efficiency" number would point in no direction: you
    // can be simultaneously paying for cover you do not use and running
    // uncovered elsewhere. The reference estate did exactly that.
    const summary = summarizeLoss([
      period({ unusedCommitment: 981, uncoveredOnDemand: 806, savings: 3800 }),
    ])
    expect(summary.unusedCommitment).toBe(981)
    expect(summary.uncoveredOnDemand).toBe(806)
  })

  it('accumulates across periods', () => {
    const summary = summarizeLoss([
      period({ unusedCommitment: 135, savings: 300 }),
      period({ unusedCommitment: 201, savings: 318 }),
    ])
    expect(summary.unusedCommitment).toBe(336)
    expect(summary.savings).toBe(618)
  })
})

describe('averageRatio', () => {
  it('ignores periods where the question did not apply', () => {
    // A month with nothing eligible has undefined coverage, not 0% coverage.
    // Averaging it as zero drags the figure down and invents a problem.
    const blank = { unusedCommitment: 0, uncoveredOnDemand: 0, savings: 0, committedAmount: 0, coveredAmount: 0 }
    const periods: CommitmentPeriod[] = [
      { period: '1', coverage: 0.95, ...blank },
      { period: '2', ...blank },
      { period: '3', coverage: 0.64, ...blank },
    ]
    expect(averageRatio(periods, (p) => p.coverage)).toBeCloseTo(0.795, 5)
  })

  it('returns undefined rather than zero when nothing applied', () => {
    expect(
      averageRatio(
        [
          {
            period: '1',
            unusedCommitment: 0,
            uncoveredOnDemand: 0,
            savings: 0,
            committedAmount: 0,
            coveredAmount: 0,
          },
        ],
        (p) => p.coverage,
      ),
    ).toBeUndefined()
  })
})
