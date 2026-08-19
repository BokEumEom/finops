import { describe, expect, it } from 'vitest'
import { unitEconomics, type BusinessMetric } from './unit-economics'

const RANGE = { start: '2026-06-01', end: '2026-08-01' }

/** Two whole months of orders, one value per day, so coverage is complete. */
function daily(from: string, days: number, value: number) {
  const start = Date.parse(`${from}T00:00:00Z`)
  return Array.from({ length: days }, (_, i) => ({
    date: new Date(start + i * 86_400_000).toISOString().slice(0, 10),
    value,
  }))
}

const ORDERS: BusinessMetric = {
  id: 'orders',
  label: 'Orders',
  unit: 'order',
  aggregation: 'sum',
  points: [...daily('2026-06-01', 30, 1000), ...daily('2026-07-01', 31, 1000)],
}

const COST = [
  { period: '2026-06', cost: 30_000 },
  { period: '2026-07', cost: 46_500 },
]

describe('unitEconomics', () => {
  it('divides cost by the business volume that period produced', () => {
    const report = unitEconomics(COST, ORDERS, { grain: 'monthly', range: RANGE })

    // 30,000 / 30,000 orders = $1.00; 46,500 / 31,000 = $1.50.
    expect(report.periods[0]?.costPerUnit).toBeCloseTo(1)
    expect(report.periods[1]?.costPerUnit).toBeCloseTo(1.5)
  })

  it('reports the volume alongside the ratio, so the number is checkable', () => {
    const report = unitEconomics(COST, ORDERS, { grain: 'monthly', range: RANGE })

    expect(report.periods[0]?.volume).toBe(30_000)
    expect(report.periods[0]?.cost).toBe(30_000)
  })

  /**
   * The reason this metric exists.
   *
   * Absolute spend rose 55% between these months. Cost per order rose 50%. A
   * dashboard that only shows the first invites "we grew, of course it went up";
   * the second says growth does not account for it.
   */
  it('separates growth from inefficiency', () => {
    const report = unitEconomics(COST, ORDERS, { grain: 'monthly', range: RANGE })

    expect(report.periods[1]?.changeFromPrevious).toBeCloseTo(0.5)
  })

  it('leaves the first period without a comparison rather than inventing one', () => {
    const report = unitEconomics(COST, ORDERS, { grain: 'monthly', range: RANGE })

    expect(report.periods[0]?.changeFromPrevious).toBeUndefined()
  })

  /**
   * A stock, not a flow.
   *
   * Summing "active users" across the days of a month counts the same person
   * thirty times and produces a cost-per-user an order of magnitude too low. The
   * caller declares which it is; there is no way to infer it from the numbers.
   */
  it('averages a stock metric instead of summing it', () => {
    const users: BusinessMetric = {
      id: 'users',
      label: 'Active users',
      unit: 'user',
      aggregation: 'average',
      points: daily('2026-06-01', 30, 500),
    }

    const report = unitEconomics([{ period: '2026-06', cost: 1000 }], users, {
      grain: 'monthly',
      range: { start: '2026-06-01', end: '2026-07-01' },
    })

    expect(report.periods[0]?.volume).toBe(500)
    expect(report.periods[0]?.costPerUnit).toBeCloseTo(2)
  })

  /**
   * The failure mode that makes a unit-economics screen worse than none.
   *
   * Business metrics almost always lag cost — an orders export lands weekly, the
   * bill updates daily. A month with cost for 31 days and orders for 20 divides
   * a full month's spend by two-thirds of its volume and reports a 50% jump in
   * cost per order that did not happen. Nothing errors; the chart just lies.
   */
  it('marks a period partial when the metric does not cover it', () => {
    const short: BusinessMetric = {
      ...ORDERS,
      points: [...daily('2026-06-01', 30, 1000), ...daily('2026-07-01', 20, 1000)],
    }

    const report = unitEconomics(COST, short, { grain: 'monthly', range: RANGE })

    expect(report.periods[0]?.partial).toBe(false)
    expect(report.periods[1]?.partial).toBe(true)
    expect(report.periods[1]?.coveredDays).toBe(20)
    expect(report.periods[1]?.expectedDays).toBe(31)
  })

  it('excludes partial periods from the headline so the summary is not polluted', () => {
    const short: BusinessMetric = {
      ...ORDERS,
      points: [...daily('2026-06-01', 30, 1000), ...daily('2026-07-01', 20, 1000)],
    }

    const report = unitEconomics(COST, short, { grain: 'monthly', range: RANGE })

    expect(report.latestComplete?.period).toBe('2026-06')
  })

  it('reports no cost per unit at all when a period has no metric data', () => {
    const report = unitEconomics(
      [...COST, { period: '2026-08', cost: 5000 }],
      ORDERS,
      { grain: 'monthly', range: { start: '2026-06-01', end: '2026-09-01' } },
    )

    const august = report.periods.find((p) => p.period === '2026-08')
    expect(august?.costPerUnit).toBeUndefined()
    expect(august?.volume).toBe(0)
  })

  /** Zero orders is not "infinitely expensive per order"; it is unanswerable. */
  it('does not divide by zero volume', () => {
    const zero: BusinessMetric = {
      ...ORDERS,
      points: daily('2026-06-01', 30, 0),
    }

    const report = unitEconomics([{ period: '2026-06', cost: 1000 }], zero, {
      grain: 'monthly',
      range: { start: '2026-06-01', end: '2026-07-01' },
    })

    expect(report.periods[0]?.costPerUnit).toBeUndefined()
  })

  it('works at daily grain, where each period is one day', () => {
    const report = unitEconomics(
      [
        { period: '2026-06-01', cost: 100 },
        { period: '2026-06-02', cost: 300 },
      ],
      { ...ORDERS, points: daily('2026-06-01', 2, 100) },
      { grain: 'daily', range: { start: '2026-06-01', end: '2026-06-03' } },
    )

    expect(report.periods[0]?.costPerUnit).toBeCloseTo(1)
    expect(report.periods[1]?.costPerUnit).toBeCloseTo(3)
    expect(report.periods[1]?.partial).toBe(false)
  })

  /**
   * A month clipped by the requested range is not missing data.
   *
   * Asking for 15 June to 1 August means June has fifteen days in scope, and a
   * metric covering exactly those fifteen is complete. Comparing against the
   * calendar month would flag every range that does not start on the 1st.
   */
  it('expects only the days the range actually covers', () => {
    const report = unitEconomics(
      [{ period: '2026-06', cost: 15_000 }],
      { ...ORDERS, points: daily('2026-06-16', 15, 1000) },
      { grain: 'monthly', range: { start: '2026-06-16', end: '2026-07-01' } },
    )

    expect(report.periods[0]?.expectedDays).toBe(15)
    expect(report.periods[0]?.partial).toBe(false)
  })

  it('ignores metric points outside the requested range', () => {
    const report = unitEconomics(
      [{ period: '2026-06', cost: 30_000 }],
      { ...ORDERS, points: [...daily('2026-05-01', 31, 9999), ...daily('2026-06-01', 30, 1000)] },
      { grain: 'monthly', range: { start: '2026-06-01', end: '2026-07-01' } },
    )

    expect(report.periods[0]?.volume).toBe(30_000)
  })

  it('returns an empty report rather than throwing when there is no metric data', () => {
    const report = unitEconomics(COST, { ...ORDERS, points: [] }, { grain: 'monthly', range: RANGE })

    expect(report.latestComplete).toBeUndefined()
    expect(report.periods.every((p) => p.costPerUnit === undefined)).toBe(true)
  })
})
