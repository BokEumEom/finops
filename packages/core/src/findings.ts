import { monthlyRate } from './commitment'
import { explainChange } from './change'
import { MOVER_FLOOR } from './materiality'
import type { Anomaly, Budget } from './provider/types'
import type { ExpiryGroup } from './commitment'

/**
 * What the Overview noticed, as facts rather than sentences.
 *
 * Every number on that page has to be interpreted by whoever is reading it. The
 * page reports that spend moved, and separately ranks services, and separately
 * lists movers — but nothing says "spend is up 12% and half of it is RDS". The
 * digest says exactly that, to people who never open the dashboard; the people
 * who do open it were getting less.
 *
 * This sits *above* `buildDigest` rather than inside it. Aggregation and
 * selection are different jobs, and the Overview has signals the digest did not
 * — an expiry cliff, tag coverage, workload savings. **`buildDigest` now calls
 * this**, which is what the layer was for: one floor, one ranking, one answer to
 * "does this week need attention", printed on the screen and posted to the
 * webhook by the same code. Neither caller may substitute its own.
 *
 * **Nothing here returns a string.** Core returns a code and numbers, the
 * dictionary renders the language. Returning prose has put English on a Korean
 * page twice in this project.
 */

/**
 * Derived from the union rather than written twice.
 *
 * A hand-maintained list beside the union agrees on the day it is written and
 * has nothing enforcing it afterwards: a ninth arm would carry a discriminant
 * this type does not contain, silently. The dictionary is keyed off this, so
 * the drift would end as a finding with no sentence.
 */
export type FindingCode = Finding['code']

/**
 * Which total this finding's weight is comparable against.
 *
 * Some sources are period totals and some are monthly rates. Measuring a
 * monthly rate against one per cent of a six-month total understates it
 * sixfold, which is an error this project has already made twice — a monthly
 * rate divided by period count, and an impact averaged over its window. Both
 * were arithmetically defensible and both were confidently wrong.
 */
export type FindingBasis = 'period' | 'monthly'

interface Weighted {
  /** Always currency, always positive. The one scale every kind ranks on. */
  readonly weight: number
  readonly basis: FindingBasis
}

export type Finding =
  | (Weighted & { readonly code: 'spend-moved'; readonly change: number; readonly absolute: number })
  | (Weighted & {
      readonly code: 'driver'
      readonly service: string
      readonly shareOfChange: number
      readonly change: number
    })
  | (Weighted & { readonly code: 'anomaly'; readonly count: number; readonly impact: number })
  | (Weighted & {
      readonly code: 'cliff'
      readonly endDate: string
      readonly count: number
      readonly monthlyAmount: number
    })
  // `untagged`, not `unallocated`. Cost with no tag and cost tagged with a value
  // the org chart does not know are different gaps needing opposite fixes — tag
  // a resource, versus update a mapping — and the seeded estate has $189,403 of
  // the first against $548,237 of the second. One bucket for both says neither.
  | (Weighted & { readonly code: 'untagged'; readonly ratio: number; readonly amount: number })
  | (Weighted & {
      readonly code: 'budget'
      readonly name: string
      readonly overBy: number
      readonly breached: boolean
      /** How many other budgets are also over or forecast over. */
      readonly others: number
    })
  | (Weighted & {
      readonly code: 'optimization'
      readonly amount: number
      readonly quickWinAmount: number
    })
  | (Weighted & {
      readonly code: 'unit-cost'
      readonly label: string
      readonly unit: string
      readonly change: number
    })

export interface FindingsInput {
  /** Cost for the selected period. */
  readonly total: number
  /** The preceding window of equal length. Absent when the provider cannot reach it. */
  readonly previousTotal?: number
  /** Elapsed days in the period. Monthly-basis findings are measured against this. */
  readonly days: number
  readonly current: ReadonlyMap<string, number>
  readonly previous?: ReadonlyMap<string, number>
  /** Already narrowed to the period by the caller, as the field name says. */
  readonly anomaliesInPeriod: readonly Anomaly[]
  readonly coverage?: { readonly totalCost: number; readonly fullyTaggedCost: number }
  /** Expiry groups, soonest first, as `groupByExpiry` returns them. */
  readonly expiry?: readonly ExpiryGroup[]
  readonly budgets?: readonly Budget[]
  readonly optimization?: {
    readonly identifiedMonthly: number
    readonly quickWinMonthly: number
  }
  readonly unitCost?: {
    readonly label: string
    readonly unit: string
    readonly current: number
    readonly previous?: number
    /** Units in the period. Turns a per-unit change into money for ranking. */
    readonly volume: number
  }
}

