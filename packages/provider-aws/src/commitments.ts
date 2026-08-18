import {
  CostExplorerClient,
  GetReservationCoverageCommand,
  GetReservationUtilizationCommand,
  GetSavingsPlansCoverageCommand,
  GetSavingsPlansUtilizationCommand,
} from '@aws-sdk/client-cost-explorer'
import type { AwsCredentialIdentity, AwsCredentialIdentityProvider } from '@aws-sdk/types'
import type { Commitment, CommitmentPeriod, CommitmentReport } from '@finops/core'
import type { ApiBudget } from '@finops/core'
import type { DateRange, Grain } from '@finops/focus'
import { toProviderError } from './credentials'
import { parseAmount, toPeriod } from './mapping'

/**
 * Commitments, from four Cost Explorer calls and one Savings Plans call.
 *
 * The split matters and is easy to get wrong:
 *
 * - **Utilization** answers "did I use what I bought". Its denominator is the
 *   commitment.
 * - **Coverage** answers "did I buy enough". Its denominator is eligible spend.
 *
 * AWS reports them from different APIs with different shapes, and a dashboard
 * that shows one labelled as the other sends people to buy more commitment when
 * the problem is that they already bought too much.
 *
 * The expiry inventory does *not* come from Cost Explorer, which knows what a
 * commitment saved but not when it ends. That needs the Savings Plans and RDS
 * describe APIs — all read-only, and the reason this milestone widens the
 * published policy.
 */

const COST_EXPLORER_REGION = 'us-east-1'

/** Cost Explorer granularity. Commitment APIs reject DAILY beyond a short window. */
function granularity(grain: Grain): 'DAILY' | 'MONTHLY' {
  return grain === 'monthly' ? 'MONTHLY' : 'DAILY'
}

export interface CommitmentQueryOptions {
  readonly credentials?: AwsCredentialIdentity | AwsCredentialIdentityProvider
  readonly budget: ApiBudget
}

function client(options: CommitmentQueryOptions): CostExplorerClient {
  return new CostExplorerClient({
    region: COST_EXPLORER_REGION,
    ...(options.credentials ? { credentials: options.credentials } : {}),
  })
}

interface PeriodAccumulator {
  used: number
  unused: number
  covered: number
  uncovered: number
  savings: number
}

function accumulator(): PeriodAccumulator {
  return { used: 0, unused: 0, covered: 0, uncovered: 0, savings: 0 }
}

function bucket(map: Map<string, PeriodAccumulator>, period: string): PeriodAccumulator {
  const existing = map.get(period)
  if (existing) return existing
  const created = accumulator()
  map.set(period, created)
  return created
}

/**
 * Coverage, utilization, and the two losses, per period.
 *
 * Four billable requests. Each is charged before it is sent, so a caller that has
 * hit its ceiling gets a `budget_exceeded` error rather than a surprise line on
 * next month's bill.
 */
export async function queryCommitmentPeriods(
  range: DateRange,
  grain: Grain,
  options: CommitmentQueryOptions,
): Promise<readonly CommitmentPeriod[]> {
  return (await queryCommitmentPeriodsWithDiagnostics(range, grain, options)).periods
}

interface PeriodDiagnostics {
  readonly periods: readonly CommitmentPeriod[]
  /** False when Cost Explorer returned nothing for reservations. */
  readonly reservationDataReturned: boolean
}

