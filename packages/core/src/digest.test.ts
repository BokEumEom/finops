import { describe, expect, it } from 'vitest'
import { buildDigest, type DigestInput } from './digest'
import { buildFindings } from './findings'
import type { Commitment, ExpiryGroup } from './commitment'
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
        unitCost: { label: 'Orders', unit: 'order', current: 0.44, previous: 0.42, volume: 10_000 },
      }),
    )

    expect(digest.unitCost?.change).toBeCloseTo(0.0476, 3)
  })

  it('omits the unit change when there is nothing to compare against', () => {
    const digest = buildDigest(input({ unitCost: { label: 'Orders', unit: 'order', current: 0.44, volume: 10_000 } }))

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

  it('is not quiet when a material anomaly landed, however small the spend change', () => {
    const digest = buildDigest(
      input({
        current: new Map([['Amazon S3', 1000]]),
        previous: new Map([['Amazon S3', 1000]]),
        anomalies: [anomaly()],
      }),
    )

    expect(digest.quiet).toBe(false)
  })

  /**
   * A deliberate change of behaviour, and the one worth stating.
   *
   * Any anomaly at all used to make a digest noisy. Account 571279452153 returns
   * seventeen in a default range whose combined impact is $112 against a $418
   * floor — the dashboard suppresses them and the digest would have led with
   * them. Seventeen items worth $6 each is how a report teaches people to stop
   * opening it. The anomalies are still listed under their own heading when
   * something else makes the period newsworthy; what they no longer do is
   * manufacture the news.
   */
  it('stays quiet for anomalies too small to be worth the interruption', () => {
    const digest = buildDigest(
      input({
        current: new Map([['Amazon S3', 100_000]]),
        previous: new Map([['Amazon S3', 100_000]]),
        anomalies: [anomaly({ impact: 6 })],
      }),
    )

    expect(digest.quiet).toBe(true)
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

const expiryGroup = (over: Partial<ExpiryGroup> = {}): ExpiryGroup => ({
  endDate: '2026-09-08',
  daysRemaining: 39,
  commitments: [] as readonly Commitment[],
  monthlyCommitment: 1_500,
  ...over,
})

/**
 * The digest and the dashboard reach one conclusion, because one function
 * reaches it.
 *
 * These are not tests of `buildFindings` — that suite is next door. They test
 * that the digest asks it, passes it everything it was given, and reports what
 * it answers rather than a second opinion.
 */
describe('buildDigest — the findings layer', () => {
  it('reports exactly what the Overview would report from the same numbers', () => {
    const shared = input({
      coverage: { totalCost: 10_000, fullyTaggedCost: 4000 },
      expiry: [expiryGroup()],
      optimization: { identifiedMonthly: 200, quickWinMonthly: 160 },
    })

    const digest = buildDigest(shared)

    // Independently assembled, the way the Overview assembles it: same total,
    // same window, same signals. If the digest ever computed its own floor or
    // its own ranking this would be the assertion that noticed.
    const overview = buildFindings({
      total: 10_000,
      previousTotal: 8500,
      days: 31,
      current: shared.current,
      ...(shared.previous ? { previous: shared.previous } : {}),
      anomaliesInPeriod: [],
      coverage: { totalCost: 10_000, fullyTaggedCost: 4000 },
      expiry: [expiryGroup()],
      budgets: [],
      optimization: { identifiedMonthly: 200, quickWinMonthly: 160 },
    })

    expect(digest.findings).toEqual(overview)
  })

  /**
   * The disagreement this closes, written as the case that used to fail.
   *
   * A 1.5% move is under the old 2% quiet threshold and over the 1% materiality
   * floor. Beside it, $1,500 a month of commitment cover expiring — a signal the
   * digest had no way to see at all. The dashboard called this week news; the
   * mailbox called it quiet. Both were confident.
   */
  it('is not quiet when the largest fact is one the digest could not previously see', () => {
    const digest = buildDigest(
      input({
        current: new Map([['Amazon S3', 10_150]]),
        previous: new Map([['Amazon S3', 10_000]]),
        expiry: [expiryGroup()],
      }),
    )

    expect(digest.quiet).toBe(false)
    expect(digest.findings.map((f) => f.code)).toContain('cliff')
  })

  it('says less than the dashboard rather than contradicting it when a signal is missing', () => {
    // Each extra signal is a separate API call that can fail on its own. A
    // digest assembled without the commitment report simply has no cliff to
    // report — it must not invent one, and it must still go out.
    const digest = buildDigest(
      input({
        current: new Map([['Amazon S3', 10_150]]),
        previous: new Map([['Amazon S3', 10_000]]),
      }),
    )

    expect(digest.findings.map((f) => f.code)).not.toContain('cliff')
    expect(digest.total).toBe(10_150)
  })

  /**
   * The cliff is a monthly rate and the spend move is a period total. Measuring
   * one against the other's scale is the sixfold error `FindingBasis` exists to
   * prevent, and the digest inherits the fix by inheriting the function.
   */
  it('ranks a monthly cliff against a monthly rate, not against the period total', () => {
    const digest = buildDigest(
      input({
        period: { start: '2026-01-01', end: '2026-07-01', label: '2026 H1' },
        comparison: { start: '2025-07-01', end: '2026-01-01', label: '2025 H2' },
        current: new Map([['Amazon S3', 600_000]]),
        previous: new Map([['Amazon S3', 600_000]]),
        // 0.25% of the period total, and 1.5% of the monthly rate.
        expiry: [expiryGroup({ monthlyCommitment: 1_500 })],
      }),
    )

    expect(digest.findings.map((f) => f.code)).toContain('cliff')
  })
})
