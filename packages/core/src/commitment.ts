/**
 * Commitments — the discounts you buy in advance and then have to manage.
 *
 * Modelled on the **FOCUS 1.4 Contract Commitment dataset**, which expanded from
 * 13 columns to 30 in June 2026 precisely to describe the anatomy of a deal:
 * payment model, lifecycle status, discount rate, fulfillment interval. Using
 * that vocabulary now costs nothing — AWS is read through Cost Explorer and the
 * Savings Plans API and mapped by hand either way — and it avoids renaming every
 * field the first time a second provider or a FOCUS export shows up.
 *
 * Not every 1.4 column is here. This is the subset that answers the two questions
 * a practitioner actually has: *what am I about to lose*, and *what am I wasting*.
 */

/** FOCUS `CommitmentDiscountCategory`: is the commitment denominated in money or in usage? */
export type CommitmentCategory = 'Spend' | 'Usage'

/**
 * FOCUS `CommitmentDiscountStatus` applies to a charge; this applies to the
 * contract. Derived from dates rather than reported, so it cannot disagree with
 * them.
 */
export type CommitmentState = 'active' | 'expiring' | 'expired' | 'queued'

/** How the commitment was paid for. Drives whether expiry frees up cash or not. */
export type PaymentOption = 'NoUpfront' | 'PartialUpfront' | 'AllUpfront' | 'Unknown'

export interface Commitment {
  readonly id: string
  /** Provider's own term — "Compute Savings Plan", "Reserved Instance". */
  readonly type: string
  readonly category: CommitmentCategory
  /** What it covers: an instance family, a service, or a region. */
  readonly scope: string
  readonly paymentOption: PaymentOption
  readonly quantity?: number
  /** Normalized to a month so different fulfillment intervals compare. */
  readonly monthlyCommitment: number
  readonly hourlyCommitment?: number
  readonly startDate: string
  /** Exclusive. The day cover stops. */
  readonly endDate: string
  readonly region?: string
  readonly accountId?: string
}

/**
 * Coverage and utilization for one period.
 *
 * These two are constantly confused and mean opposite things:
 *
 * - **Coverage** — of the spend that *could* have been covered, how much was.
 *   Low coverage means you are paying on-demand rates you did not have to.
 * - **Utilization** — of the commitment you *bought*, how much you used.
 *   Low utilization means you paid for cover you did not consume.
 *
 * Both can be bad at once, and the fix for each is the opposite of the other,
 * which is why the loss figures below are reported separately and never netted.
 */
export interface CommitmentPeriod {
  readonly period: string
  /** 0..1. Undefined when nothing was eligible, which is not the same as zero. */
  readonly coverage?: number
  /** 0..1. Undefined when nothing was committed. */
  readonly utilization?: number
  /** Commitment paid for and not consumed. Money already gone. */
  readonly unusedCommitment: number
  /** Eligible spend that ran at on-demand rates. A discount not taken. */
  readonly uncoveredOnDemand: number
  /** What the commitments actually saved against on-demand rates. */
  readonly savings: number

  /**
   * The absolute amounts the two ratios were computed from.
   *
   * Carried rather than derived, because merging accounts needs to *sum* them
   * and a ratio cannot be summed. The first version reconstructed the
   * denominators by inverting the ratios, which divides by zero at 100%
   * utilization — so a fully-used Savings Plan reported no commitment at all.
   * Real data hit that immediately; the seed never reaches 100%, so nothing
   * caught it.
   */
  readonly committedAmount: number
  readonly coveredAmount: number
}

export interface CommitmentReport {
  readonly commitments: readonly Commitment[]
  readonly periods: readonly CommitmentPeriod[]
  /** What AWS suggests buying. Empty when the permission is absent. */
  readonly recommendations?: readonly PurchaseRecommendation[]
  /**
   * Set when the provider could answer some questions and not others — a partial
   * report is useful, a silently incomplete one is not.
   *
   * A **code**, not a sentence. The provider layer has no language, and the
   * first version returned English prose that rendered untranslated in the
   * middle of a Korean page — on the one paragraph explaining why the numbers
   * below are incomplete, which is the worst thing on the screen to leave
   * unreadable.
   */
  readonly unavailable?: CommitmentGap
}

export type CommitmentGap =
  /** Cost Explorer returned no reservation utilization; figures are SP-only. */
  | 'reservation-utilization'
  /** Expiry dates need permissions beyond Cost Explorer. */
  | 'inventory'
  /**
   * This provider does not report commitments at all.
   *
   * Distinct from the two above, which are permissions and coverage gaps on a
   * provider that otherwise answers. Azure's reservation and savings-plan
   * figures come from a different API than cost, and reporting an empty
   * portfolio would read as "you have no commitments" — a clean bill of health
   * for a question that was never asked.
   */
  | 'unsupported'

/** A day is the unit people negotiate renewals in. */
const MS_PER_DAY = 86_400_000

