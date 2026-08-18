import type { Client } from '@libsql/client'
import type {
  Commitment,
  CommitmentPeriod,
  CommitmentReport,
  PurchaseRecommendation,
} from '@finops/core'
import type { DateRange, Grain } from '@finops/focus'
import { num, str } from './client'

/**
 * Commitment coverage, utilization, and loss — derived from the charge rows.
 *
 * Nothing here is a separate synthetic series. Every figure comes out of the
 * same `focus_charge` table the rest of the dashboard reads, using the FOCUS
 * `CommitmentDiscountStatus` column, so the commitment screen reconciles with
 * the Overview by construction rather than by coincidence. A demo that reported
 * a coverage number unrelated to its own cost data would teach the wrong thing
 * about what these numbers mean.
 */

/**
 * Which service categories can be covered by a commitment at all.
 *
 * Coverage is a ratio, and the denominator is the entire question. Measuring
 * against *all* spend would count taxes, support, and S3 as "uncovered" and
 * report a permanently terrible number that no purchase could ever improve.
 */
const ELIGIBLE_CATEGORIES = ['Compute', 'Databases', 'Analytics'] as const

function periodExpression(grain: Grain): string {
  return grain === 'monthly' ? "substr(charge_period_start, 1, 7)" : 'charge_period_start'
}

export async function queryCommitmentPeriods(
  client: Client,
  range: DateRange,
  grain: Grain,
): Promise<readonly CommitmentPeriod[]> {
  const period = periodExpression(grain)
  const eligible = ELIGIBLE_CATEGORIES.map(() => '?').join(', ')

  const result = await client.execute({
    sql: `
      SELECT ${period} AS period,
             -- Commitment consumed: a discount that was applied to real usage.
             SUM(CASE WHEN commitment_discount_status = 'Used'
                      THEN effective_cost ELSE 0 END) AS used,
             -- Commitment paid for and not consumed. Money already spent.
             SUM(CASE WHEN commitment_discount_status = 'Unused'
                      THEN effective_cost ELSE 0 END) AS unused,
             -- Eligible usage running at on-demand rates: a discount not taken.
             SUM(CASE WHEN commitment_discount_id IS NULL
                       AND charge_category = 'Usage'
                       AND service_category IN (${eligible})
                      THEN effective_cost ELSE 0 END) AS uncovered,
             -- What the cover actually earned against public rates.
             SUM(CASE WHEN commitment_discount_status = 'Used'
                      THEN list_cost - effective_cost ELSE 0 END) AS savings
      FROM focus_charge
      WHERE charge_period_start >= ? AND charge_period_start < ?
      GROUP BY period
      ORDER BY period
    `,
    args: [...ELIGIBLE_CATEGORIES, range.start, range.end],
  })

  return result.rows.map((row) => {
    const used = num(row['used'])
    const unused = num(row['unused'])
    const uncovered = num(row['uncovered'])
    const committed = used + unused
    const eligibleSpend = used + uncovered

    return {
      period: str(row['period']),
      // Undefined rather than zero when the question does not apply: a month
      // with nothing eligible has no coverage figure, and averaging it as 0%
      // invents a problem that is not there.
      ...(eligibleSpend > 0 ? { coverage: used / eligibleSpend } : {}),
      ...(committed > 0 ? { utilization: used / committed } : {}),
      unusedCommitment: unused,
      uncoveredOnDemand: uncovered,
      savings: num(row['savings']),
      committedAmount: committed,
      coveredAmount: used,
    }
  })
}

