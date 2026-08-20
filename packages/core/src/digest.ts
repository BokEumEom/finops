import { explainChange, type Contribution } from './change'
import { daysUntil, type ExpiryGroup } from './commitment'
import { buildFindings, type Finding } from './findings'
import { MOVER_FLOOR } from './materiality'
import type { Anomaly, Budget } from './provider/types'

/**
 * The report that goes to people who are not going to open a dashboard.
 *
 * Every screen in this project waits to be visited. Both practitioner accounts
 * this was checked against name scheduled reporting — not the dashboard — as
 * the thing that actually changed behaviour, because a cost tool competes for
 * attention with the work it is asking someone to interrupt.
 *
 * **What counts as newsworthy is not decided here.** `buildFindings` decides it,
 * for this and for the Overview, so the dashboard and the message cannot reach
 * opposite conclusions about the same week. What is decided here is the
 * inventory underneath — which movers, which anomalies, which budgets — because
 * a report that only interprets gives a reader nothing to check it against.
 *
 * **This needs no stored state, and that is a design decision rather than an
 * omission.** A digest for a named period is a pure function of that period and
 * the data: re-running it produces the same report, so there is nothing to
 * remember. The schedule is the state — "once a week" is the scheduler's job,
 * and each anomaly falls in exactly one week, so a weekly run reports each one
 * exactly once without any notion of "already sent". Duplicate delivery, if a
 * scheduler fires twice, is a nuisance rather than a correctness failure; a
 * database to prevent it would cost more than it saves.
 *
 * @see https://techblog.woowahan.com/22855/
 */

export interface DigestPeriod {
  readonly start: string
  /** Exclusive, like every other range here. */
  readonly end: string
  readonly label: string
}

export interface DigestMover {
  readonly key: string
  readonly current: number
  readonly previous: number
  readonly change: number
  /** Share of the total movement, not of the total cost. */
  readonly shareOfChange: number
}

export interface DigestAnomaly {
  readonly id: string
  readonly detectedOn: string
  readonly accountName: string
  readonly serviceName: string
  readonly impact: number
  readonly cause: string
}

export interface DigestBudget {
  readonly id: string
  readonly name: string
  readonly monthlyLimit: number
  readonly actual: number
  readonly forecast: number
  /** True when the limit has already been passed, not merely forecast to be. */
  readonly breached: boolean
}

export interface DigestUnitCost {
  readonly label: string
  readonly unit: string
  readonly current: number
  readonly previous?: number
  readonly change?: number
}

export interface DigestUnitCostInput extends Omit<DigestUnitCost, 'change'> {
  /**
   * Units in the period. Not rendered — it is what turns a per-unit move into
   * money, so the findings list can rank it against a budget overrun. A metric
   * that moved a tenth of a cent across four orders is arithmetic, not news.
   */
  readonly volume: number
}

export interface Digest {
  readonly period: DigestPeriod
  readonly comparison?: DigestPeriod
  readonly currency: string
  readonly total: number
  readonly previousTotal?: number
  readonly absoluteChange?: number
  /** Ratio against the previous period. Undefined when there is nothing to divide by. */
  readonly change?: number
  readonly increases: readonly DigestMover[]
  readonly decreases: readonly DigestMover[]
  readonly anomalies: readonly DigestAnomaly[]
  readonly budgets: readonly DigestBudget[]
  readonly unitCost?: DigestUnitCost
  /**
   * What stands out, as the Overview computes it.
   *
   * The sections above and below this are an inventory: every mover, every
   * anomaly, every budget. This is the reading of them, and it is the same
   * reading the dashboard prints — same floor, same ranking, same eight
   * sources — because two surfaces that interpret one account independently
   * will eventually interpret it differently, and the reader has no way to tell
   * which one is wrong.
   */
  readonly findings: readonly Finding[]
  /**
   * Nothing in this digest needs anyone to do anything.
   *
   * Worth stating rather than dressing a flat week up as news. A report that
   * always looks alarming gets filtered, and then the week that matters is
   * filtered with it.
   */
  readonly quiet: boolean
  /** False when the period has not finished, which makes every comparison unsafe. */
  readonly periodComplete: boolean
}

export interface DigestInput {
  readonly period: DigestPeriod
  readonly comparison?: DigestPeriod
  readonly currency: string
  /** Cost by service (or whatever dimension the caller chose) for the period. */
  readonly current: ReadonlyMap<string, number>
  readonly previous?: ReadonlyMap<string, number>
  readonly anomalies: readonly Anomaly[]
  readonly budgets: readonly Budget[]
  readonly unitCost?: DigestUnitCostInput
  /**
   * Tag coverage over the period, when the caller reads it.
   *
   * These three are the signals the Overview has and the digest never did —
   * which is precisely how the two could disagree about whether a week was
   * quiet. Each is optional because each is a separate call that may fail on
   * its own, and losing one signal must not lose the report.
   */
  readonly coverage?: { readonly totalCost: number; readonly fullyTaggedCost: number }
  /** Expiry groups, soonest first, as `groupByExpiry` returns them. */
  readonly expiry?: readonly ExpiryGroup[]
  readonly optimization?: {
    readonly identifiedMonthly: number
    readonly quickWinMonthly: number
  }
  /** How many movers to keep per direction. */
  readonly topN?: number
}