/**
 * How many movers of one kind may crowd the list.
 *
 * The floor decides what is material; this decides that a summary does not
 * enumerate. `/changes` carries both driver tables in full, and a findings list
 * filled with eight services has stopped summarising everything else on it.
 */
const DRIVERS_PER_DIRECTION = 1

function spendMoved(input: FindingsInput): readonly Finding[] {
  const previous = input.previousTotal
  // No rate without a denominator, and "up from zero" is not a percentage.
  if (previous === undefined || previous <= 0) return []

  const absolute = input.total - previous
  return [
    {
      code: 'spend-moved',
      weight: Math.abs(absolute),
      basis: 'period',
      change: absolute / previous,
      absolute,
    },
  ]
}

function cliff(input: FindingsInput): readonly Finding[] {
  // Soonest first, and only the soonest. Commitments bought together expire
  // together, which is why the exposure is a date rather than a list.
  const next = input.expiry?.[0]
  if (next === undefined || next.monthlyCommitment <= 0) return []

  return [
    {
      code: 'cliff',
      weight: next.monthlyCommitment,
      basis: 'monthly',
      endDate: next.endDate,
      count: next.commitments.length,
      monthlyAmount: next.monthlyCommitment,
    },
  ]
}

function optimization(input: FindingsInput): readonly Finding[] {
  const report = input.optimization
  if (report === undefined || report.identifiedMonthly <= 0) return []

  // Weighted on the whole opportunity, not the quick-win subset. The weight
  // measures how big the thing is; the sentence says how much is reachable this
  // week. Ranking on the reachable part would hide a second judgement inside
  // the first.
  return [
    {
      code: 'optimization',
      weight: report.identifiedMonthly,
      basis: 'monthly',
      amount: report.identifiedMonthly,
      quickWinAmount: report.quickWinMonthly,
    },
  ]
}

function drivers(input: FindingsInput): readonly Finding[] {
  if (input.previous === undefined) return []

  // The label is carried into the result and never read here — findings name
  // their window when the dictionary renders them, where the locale is known.
  const breakdown = explainChange(input.previous, input.current, { currentPeriod: '' })

  return [
    ...breakdown.increases.slice(0, DRIVERS_PER_DIRECTION),
    ...breakdown.decreases.slice(0, DRIVERS_PER_DIRECTION),
  ].map((contribution) => ({
    code: 'driver' as const,
    weight: Math.abs(contribution.change),
    basis: 'period' as const,
    service: contribution.key,
    shareOfChange: contribution.shareOfChange,
    change: contribution.change,
  }))
}

function anomalies(input: FindingsInput): readonly Finding[] {
  if (input.anomaliesInPeriod.length === 0) return []

  // One line, not one per anomaly. The count and the money are what belongs in
  // a summary; /anomalies is where they are listed.
  const impact = input.anomaliesInPeriod.reduce((sum, item) => sum + item.impact, 0)

  return [
    {
      code: 'anomaly',
      weight: impact,
      basis: 'period',
      count: input.anomaliesInPeriod.length,
      impact,
    },
  ]
}

function untagged(input: FindingsInput): readonly Finding[] {
  const coverage = input.coverage
  if (coverage === undefined || coverage.totalCost <= 0) return []

  const amount = coverage.totalCost - coverage.fullyTaggedCost
  if (amount <= 0) return []

  return [
    {
      code: 'untagged',
      weight: amount,
      basis: 'period',
      ratio: amount / coverage.totalCost,
      amount,
    },
  ]
}

/**
 * The worst overrun, and a count of the rest.
 *
 * Budgets were the one source that could emit a line per row, and against the
 * seeded estate they did: six over or forecast over, three of them clearing the
 * floor, so a summary of eleven items spent three of them saying the same thing
 * about different teams — directly above a Budgets section listing all six.
 * Only visible by rendering it; the live account this was verified on has no
 * budgets configured at all.
 *
 * So the same rule the drivers already follow. `/budgets` enumerates; this names
 * the largest and says how many others there are, which is the sentence that
 * makes someone open `/budgets`.
 *
 * `others` counts every budget over or forecast over, not only the material
 * ones, because that is the number the screen it points at will show. It is a
 * count, not a claim about size — and if the largest overrun is itself under the
 * floor, nothing is reported and the count goes with it.
 */
