import { DescribeSavingsPlansCommand, SavingsplansClient } from '@aws-sdk/client-savingsplans'
import { DescribeReservedDBInstancesCommand, RDSClient } from '@aws-sdk/client-rds'
import { DescribeReservedInstancesCommand, EC2Client } from '@aws-sdk/client-ec2'
import type { AwsCredentialIdentity, AwsCredentialIdentityProvider } from '@aws-sdk/types'
import type { Commitment, PaymentOption } from '@finops/core'

/**
 * When commitments end.
 *
 * Cost Explorer knows what a commitment *saved*; it does not know when one
 * *stops*. That is the single most actionable fact about a commitment and it
 * lives in three different service APIs, none of which is Cost Explorer.
 *
 * These calls are free — no per-request charge, unlike Cost Explorer — so they
 * are not counted against the API budget. They do widen the published IAM policy
 * by three `Describe*` actions, which is the cost of this milestone and is
 * recorded in ADR-0008.
 */

/** AWS's own convention for a month: 8,760 / 12. Not 744. */
const HOURS_PER_MONTH = 730

const SECONDS_PER_MONTH = 60 * 60 * HOURS_PER_MONTH

interface ReservationPricing {
  readonly usagePrice?: number
  readonly fixedPrice?: number
  /**
   * Normalized by the caller, because the two services disagree on the names.
   * RDS says `RecurringChargeAmount`/`RecurringChargeFrequency`; EC2 says
   * `Amount`/`Frequency` for the identical concept.
   */
  readonly recurringCharges?: readonly { amount?: number; frequency?: string }[]
  readonly count: number
  /** Term length in seconds, for amortizing an upfront payment. */
  readonly durationSeconds?: number
}

/**
 * What a reservation costs per month, across all three payment models.
 *
 * `UsagePrice` alone is not the answer and reads like it is. A **No Upfront**
 * reservation reports `UsagePrice: 0.0` and puts the real rate in
 * `RecurringCharges` — so pricing on `UsagePrice` reported **$0/month for every
 * reservation in a real account**, and an expiry screen announcing that $0 of
 * cover is about to end is worse than no screen.
 *
 *   No Upfront       RecurringCharges hourly
 *   Partial Upfront  FixedPrice + RecurringCharges
 *   All Upfront      FixedPrice only, amortized over the term
 */
export function monthlyReservationCost(pricing: ReservationPricing): {
  monthly: number
  hourly: number
} {
  const recurringHourly = (pricing.recurringCharges ?? [])
    .filter((charge) => (charge.frequency ?? 'Hourly') === 'Hourly')
    .reduce((sum, charge) => sum + (charge.amount ?? 0), 0)

  const hourly = ((pricing.usagePrice ?? 0) + recurringHourly) * pricing.count

  // An upfront payment is not a monthly charge, but ignoring it would make an
  // All Upfront reservation look free — and it is the one whose expiry frees up
  // the most cash.
  const upfront = (pricing.fixedPrice ?? 0) * pricing.count
  const termMonths = pricing.durationSeconds ? pricing.durationSeconds / SECONDS_PER_MONTH : 12
  const amortizedUpfront = termMonths > 0 ? upfront / termMonths : 0

  return { monthly: hourly * HOURS_PER_MONTH + amortizedUpfront, hourly }
}

export interface InventoryOptions {
  readonly credentials?: AwsCredentialIdentity | AwsCredentialIdentityProvider
  /** Savings Plans is global; reservations are regional. */
  readonly region: string
}

function config(options: InventoryOptions, region: string) {
  return { region, ...(options.credentials ? { credentials: options.credentials } : {}) }
}

function toPaymentOption(value: string | undefined): PaymentOption {
  switch (value) {
    case 'No Upfront':
    case 'NoUpfront':
      return 'NoUpfront'
    case 'Partial Upfront':
    case 'PartialUpfront':
      return 'PartialUpfront'
    case 'All Upfront':
    case 'AllUpfront':
      return 'AllUpfront'
    default:
      return 'Unknown'
  }
}

/** AWS returns ISO instants; commitments are reasoned about in whole days. */
function toDate(value: string | Date | undefined): string {
  if (!value) return ''
  return (typeof value === 'string' ? new Date(value) : value).toISOString().slice(0, 10)
}

export async function listSavingsPlans(options: InventoryOptions): Promise<readonly Commitment[]> {
  // Savings Plans is a global service; us-east-1 is its endpoint.
  const client = new SavingsplansClient(config(options, 'us-east-1'))

  const response = await client.send(
    // `active` only. An expired plan is history, and a queued one is not yet a
    // renewal decision — including either turns the expiry list into a log.
    new DescribeSavingsPlansCommand({ states: ['active'] }),
  )

  return (response.savingsPlans ?? []).map((plan) => {
    const hourly = Number.parseFloat(plan.commitment ?? '0')

    return {
      id: plan.savingsPlanId ?? plan.savingsPlanArn ?? 'unknown',
      type: `${plan.savingsPlanType ?? 'Savings'} Plan`,
      category: 'Spend' as const,
      scope: [plan.productTypes?.join(' / '), plan.ec2InstanceFamily].filter(Boolean).join(' · ') || 'Compute',
      paymentOption: toPaymentOption(plan.paymentOption),
      monthlyCommitment: Number.isFinite(hourly) ? hourly * HOURS_PER_MONTH : 0,
      ...(Number.isFinite(hourly) ? { hourlyCommitment: hourly } : {}),
      startDate: toDate(plan.start),
      endDate: toDate(plan.end),
      ...(plan.region ? { region: plan.region } : {}),
    }
  })
}

