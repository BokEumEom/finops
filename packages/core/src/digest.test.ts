import { describe, expect, it } from 'vitest'
import { buildDigest, type DigestInput } from './digest'
import type { Anomaly, Budget } from './provider/types'

const PERIOD = { start: '2026-07-01', end: '2026-08-01', label: '2026-07' }
const COMPARISON = { start: '2026-06-01', end: '2026-07-01', label: '2026-06' }

const anomaly = (over: Partial<Anomaly> = {}): Anomaly => ({
  id: 'a1',
  detectedOn: '2026-07-14',
  startDate: '2026-07-13',
  endDate: '2026-07-15',
  accountName: 'acme-prod',
  serviceName: 'Amazon RDS',
  impact: 1200,
  baseline: 400,
  cause: 'Unpartitioned table scan',
  ...over,
})

const budget = (over: Partial<Budget> = {}): Budget => ({
  id: 'b1',
  name: 'Platform monthly',
  scope: 'team',
  scopeValue: 'platform',
  monthlyLimit: 10_000,
  actual: 4000,
  forecast: 6000,
  ...over,
})

function input(over: Partial<DigestInput> = {}): DigestInput {
  return {
    period: PERIOD,
    comparison: COMPARISON,
    currency: 'USD',
    current: new Map([
      ['Amazon RDS', 6000],
      ['Amazon EC2', 3000],
      ['Amazon S3', 1000],
    ]),
    previous: new Map([
      ['Amazon RDS', 4000],
      ['Amazon EC2', 3500],
      ['Amazon S3', 1000],
    ]),
    anomalies: [],
    budgets: [],
    ...over,
  }
}