function budgets(input: FindingsInput): readonly Finding[] {
  const over = (input.budgets ?? []).filter(
    (item) => item.actual > item.monthlyLimit || item.forecast > item.monthlyLimit,
  )

  // Monthly, not period. `monthlyLimit` and `actual` are a month's figures, so
  // measuring an overrun against a six-month total would divide it by six.
  const ranked = over
    .map((item) => {
      const breached = item.actual > item.monthlyLimit
      return {
        name: item.name,
        breached,
        overBy: (breached ? item.actual : item.forecast) - item.monthlyLimit,
      }
    })
    .sort((a, b) => b.overBy - a.overBy)

  const worst = ranked[0]
  if (worst === undefined) return []

  return [
    {
      code: 'budget',
      weight: worst.overBy,
      basis: 'monthly',
      name: worst.name,
      overBy: worst.overBy,
      breached: worst.breached,
      others: ranked.length - 1,
    },
  ]
}

/** Round to whole cents so a fractional per-unit delta times a large volume
 *  cannot leave float drift in a number this list sorts and filters on. */
function cents(value: number): number {
  return Math.round(value * 100) / 100
}

function unitCost(input: FindingsInput): readonly Finding[] {
  const metric = input.unitCost
  if (metric === undefined || metric.previous === undefined || metric.previous <= 0) return []

  // A per-unit figure is not comparable to the other weights until it is
  // multiplied by the units it applied to. Cost per order moves in fractions of
  // a cent; ranking that against a $40,000 swing needs both in the same money.
  const weight = cents(Math.abs(metric.current - metric.previous) * metric.volume)

  // No units means no money moved, whatever the per-unit figure did — and the
  // rounding above can land on zero for a delta small enough. Either way this
  // would be a finding claiming a percentage while weighing nothing, which
  // ranks last by construction and says "$0" where the money goes. The floor
  // catches it whenever the period has spend; it does not when the total is
  // also zero, and that is exactly the empty account where a fabricated
  // finding would be the only thing on the page.
  if (weight <= 0) return []

  return [
    {
      code: 'unit-cost',
      weight,
      basis: 'period',
      label: metric.label,
      unit: metric.unit,
      change: (metric.current - metric.previous) / metric.previous,
    },
  ]
}

/**
 * Put every weight on one scale, in dollars per month.
 *
 * The filter is basis-aware and the sort has to be too, or the same account
 * reorders itself when somebody moves the date picker: over six months a
 * $40,000 swing outranks a $2,000/month cliff, and over one week the swing is
 * $1,500 and the cliff has not changed at all. Both orderings are defensible
 * and they cannot both be the answer to "what stands out", so the comparison is
 * made range-invariant instead.
 *
 * Only the sort key is converted. `weight` stays in the basis it was reported
 * in, because a cliff costing $2,438/month is not a $14,628 fact and rendering
 * it as one would invent a horizon nobody chose.
 */
function sortKey(finding: Finding, days: number): number {
  return finding.basis === 'monthly' ? finding.weight : monthlyRate(finding.weight, days)
}

/**
 * Materiality is the filter; money is the sort.
 *
 * The same rule the quick-wins list arrived at. A rank alone is not a filter —
 * the top three movers of a flat period are still the top three, and a
 * confident-looking list of noise is how a screen teaches people to skim past
 * it. Past the filter, kind carries no privilege: whether a budget overrun
 * outranks an anomaly depends on the amounts, not on a taxonomy.
 */
export function buildFindings(input: FindingsInput): readonly Finding[] {
  const found: readonly Finding[] = [
    ...spendMoved(input),
    ...drivers(input),
    ...anomalies(input),
    ...cliff(input),
    ...untagged(input),
    ...budgets(input),
    ...optimization(input),
    ...unitCost(input),
  ]

  // A period with no spend has no scale to be material against, so every floor
  // is zero and nothing is filtered rather than everything being. Same choice
  // as `digest.material`, reached the same way: by arithmetic, not a guard.
  const floor: Readonly<Record<FindingBasis, number>> = {
    period: input.total * MOVER_FLOOR,
    monthly: monthlyRate(input.total, input.days) * MOVER_FLOOR,
  }

  // `sort` mutates, and is allowed to here: `found` is built from spreads in
  // this function, so it aliases nothing the caller holds.
  return found
    .filter((finding) => finding.weight >= floor[finding.basis])
    .sort((a, b) => sortKey(b, input.days) - sortKey(a, input.days))
}