const DEFAULT_TOP_N = 3

/** Movements large enough to be worth a line. */
function material(contributions: readonly Contribution[], total: number): readonly Contribution[] {
  if (total <= 0) return contributions
  return contributions.filter((c) => Math.abs(c.change) / total >= MOVER_FLOOR)
}

function toMover(contribution: Contribution): DigestMover {
  return {
    key: contribution.key,
    current: contribution.current,
    previous: contribution.previous,
    change: contribution.change,
    shareOfChange: contribution.shareOfChange,
  }
}

export function buildDigest(input: DigestInput, now: Date = new Date()): Digest {
  const topN = input.topN ?? DEFAULT_TOP_N
  const total = [...input.current.values()].reduce((sum, v) => sum + v, 0)

  const breakdown =
    input.previous !== undefined
      ? explainChange(input.previous, input.current, {
          ...(input.comparison ? { previousPeriod: input.comparison.label } : {}),
          currentPeriod: input.period.label,
        })
      : undefined

  const previousTotal = breakdown?.previousTotal
  const absoluteChange = breakdown?.absoluteChange

  // A previous total of zero is not "up infinity percent". The absolute figure
  // is the one somebody can act on, and it is reported either way.
  const change =
    previousTotal !== undefined && previousTotal > 0 && absoluteChange !== undefined
      ? absoluteChange / previousTotal
      : undefined

  const anomaliesInPeriod = input.anomalies.filter(
    (a) => a.detectedOn >= input.period.start && a.detectedOn < input.period.end,
  )

  const anomalies = anomaliesInPeriod
    .slice()
    .sort((a, b) => b.impact - a.impact)
    .map(
      (a): DigestAnomaly => ({
        id: a.id,
        detectedOn: a.detectedOn,
        accountName: a.accountName,
        serviceName: a.serviceName,
        impact: a.impact,
        cause: a.cause,
      }),
    )

  const budgets = input.budgets
    .filter((b) => b.actual > b.monthlyLimit || b.forecast > b.monthlyLimit)
    .sort((a, b) => b.forecast / b.monthlyLimit - a.forecast / a.monthlyLimit)
    .map(
      (b): DigestBudget => ({
        id: b.id,
        name: b.name,
        monthlyLimit: b.monthlyLimit,
        actual: b.actual,
        forecast: b.forecast,
        breached: b.actual > b.monthlyLimit,
      }),
    )

  // `volume` is dropped rather than spread through: it exists to weigh the unit
  // finding against the others, and a number nothing renders does not belong in
  // the payload a webhook receives.
  const unitCost: DigestUnitCost | undefined =
    input.unitCost === undefined
      ? undefined
      : {
          label: input.unitCost.label,
          unit: input.unitCost.unit,
          current: input.unitCost.current,
          ...(input.unitCost.previous !== undefined ? { previous: input.unitCost.previous } : {}),
          ...(input.unitCost.previous !== undefined && input.unitCost.previous > 0
            ? { change: (input.unitCost.current - input.unitCost.previous) / input.unitCost.previous }
            : {}),
        }

  /**
   * The same reading the dashboard prints, from the same function.
   *
   * This used to be a pair of local predicates — a 2% spend move, a 2% unit move
   * — and the Overview used a 1% money floor across eight sources. Both were
   * defensible and they answered the same question differently: a 1.5% move
   * beside a large expiry cliff was news on the screen and silence in the
   * mailbox. Whichever threshold is right, there can only be one of it.
   *
   * The signals the caller could not supply simply produce no finding, so a
   * digest assembled without tag coverage says less than the dashboard rather
   * than contradicting it.
   */
  const findings = buildFindings({
    total,
    ...(previousTotal !== undefined ? { previousTotal } : {}),
    // Elapsed days of the window itself. The period is half-open, so this is its
    // exact length — not the number of buckets that came back, which drops the
    // days that happened to carry no charge.
    days: daysUntil(input.period.end, input.period.start),
    current: input.current,
    ...(input.previous !== undefined ? { previous: input.previous } : {}),
    anomaliesInPeriod,
    ...(input.coverage ? { coverage: input.coverage } : {}),
    ...(input.expiry ? { expiry: input.expiry } : {}),
    budgets: input.budgets,
    ...(input.optimization ? { optimization: input.optimization } : {}),
    ...(input.unitCost ? { unitCost: input.unitCost } : {}),
  })

  return {
    period: input.period,
    ...(input.comparison ? { comparison: input.comparison } : {}),
    currency: input.currency,
    total,
    ...(previousTotal !== undefined ? { previousTotal } : {}),
    ...(absoluteChange !== undefined ? { absoluteChange } : {}),
    ...(change !== undefined ? { change } : {}),
    increases: material(breakdown?.increases ?? [], total).slice(0, topN).map(toMover),
    decreases: material(breakdown?.decreases ?? [], total).slice(0, topN).map(toMover),
    anomalies,
    budgets,
    ...(unitCost ? { unitCost } : {}),
    findings,
    quiet: findings.length === 0,
    // The end is exclusive, so a period is finished once today has reached it.
    periodComplete: input.period.end <= now.toISOString().slice(0, 10),
  }
}