export async function listRdsReservations(options: InventoryOptions): Promise<readonly Commitment[]> {
  const client = new RDSClient(config(options, options.region))
  const response = await client.send(new DescribeReservedDBInstancesCommand({}))

  return (response.ReservedDBInstances ?? [])
    .filter((ri) => ri.State === 'active')
    .map((ri) => {
      const count = ri.DBInstanceCount ?? 1
      const start = ri.StartTime ? new Date(ri.StartTime) : undefined
      const end = start ? new Date(start.getTime() + (ri.Duration ?? 0) * 1000) : undefined
      const { monthly, hourly } = monthlyReservationCost({
        ...(ri.UsagePrice === undefined ? {} : { usagePrice: ri.UsagePrice }),
        ...(ri.FixedPrice === undefined ? {} : { fixedPrice: ri.FixedPrice }),
        ...(ri.RecurringCharges
          ? {
              recurringCharges: ri.RecurringCharges.map((c) => ({
                ...(c.RecurringChargeAmount === undefined ? {} : { amount: c.RecurringChargeAmount }),
                ...(c.RecurringChargeFrequency === undefined
                  ? {}
                  : { frequency: c.RecurringChargeFrequency }),
              })),
            }
          : {}),
        count,
        ...(ri.Duration === undefined ? {} : { durationSeconds: ri.Duration }),
      })

      return {
        id: ri.ReservedDBInstanceId ?? 'unknown',
        type: 'RDS Reserved Instance',
        category: 'Usage' as const,
        scope: [ri.DBInstanceClass, ri.ProductDescription].filter(Boolean).join(' '),
        paymentOption: toPaymentOption(ri.OfferingType),
        quantity: count,
        monthlyCommitment: monthly,
        hourlyCommitment: hourly,
        startDate: toDate(start),
        endDate: toDate(end),
        ...(options.region ? { region: options.region } : {}),
      }
    })
}

export async function listEc2Reservations(options: InventoryOptions): Promise<readonly Commitment[]> {
  const client = new EC2Client(config(options, options.region))
  const response = await client.send(new DescribeReservedInstancesCommand({}))

  return (response.ReservedInstances ?? [])
    .filter((ri) => ri.State === 'active')
    .map((ri) => {
      const count = ri.InstanceCount ?? 1
      const { monthly, hourly } = monthlyReservationCost({
        ...(ri.UsagePrice === undefined ? {} : { usagePrice: ri.UsagePrice }),
        ...(ri.FixedPrice === undefined ? {} : { fixedPrice: ri.FixedPrice }),
        ...(ri.RecurringCharges
          ? {
              recurringCharges: ri.RecurringCharges.map((c) => ({
                ...(c.Amount === undefined ? {} : { amount: c.Amount }),
                ...(c.Frequency === undefined ? {} : { frequency: c.Frequency }),
              })),
            }
          : {}),
        count,
        ...(ri.Duration === undefined ? {} : { durationSeconds: ri.Duration }),
      })

      return {
        id: ri.ReservedInstancesId ?? 'unknown',
        type: 'EC2 Reserved Instance',
        category: 'Usage' as const,
        scope: [ri.InstanceType, ri.ProductDescription].filter(Boolean).join(' '),
        paymentOption: toPaymentOption(ri.OfferingType),
        quantity: count,
        monthlyCommitment: monthly,
        hourlyCommitment: hourly,
        startDate: toDate(ri.Start),
        endDate: toDate(ri.End),
        ...(ri.AvailabilityZone ? { region: ri.AvailabilityZone } : {}),
      }
    })
}

/**
 * Everything, from every source that has any.
 *
 * One service failing must not hide the others: an account with no EC2
 * reservations and an expiring Savings Plan should see the Savings Plan, not an
 * error about EC2. Failures are collected and reported alongside what did work.
 */
export async function listCommitments(
  options: InventoryOptions,
): Promise<{ commitments: readonly Commitment[]; failures: readonly string[] }> {
  const sources: readonly [string, () => Promise<readonly Commitment[]>][] = [
    ['Savings Plans', () => listSavingsPlans(options)],
    ['RDS reservations', () => listRdsReservations(options)],
    ['EC2 reservations', () => listEc2Reservations(options)],
  ]

  const settled = await Promise.allSettled(sources.map(([, run]) => run()))

  const commitments: Commitment[] = []
  const failures: string[] = []

  settled.forEach((result, index) => {
    const name = sources[index]?.[0] ?? 'unknown'
    if (result.status === 'fulfilled') commitments.push(...result.value)
    else failures.push(`${name}: ${(result.reason as Error).message}`)
  })

  return {
    commitments: commitments.sort(
      (a, b) => a.endDate.localeCompare(b.endDate) || b.monthlyCommitment - a.monthlyCommitment,
    ),
    failures,
  }
}