export async function queryCommitments(client: Client): Promise<readonly Commitment[]> {
  const result = await client.execute(
    `SELECT id, type, category, scope, payment_option, quantity, monthly_commitment,
            hourly_commitment, start_date, end_date, region, account_id
     FROM commitment
     ORDER BY end_date, monthly_commitment DESC`,
  )

  return result.rows.map((row) => ({
    id: str(row['id']),
    type: str(row['type']),
    category: str(row['category']) === 'Usage' ? 'Usage' : 'Spend',
    scope: str(row['scope']),
    paymentOption: toPaymentOption(str(row['payment_option'])),
    ...(row['quantity'] === null ? {} : { quantity: num(row['quantity']) }),
    monthlyCommitment: num(row['monthly_commitment']),
    ...(row['hourly_commitment'] === null ? {} : { hourlyCommitment: num(row['hourly_commitment']) }),
    startDate: str(row['start_date']),
    endDate: str(row['end_date']),
    ...(row['region'] === null ? {} : { region: str(row['region']) }),
    ...(row['account_id'] === null ? {} : { accountId: str(row['account_id']) }),
  }))
}

function toPaymentOption(value: string): Commitment['paymentOption'] {
  switch (value) {
    case 'NoUpfront':
    case 'PartialUpfront':
    case 'AllUpfront':
      return value
    default:
      return 'Unknown'
  }
}

export async function queryCommitmentReport(
  client: Client,
  range: DateRange,
  grain: Grain,
): Promise<CommitmentReport> {
  const [commitments, periods, recommendations] = await Promise.all([
    queryCommitments(client),
    queryCommitmentPeriods(client, range, grain),
    queryRecommendations(client, range),
  ])

  return { commitments, periods, recommendations }
}

/**
 * Synthetic purchase recommendations for the seeded demo.
 *
 * Derived from the estate's own uncovered eligible spend rather than invented,
 * so the suggested purchases are proportionate to the gap the coverage chart
 * shows one card above. A demo that recommends buying $40k of commitment against
 * $400 of uncovered spend teaches the reader to distrust the whole screen.
 *
 * The discount rates are the published ranges for one-year No Upfront: Savings
 * Plans around 20%, RDS reservations around 30%.
 */
const SEED_DISCOUNT = { savingsPlan: 0.2, reservation: 0.31 } as const

export async function queryRecommendations(
  client: Client,
  range: DateRange,
): Promise<readonly PurchaseRecommendation[]> {
  const eligible = ELIGIBLE_CATEGORIES.map(() => '?').join(', ')

  const result = await client.execute({
    sql: `
      SELECT service_name, service_category, SUM(effective_cost) AS uncovered
      FROM focus_charge
      WHERE charge_period_start >= ? AND charge_period_start < ?
        AND commitment_discount_id IS NULL
        AND charge_category = 'Usage'
        AND service_category IN (${eligible})
      GROUP BY service_name, service_category
      HAVING uncovered > 0
      ORDER BY uncovered DESC
      LIMIT 5
    `,
    args: [range.start, range.end, ...ELIGIBLE_CATEGORIES],
  })

  const days = Math.max(
    1,
    Math.round(
      (Date.parse(`${range.end}T00:00:00Z`) - Date.parse(`${range.start}T00:00:00Z`)) / 86_400_000,
    ),
  )

  return result.rows.map((row, index) => {
    const service = str(row['service_name'])
    const isDatabase = str(row['service_category']) === 'Databases'
    const discount = isDatabase ? SEED_DISCOUNT.reservation : SEED_DISCOUNT.savingsPlan

    // Recommend against the steady-state portion only. Committing to a peak is
    // how estates end up paying for cover they never use, which is the failure
    // the loss chart on the same screen is about.
    const monthlyOnDemandCost = (num(row['uncovered']) / days) * 30.436875 * 0.7
    const monthlySavings = monthlyOnDemandCost * discount

    return {
      id: `seed-rec-${index}`,
      target: service,
      type: isDatabase ? 'RDS Reserved Instance' : 'Compute Savings Plan',
      ...(isDatabase ? { quantity: Math.max(1, Math.round(monthlyOnDemandCost / 250)) } : {}),
      ...(isDatabase ? {} : { hourlyCommitment: (monthlyOnDemandCost - monthlySavings) / 730 }),
      paymentOption: 'NoUpfront' as const,
      termYears: 1,
      monthlyOnDemandCost,
      monthlyCommitmentCost: monthlyOnDemandCost - monthlySavings,
      monthlySavings,
      savingsRate: discount,
      lookbackDays: 60,
    }
  })
}
