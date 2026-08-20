import { explainChange, type Contribution } from './change'
import type { Anomaly, Budget } from './provider/types'

/**
 * The report that goes to people who are not going to open a dashboard.
 *
 * Every screen in this project waits to be visited. Both practitioner accounts
 * this was checked against name scheduled reporting — not the dashboard — as
 * the thing that actually changed behaviour, because a cost tool competes for
 * attention with the work it is asking someone to interrupt.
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
  readonly unitCost?: Omit<DigestUnitCost, 'change'>
  /** How many movers to keep per direction. */
  readonly topN?: number
}

const DEFAULT_TOP_N = 3

/** A change small enough that reporting it would be noise. */
const QUIET_CHANGE = 0.02

/**
 * A mover must be at least this share of the period total to be named.
 *
 * A rank alone is not a filter: the top three movers of a flat week are still
 * the top three, and listing $66 against a $59,533 bill is how a digest teaches
 * people to skim past it. Share of the total rather than share of the movement,
 * because in a flat week the movement itself is small and every mover would
 * clear a share-of-movement bar.
 */
export const MOVER_FLOOR = 0.01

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

  const anomalies = input.anomalies
    .filter((a) => a.detectedOn >= input.period.start && a.detectedOn < input.period.end)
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

  const unitCost =
    input.unitCost === undefined
      ? undefined
      : {
          ...input.unitCost,
          ...(input.unitCost.previous !== undefined && input.unitCost.previous > 0
            ? { change: (input.unitCost.current - input.unitCost.previous) / input.unitCost.previous }
            : {}),
        }

  const spendMoved = change !== undefined && Math.abs(change) >= QUIET_CHANGE
  const unitMoved = unitCost?.change !== undefined && Math.abs(unitCost.change) >= QUIET_CHANGE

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
    quiet: !spendMoved && !unitMoved && anomalies.length === 0 && budgets.length === 0,
    // The end is exclusive, so a period is finished once today has reached it.
    periodComplete: input.period.end <= now.toISOString().slice(0, 10),
  }
}