/**
 * How soon is soon enough to act?
 *
 * Thirty days is not arbitrary: a Savings Plan purchase needs a usage review,
 * and reviewing usage needs at least a few weeks of data plus somebody's
 * attention. Under 30 days the choice narrows to "renew as-is or lose it",
 * which is how estates end up over-committed.
 */
export const EXPIRY_WARNING_DAYS = 30

export function daysUntil(endDate: string, today: string): number {
  const end = new Date(`${endDate}T00:00:00Z`).getTime()
  const now = new Date(`${today}T00:00:00Z`).getTime()
  return Math.round((end - now) / MS_PER_DAY)
}

export function commitmentState(commitment: Commitment, today: string): CommitmentState {
  if (commitment.startDate > today) return 'queued'

  const remaining = daysUntil(commitment.endDate, today)
  if (remaining <= 0) return 'expired'
  return remaining <= EXPIRY_WARNING_DAYS ? 'expiring' : 'active'
}

export interface ExpiryGroup {
  readonly endDate: string
  readonly daysRemaining: number
  readonly commitments: readonly Commitment[]
  readonly monthlyCommitment: number
}

/**
 * Group commitments by the day they end.
 *
 * Grouping is the point, not a convenience. Commitments bought together expire
 * together, so the real exposure is not "an $1,106 plan ends" but "$1,558 a month
 * of cover ends on one day" — and a list sorted by size never shows that. The
 * account this was built against has four commitments landing on 2026-09-08.
 */
export function groupByExpiry(
  commitments: readonly Commitment[],
  today: string,
  withinDays = EXPIRY_WARNING_DAYS,
): readonly ExpiryGroup[] {
  const groups = new Map<string, Commitment[]>()

  for (const commitment of commitments) {
    const remaining = daysUntil(commitment.endDate, today)
    if (remaining <= 0 || remaining > withinDays) continue
    groups.set(commitment.endDate, [...(groups.get(commitment.endDate) ?? []), commitment])
  }

  return [...groups.entries()]
    .map(([endDate, group]) => ({
      endDate,
      daysRemaining: daysUntil(endDate, today),
      commitments: group,
      monthlyCommitment: group.reduce((sum, c) => sum + c.monthlyCommitment, 0),
    }))
    .sort((a, b) => a.endDate.localeCompare(b.endDate))
}

/**
 * What non-renewal costs per month.
 *
 * Deliberately *not* the commitment amount. Letting a $1,106 plan lapse does not
 * add $1,106 to the bill — the workload reverts to on-demand pricing, so the
 * increase is the discount that stops applying. Reporting the commitment amount
 * as the impact overstates it by roughly the inverse of the discount rate, and
 * an overstated number is one a finance partner correctly stops trusting.
 *
 * `realizedSavings` is what *these particular* commitments earned in a month.
 * Passing the whole portfolio's savings here is the mistake this signature is
 * shaped to make hard — see `expiryImpact`.
 */
export function nonRenewalImpact(realizedSavings: number, unusedCommitment: number): number {
  // Unused commitment is already being wasted, so it is not a new cost — but it
  // also stops being paid, which offsets part of the loss.
  return Math.max(0, realizedSavings - unusedCommitment)
}

/** Mean days in a Gregorian month. Used to state a rate, never to count days. */
const DAYS_PER_MONTH = 30.436875

/**
 * Convert a total over an arbitrary window into a monthly rate.
 *
 * Dividing by the number of *periods* was wrong and looked right: a 30-day range
 * at monthly grain has one or two buckets, both partial, so the same portfolio
 * reported a $643/month exposure on one screen and $9,637 on another. What a
 * commitment costs to lose does not depend on the date filter someone happens
 * to have selected, so the rate is derived from elapsed days instead.
 */
export function monthlyRate(total: number, days: number): number {
  return days > 0 ? (total / days) * DAYS_PER_MONTH : 0
}

export interface MonthlyRates {
  readonly savings: number
  readonly unusedCommitment: number
}

/**
 * The current rate, not the average of the whole window.
 *
 * "What happens if this lapses next month" is a question about now. Averaging a
 * twelve-month window folded in months when the estate was half its size and
 * when $80/month of commitment was going unused — both long since changed —
 * and produced an impact a fifth of the real one.
 *
 * The caller says whether the final period is partial. A range ending today ends
 * mid-month and its last bucket understates the rate; a range ending on the 1st
 * does not, and dropping a complete month there throws away the most relevant
 * data point — which understated the exposure a second time, in the other
 * direction.
 */
export function recentMonthlyRates(
  periods: readonly CommitmentPeriod[],
  options: { readonly excludeLast?: boolean; readonly months?: number } = {},
): MonthlyRates {
  const excludeLast = options.excludeLast ?? true
  const months = options.months ?? 3

  const complete = excludeLast && periods.length > 1 ? periods.slice(0, -1) : [...periods]
  const window = complete.slice(-months)
  if (window.length === 0) return { savings: 0, unusedCommitment: 0 }

  return {
    savings: window.reduce((sum, p) => sum + p.savings, 0) / window.length,
    unusedCommitment: window.reduce((sum, p) => sum + p.unusedCommitment, 0) / window.length,
  }
}

