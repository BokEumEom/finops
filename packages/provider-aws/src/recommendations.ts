import {
  CostExplorerClient,
  GetReservationPurchaseRecommendationCommand,
  GetSavingsPlansPurchaseRecommendationCommand,
} from '@aws-sdk/client-cost-explorer'
import type { PaymentOption, PurchaseRecommendation } from '@finops/core'
import { toProviderError } from './credentials'
import { parseAmount } from './mapping'
import type { CommitmentQueryOptions } from './commitments'

/**
 * What AWS suggests buying, reported as arithmetic rather than as advice.
 *
 * Every field is a figure AWS returned — on-demand cost, commitment cost, the
 * difference, and the lookback it was drawn from — so a practitioner who
 * distrusts the recommendation can still use the numbers. That is the condition
 * under which ADR-0008's objection (a vendor advising you to buy from itself)
 * is answerable rather than fatal.
 *
 * Two billable Cost Explorer requests, charged before they are sent.
 */

const COST_EXPLORER_REGION = 'us-east-1'

/** AWS quotes reservations monthly and Savings Plans hourly. Normalize to a month. */
const HOURS_PER_MONTH = 730

/** One year, No Upfront: the default a team can actually get approved. */
const DEFAULT_TERM = 'ONE_YEAR'
const DEFAULT_PAYMENT = 'NO_UPFRONT'
const DEFAULT_LOOKBACK = 'SIXTY_DAYS'
const LOOKBACK_DAYS = 60

/** Services with reservation recommendations worth asking about. */
const RESERVATION_SERVICES = ['Amazon Relational Database Service', 'Amazon Elastic Compute Cloud - Compute'] as const

function toPaymentOption(value: string | undefined): PaymentOption {
  switch (value) {
    case 'NO_UPFRONT':
      return 'NoUpfront'
    case 'PARTIAL_UPFRONT':
      return 'PartialUpfront'
    case 'ALL_UPFRONT':
      return 'AllUpfront'
    default:
      return 'Unknown'
  }
}

function rate(onDemand: number, savings: number): number {
  return onDemand > 0 ? savings / onDemand : 0
}

export async function listPurchaseRecommendations(
  options: CommitmentQueryOptions,
): Promise<readonly PurchaseRecommendation[]> {
  const ce = new CostExplorerClient({
    region: COST_EXPLORER_REGION,
    ...(options.credentials ? { credentials: options.credentials } : {}),
  })

  try {
    // One request per reservation service, plus one for Savings Plans.
    options.budget.charge(RESERVATION_SERVICES.length + 1, 'purchase recommendations')

    const [savingsPlans, ...reservations] = await Promise.all([
      ce.send(
        new GetSavingsPlansPurchaseRecommendationCommand({
          SavingsPlansType: 'COMPUTE_SP',
          TermInYears: DEFAULT_TERM,
          PaymentOption: DEFAULT_PAYMENT,
          LookbackPeriodInDays: DEFAULT_LOOKBACK,
        }),
      ),
      ...RESERVATION_SERVICES.map((service) =>
        ce.send(
          new GetReservationPurchaseRecommendationCommand({
            Service: service,
            TermInYears: DEFAULT_TERM,
            PaymentOption: DEFAULT_PAYMENT,
            LookbackPeriodInDays: DEFAULT_LOOKBACK,
          }),
        ),
      ),
    ])

    const results: PurchaseRecommendation[] = []

    for (const detail of savingsPlans.SavingsPlansPurchaseRecommendation
      ?.SavingsPlansPurchaseRecommendationDetails ?? []) {
      const hourly = parseAmount(detail.HourlyCommitmentToPurchase)
      const monthlySavings = parseAmount(detail.EstimatedMonthlySavingsAmount)
      const monthlyCommitmentCost = hourly * HOURS_PER_MONTH
      const monthlyOnDemandCost = monthlyCommitmentCost + monthlySavings

      results.push({
        id: `sp-${detail.SavingsPlansDetails?.InstanceFamily ?? 'compute'}-${results.length}`,
        target: detail.SavingsPlansDetails?.InstanceFamily ?? 'Compute',
        type: 'Compute Savings Plan',
        hourlyCommitment: hourly,
        paymentOption: toPaymentOption(DEFAULT_PAYMENT),
        termYears: 1,
        monthlyOnDemandCost,
        monthlyCommitmentCost,
        monthlySavings,
        savingsRate: rate(monthlyOnDemandCost, monthlySavings),
        lookbackDays: LOOKBACK_DAYS,
      })
    }

    // The response does not echo the service back, so it is paired with the
    // request by index rather than read out of the payload.
    reservations.forEach((response, index) => {
      const service = RESERVATION_SERVICES[index] ?? ''

      for (const group of response.Recommendations ?? []) {
        for (const detail of group.RecommendationDetails ?? []) {
          const instance = detail.InstanceDetails
          const target =
            instance?.RDSInstanceDetails?.InstanceType ??
            instance?.EC2InstanceDetails?.InstanceType ??
            'Reserved Instance'
          const family =
            instance?.RDSInstanceDetails?.DatabaseEngine ??
            instance?.EC2InstanceDetails?.Platform ??
            ''

          const monthlyOnDemandCost = parseAmount(detail.EstimatedMonthlyOnDemandCost)
          const monthlySavings = parseAmount(detail.EstimatedMonthlySavingsAmount)
          const quantity = Number(detail.RecommendedNumberOfInstancesToPurchase ?? 0)

          results.push({
            id: `ri-${target}-${results.length}`,
            target: [target, family].filter(Boolean).join(' · '),
            type: service.includes('Relational')
              ? 'RDS Reserved Instance'
              : 'EC2 Reserved Instance',
            ...(quantity > 0 ? { quantity } : {}),
            paymentOption: toPaymentOption(DEFAULT_PAYMENT),
            termYears: 1,
            monthlyOnDemandCost,
            // AWS reports the on-demand figure and the saving; the commitment
            // cost is the remainder. Deriving it keeps the three consistent.
            monthlyCommitmentCost: Math.max(0, monthlyOnDemandCost - monthlySavings),
            monthlySavings,
            savingsRate: rate(monthlyOnDemandCost, monthlySavings),
            lookbackDays: LOOKBACK_DAYS,
          })
        }
      }
    })

    return results
      .filter((r) => r.monthlySavings > 0)
      .sort((a, b) => b.monthlySavings - a.monthlySavings)
  } catch (error) {
    throw toProviderError(error)
  }
}