describe('buildDigest', () => {
  it('reports the period total and its change', () => {
    const digest = buildDigest(input())

    expect(digest.total).toBe(10_000)
    expect(digest.previousTotal).toBe(8500)
    expect(digest.absoluteChange).toBe(1500)
    expect(digest.change).toBeCloseTo(1500 / 8500)
  })

  it('ranks the increases that caused it, with amounts', () => {
    const digest = buildDigest(input())

    expect(digest.increases[0]?.key).toBe('Amazon RDS')
    expect(digest.increases[0]?.change).toBe(2000)
  })

  it('reports decreases too, because a decommission moved the bill as much', () => {
    const digest = buildDigest(input())

    expect(digest.decreases[0]?.key).toBe('Amazon EC2')
    expect(digest.decreases[0]?.change).toBe(-500)
  })

  it('keeps only the top movers, so the message stays readable', () => {
    const many = new Map(Array.from({ length: 20 }, (_, i) => [`svc-${i}`, 100 + i]))
    const digest = buildDigest(input({ current: many, previous: new Map(), topN: 3 }))

    expect(digest.increases).toHaveLength(3)
  })

  /**
   * A mover worth naming is one worth acting on.
   *
   * The seeded estate's quietest week moves $86 on $59,533, and the top three
   * movers behind it are $66, $57 and $41. Listing them is technically accurate
   * and is how a digest teaches its readers to skim past it — the floor is a
   * share of the period total, not a rank.
   */
  it('drops movers too small to matter against the period total', () => {
    const digest = buildDigest(
      input({
        current: new Map([['A', 10_000], ['B', 66]]),
        previous: new Map([['A', 10_000], ['B', 0]]),
      }),
    )

    expect(digest.increases).toHaveLength(0)
  })

  it('keeps a material mover even when the total barely moved', () => {
    // Offsetting movements: the bill is flat and two services changed hands.
    const digest = buildDigest(
      input({
        current: new Map([['A', 2000], ['B', 8000]]),
        previous: new Map([['A', 8000], ['B', 2000]]),
      }),
    )

    expect(digest.increases.map((m) => m.key)).toEqual(['B'])
    expect(digest.decreases.map((m) => m.key)).toEqual(['A'])
  })

  it('leaves the comparison out rather than inventing one', () => {
    const digest = buildDigest(input({ previous: undefined, comparison: undefined }))

    expect(digest.change).toBeUndefined()
    expect(digest.previousTotal).toBeUndefined()
    expect(digest.increases).toHaveLength(0)
  })

  it('does not divide by a zero previous total', () => {
    const digest = buildDigest(input({ previous: new Map() }))

    expect(digest.change).toBeUndefined()
    expect(digest.absoluteChange).toBe(10_000)
  })

  it('carries only anomalies detected inside the period', () => {
    const digest = buildDigest(
      input({
        anomalies: [
          anomaly({ id: 'in', detectedOn: '2026-07-14' }),
          anomaly({ id: 'before', detectedOn: '2026-06-20' }),
          anomaly({ id: 'after', detectedOn: '2026-08-02' }),
        ],
      }),
    )

    expect(digest.anomalies.map((a) => a.id)).toEqual(['in'])
  })

  /**
   * The period bounds the set, which is what lets this run without any stored
   * "already notified" state: a weekly job asking for last week reports each
   * anomaly exactly once, because each one falls in exactly one week.
   */
  it('ranks anomalies by impact', () => {
    const digest = buildDigest(
      input({
        anomalies: [
          anomaly({ id: 'small', impact: 100 }),
          anomaly({ id: 'big', impact: 9000 }),
        ],
      }),
    )

    expect(digest.anomalies.map((a) => a.id)).toEqual(['big', 'small'])
  })

  it('reports only budgets that are breached or forecast to breach', () => {
    const digest = buildDigest(
      input({
        budgets: [
          budget({ id: 'fine', actual: 1000, forecast: 2000, monthlyLimit: 10_000 }),
          budget({ id: 'over', actual: 12_000, forecast: 12_000, monthlyLimit: 10_000 }),
          budget({ id: 'forecast', actual: 6000, forecast: 11_000, monthlyLimit: 10_000 }),
        ],
      }),
    )

    expect(digest.budgets.map((b) => b.id).sort()).toEqual(['forecast', 'over'])
  })

  it('marks a budget already over versus one only forecast to go over', () => {
    const digest = buildDigest(
      input({
        budgets: [budget({ id: 'over', actual: 12_000, monthlyLimit: 10_000, forecast: 12_000 })],
      }),
    )

    expect(digest.budgets[0]?.breached).toBe(true)
  })

  /**
   * The framing that changes what happens next.
   *
   * "Spend rose 17.6%" invites "we grew". "Cost per order rose 4.8%" does not —
   * it is a statement about efficiency that growth does not explain, and it is
   * the one practitioners report actually moves engineers.
   */
  it('carries the unit cost change when one is available', () => {
    const digest = buildDigest(
      input({
        unitCost: { label: 'Orders', unit: 'order', current: 0.44, previous: 0.42 },
      }),
    )

    expect(digest.unitCost?.change).toBeCloseTo(0.0476, 3)
  })

  it('omits the unit change when there is nothing to compare against', () => {
    const digest = buildDigest(input({ unitCost: { label: 'Orders', unit: 'order', current: 0.44 } }))

    expect(digest.unitCost?.change).toBeUndefined()
  })

  /**
   * A digest that always looks alarming trains people to ignore it. "Nothing
   * needs attention" is a finding, and saying it is what buys the credibility to
   * be believed on the week something does.
   */
  it('says plainly when nothing needs attention', () => {
    const digest = buildDigest(
      input({
        current: new Map([['Amazon S3', 1000]]),
        previous: new Map([['Amazon S3', 1000]]),
      }),
    )

    expect(digest.quiet).toBe(true)
  })

  it('is not quiet when an anomaly landed, however small the spend change', () => {
    const digest = buildDigest(
      input({
        current: new Map([['Amazon S3', 1000]]),
        previous: new Map([['Amazon S3', 1000]]),
        anomalies: [anomaly()],
      }),
    )

    expect(digest.quiet).toBe(false)
  })

  it('is not quiet when a budget is forecast to breach', () => {
    const digest = buildDigest(
      input({
        current: new Map([['Amazon S3', 1000]]),
        previous: new Map([['Amazon S3', 1000]]),
        budgets: [budget({ forecast: 20_000, monthlyLimit: 10_000 })],
      }),
    )

    expect(digest.quiet).toBe(false)
  })

  /**
   * A period that has not finished cannot be compared with one that has.
   *
   * The change page shipped this bug once already: a default range ending today
   * headlined a 46.9% collapse against a month that was eighteen days old.
   */
  it('flags a period that has not finished yet', () => {
    const digest = buildDigest(
      input({ period: { start: '2026-08-01', end: '2026-09-01', label: '2026-08' } }, ),
      new Date('2026-08-19T00:00:00Z'),
    )

    expect(digest.periodComplete).toBe(false)
  })

  it('treats a period that has ended as complete', () => {
    const digest = buildDigest(input(), new Date('2026-08-19T00:00:00Z'))

    expect(digest.periodComplete).toBe(true)
  })
})