export interface ExpiryImpact {
  readonly monthlyIncrease: number
  /** Share of total commitment spend these represent, 0..1. */
  readonly share: number
  /**
   * True when the figure is apportioned rather than measured.
   *
   * Always true today. Cost Explorer reports savings for the portfolio, not per
   * commitment, so the only way to attribute them is by commitment size — which
   * assumes every commitment earns the same discount rate. That is close enough
   * to plan a renewal and not close enough to put in a board pack without
   * saying so, which is what this flag is for.
   */
  readonly estimated: boolean
}

/**
 * The monthly bill increase if a group of commitments is not renewed.
 *
 * The first version of this used the portfolio's entire savings and reported
 * $27,000/month for three commitments worth $1,528/month of a $2,438/month
 * book — off by a factor of sixteen, and confidently. Attribution has to be
 * proportional or it is not attribution.
 */
export function expiryImpact(
  expiring: readonly Commitment[],
  all: readonly Commitment[],
  monthlySavings: number,
  monthlyUnusedCommitment: number,
): ExpiryImpact {
  const expiringTotal = expiring.reduce((sum, c) => sum + c.monthlyCommitment, 0)
  const portfolioTotal = all.reduce((sum, c) => sum + c.monthlyCommitment, 0)
  const share = portfolioTotal > 0 ? expiringTotal / portfolioTotal : 0

  return {
    monthlyIncrease: nonRenewalImpact(monthlySavings * share, monthlyUnusedCommitment * share),
    share,
    estimated: true,
  }
}

/** Average across periods, ignoring the ones where the question did not apply. */
export function averageRatio(
  periods: readonly CommitmentPeriod[],
  pick: (period: CommitmentPeriod) => number | undefined,
): number | undefined {
  const values = periods.map(pick).filter((v): v is number => v !== undefined)
  if (values.length === 0) return undefined
  return values.reduce((sum, v) => sum + v, 0) / values.length
}

export interface LossSummary {
  /** Paid for and not used. */
  readonly unusedCommitment: number
  /** Eligible and not covered. */
  readonly uncoveredOnDemand: number
  readonly savings: number
  /**
   * Which loss dominates right now.
   *
   * These call for opposite actions — `over` means buy less, `under` means buy
   * more — so a single netted "commitment efficiency" number would point in no
   * direction at all. In the reference estate the two swapped over twelve months.
   */
  readonly posture: 'over-committed' | 'under-committed' | 'balanced'
}

export function summarizeLoss(periods: readonly CommitmentPeriod[]): LossSummary {
  const unusedCommitment = periods.reduce((sum, p) => sum + p.unusedCommitment, 0)
  const uncoveredOnDemand = periods.reduce((sum, p) => sum + p.uncoveredOnDemand, 0)
  const savings = periods.reduce((sum, p) => sum + p.savings, 0)

  const total = unusedCommitment + uncoveredOnDemand
  // Below a tenth of the total, the difference is noise rather than a posture.
  const margin = total * 0.1

  return {
    unusedCommitment,
    uncoveredOnDemand,
    savings,
    posture:
      Math.abs(unusedCommitment - uncoveredOnDemand) <= margin
        ? 'balanced'
        : unusedCommitment > uncoveredOnDemand
          ? 'over-committed'
          : 'under-committed',
  }
}

/**
 * A purchase AWS suggests, with the arithmetic it is based on.
 *
 * ADR-0008 deferred this on the grounds that the project surfaces facts rather
 * than relaying a vendor's advice about buying from that vendor. That objection
 * still stands and is why every field here is a *number AWS reported*, not a
 * verdict: the on-demand cost, the commitment cost, the difference, and the
 * lookback the estimate was drawn from. A practitioner can disagree with the
 * recommendation and still use the figures.
 */
export interface PurchaseRecommendation {
  readonly id: string
  /** What it covers — an instance family, or the Savings Plan type. */
  readonly target: string
  readonly type: string
  /** Units for a reservation; hourly commitment for a Savings Plan. */
  readonly quantity?: number
  readonly hourlyCommitment?: number
  readonly paymentOption: PaymentOption
  readonly termYears: number
  readonly monthlyOnDemandCost: number
  readonly monthlyCommitmentCost: number
  readonly monthlySavings: number
  /** 0..1 against the on-demand cost. */
  readonly savingsRate: number
  /** Days of usage the estimate was drawn from. */
  readonly lookbackDays: number
}

/** Totals for a recommendation set. Always shown beside the rows, never instead. */
export function summarizeRecommendations(
  recommendations: readonly PurchaseRecommendation[],
): { readonly monthlySavings: number; readonly annualSavings: number } {
  const monthlySavings = recommendations.reduce((sum, r) => sum + r.monthlySavings, 0)
  return { monthlySavings, annualSavings: monthlySavings * 12 }
}