export async function queryCommitmentPeriodsWithDiagnostics(
  range: DateRange,
  grain: Grain,
  options: CommitmentQueryOptions,
): Promise<PeriodDiagnostics> {
  const ce = client(options)
  const TimePeriod = { Start: range.start, End: range.end }
  const Granularity = granularity(grain)
  const periods = new Map<string, PeriodAccumulator>()

  try {
    options.budget.charge(4, 'commitment coverage and utilization')

    const [spUtil, spCoverage, riUtil, riCoverage] = await Promise.all([
      ce.send(new GetSavingsPlansUtilizationCommand({ TimePeriod, Granularity })),
      ce.send(new GetSavingsPlansCoverageCommand({ TimePeriod, Granularity })),
      ce.send(new GetReservationUtilizationCommand({ TimePeriod, Granularity })),
      ce.send(new GetReservationCoverageCommand({ TimePeriod, Granularity })),
    ])

    for (const entry of spUtil.SavingsPlansUtilizationsByTime ?? []) {
      const period = toPeriod(entry.TimePeriod?.Start ?? range.start, grain)
      const acc = bucket(periods, period)
      const utilization = entry.Utilization
      acc.used += parseAmount(utilization?.UsedCommitment)
      acc.unused += parseAmount(utilization?.UnusedCommitment)
      acc.savings += parseAmount(entry.Savings?.NetSavings)
    }

    for (const entry of spCoverage.SavingsPlansCoverages ?? []) {
      const period = toPeriod(entry.TimePeriod?.Start ?? range.start, grain)
      const acc = bucket(periods, period)
      acc.covered += parseAmount(entry.Coverage?.SpendCoveredBySavingsPlans)
      acc.uncovered += parseAmount(entry.Coverage?.OnDemandCost)
    }

    for (const entry of riUtil.UtilizationsByTime ?? []) {
      const period = toPeriod(entry.TimePeriod?.Start ?? range.start, grain)
      const acc = bucket(periods, period)
      const total = entry.Total

      // Reservations report utilization in *hours* and cost in money, while
      // Savings Plans report both in money. Adding an hour count to a dollar
      // figure would produce a utilization ratio with no meaning, so the fee is
      // apportioned by the unused-hour fraction to get both into dollars.
      const paid = parseAmount(total?.AmortizedRecurringFee) + parseAmount(total?.AmortizedUpfrontFee)
      const wasted = unusedFraction(total)

      acc.unused += paid * wasted
      acc.used += paid * (1 - wasted)
      acc.savings += parseAmount(total?.NetRISavings)
    }

    for (const entry of riCoverage.CoveragesByTime ?? []) {
      const period = toPeriod(entry.TimePeriod?.Start ?? range.start, grain)
      const acc = bucket(periods, period)
      acc.uncovered += parseAmount(entry.Total?.CoverageCost?.OnDemandCost)
    }

    const result = [...periods.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([period, acc]) => {
        const committed = acc.used + acc.unused
        const eligible = acc.covered + acc.uncovered

        return {
          period,
          ...(eligible > 0 ? { coverage: acc.covered / eligible } : {}),
          ...(committed > 0 ? { utilization: acc.used / committed } : {}),
          unusedCommitment: acc.unused,
          uncoveredOnDemand: acc.uncovered,
          savings: acc.savings,
          committedAmount: committed,
          coveredAmount: acc.covered,
        }
      })

    return {
      periods: result,
      // Utilization specifically, not "either". Cost Explorer returns
      // reservation *coverage* for this account while returning an empty
      // `UtilizationsByTime` — so an "either" check passed and the missing
      // reservation savings stayed hidden behind labels claiming to cover them.
      reservationDataReturned: (riUtil.UtilizationsByTime?.length ?? 0) > 0,
    }
  } catch (error) {
    throw toProviderError(error)
  }
}

/**
 * The share of a reservation's recurring fee that bought nothing.
 *
 * Reservation utilization is reported in hours; the fee is reported in money.
 * Multiplying the fee by the unused-hour fraction is the only way to state the
 * waste in the same unit as the Savings Plans figure beside it.
 */
function unusedFraction(total: { UnusedHours?: string; TotalActualHours?: string } | undefined): number {
  const unused = parseAmount(total?.UnusedHours)
  const used = parseAmount(total?.TotalActualHours)
  const purchased = unused + used
  return purchased > 0 ? unused / purchased : 0
}

export async function queryCommitmentReport(
  range: DateRange,
  grain: Grain,
  options: CommitmentQueryOptions,
  inventory: () => Promise<readonly Commitment[]>,
): Promise<CommitmentReport> {
  const { periods, reservationDataReturned } = await queryCommitmentPeriodsWithDiagnostics(
    range,
    grain,
    options,
  )

  // The inventory needs permissions beyond Cost Explorer, and an operator who
  // has not granted them should still get coverage and utilization rather than
  // an error page. Say which half is missing.
  try {
    const commitments = await inventory()

    // Cost Explorer returned no reservation utilization while the account
    // demonstrably holds reservations. The coverage and utilization figures are
    // then Savings-Plans-only, which is a materially different claim from the
    // one the labels make. Observed on a real account: four active RDS
    // reservations, `UtilizationsByTime: []`.
    const hasReservations = commitments.some((c) => c.category === 'Usage')
    const reservationGap =
      hasReservations && !reservationDataReturned
        ? 'Cost Explorer returned no reservation utilization for this window, so the ' +
          'utilization, unused-commitment, and savings figures below cover Savings Plans ' +
          'only — the reservations listed in the inventory are not represented in them, and ' +
          'the real saving is higher than shown.'
        : undefined

    return {
      commitments,
      periods,
      ...(reservationGap ? { unavailable: reservationGap } : {}),
    }
  } catch (error) {
    return {
      commitments: [],
      periods,
      unavailable:
        'Commitment expiry dates are unavailable. They need savingsplans:DescribeSavingsPlans ' +
        'and rds:DescribeReservedDBInstances, which Cost Explorer does not provide — coverage ' +
        `and utilization below are unaffected. (${(error as Error).message})`,
    }
  }
}
