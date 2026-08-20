import { monthlyRate } from './commitment'
import { MOVER_FLOOR } from './digest'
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
 * selection are different jobs, and the Overview has signals the digest does not
 * — an expiry cliff, tag coverage, workload savings. Keeping it a layer means
 * the digest can adopt it later and the two surfaces stop being able to
 * disagree.
 *
 * **Nothing here returns a string.** Core returns a code and numbers, the
 * dictionary renders the language. Returning prose has put English on a Korean
 * page twice in this project.
 */

export type FindingCode =
  | 'spend-moved'
  | 'driver'
  | 'anomaly'
  | 'cliff'
  | 'unallocated'
  | 'budget'
  | 'optimization'
  | 'unit-cost'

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
  | (Weighted & { readonly code: 'unallocated'; readonly ratio: number; readonly amount: number })
  | (Weighted & {
      readonly code: 'budget'
      readonly name: string
      readonly overBy: number
      readonly breached: boolean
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
  const found: readonly Finding[] = [...spendMoved(input)]

  // A period with no spend has no scale to be material against, so nothing is
  // filtered rather than everything being. Same choice as `digest.material`.
  const floor: Record<FindingBasis, number> = {
    period: Math.max(0, input.total) * MOVER_FLOOR,
    monthly: monthlyRate(Math.max(0, input.total), input.days) * MOVER_FLOOR,
  }

  return [...found]
    .filter((finding) => finding.weight >= floor[finding.basis])
    .sort((a, b) => b.weight - a.weight)
}
