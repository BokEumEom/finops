import { beforeEach, describe, expect, it } from 'vitest'
import { mockClient } from 'aws-sdk-client-mock'
import {
  CostExplorerClient,
  GetReservationCoverageCommand,
  GetReservationUtilizationCommand,
  GetSavingsPlansCoverageCommand,
  GetSavingsPlansUtilizationCommand,
} from '@aws-sdk/client-cost-explorer'
import { DescribeSavingsPlansCommand, SavingsplansClient } from '@aws-sdk/client-savingsplans'
import { DescribeReservedDBInstancesCommand, RDSClient } from '@aws-sdk/client-rds'
import { DescribeReservedInstancesCommand, EC2Client } from '@aws-sdk/client-ec2'
import { createApiBudget } from '@finops/core'
import { queryCommitmentPeriods, queryCommitmentPeriodsWithDiagnostics } from './commitments'
import { listCommitments, monthlyReservationCost } from './inventory'

/**
 * Mocked, like every other AWS test here: Cost Explorer bills per request, so a
 * suite that reached the real API would charge the maintainer for each CI run.
 *
 * These matter more than most. The AWS commitment path cannot be exercised
 * against the maintainer's own account without spending money, so the mocks are
 * the only thing standing between a unit conversion error and a number somebody
 * renews a commitment on.
 */
const ce = mockClient(CostExplorerClient)
const sp = mockClient(SavingsplansClient)
const rds = mockClient(RDSClient)
const ec2 = mockClient(EC2Client)

const RANGE = { start: '2026-07-01', end: '2026-08-01' }

function budget(ceilingUsd = 1) {
  return createApiBudget({ ceilingUsd, costPerRequestUsd: 0.01 })
}

/** Empty responses for the three calls a test is not exercising. */
function silenceCostExplorer() {
  ce.on(GetSavingsPlansUtilizationCommand).resolves({})
  ce.on(GetSavingsPlansCoverageCommand).resolves({})
  ce.on(GetReservationUtilizationCommand).resolves({})
  ce.on(GetReservationCoverageCommand).resolves({})
}

beforeEach(() => {
  ce.reset()
  sp.reset()
  rds.reset()
  ec2.reset()
})

describe('queryCommitmentPeriods', () => {
  it('keeps coverage and utilization as separate ratios with different denominators', async () => {
    silenceCostExplorer()
    ce.on(GetSavingsPlansUtilizationCommand).resolves({
      SavingsPlansUtilizationsByTime: [
        {
          TimePeriod: { Start: '2026-07-01', End: '2026-08-01' },
          Utilization: { UsedCommitment: '900', UnusedCommitment: '100' },
          Savings: { NetSavings: '300' },
        },
      ],
    })
    ce.on(GetSavingsPlansCoverageCommand).resolves({
      SavingsPlansCoverages: [
        {
          TimePeriod: { Start: '2026-07-01', End: '2026-08-01' },
          Coverage: { SpendCoveredBySavingsPlans: '900', OnDemandCost: '600' },
        },
      ],
    })

    const [period] = await queryCommitmentPeriods(RANGE, 'monthly', { budget: budget() })

    // Utilization: used / bought = 900 / 1000.
    expect(period?.utilization).toBeCloseTo(0.9, 6)
    // Coverage: covered / eligible = 900 / 1500. A dashboard that reported one
    // as the other would tell you to buy more when you should buy less.
    expect(period?.coverage).toBeCloseTo(0.6, 6)
    expect(period?.unusedCommitment).toBe(100)
    expect(period?.uncoveredOnDemand).toBe(600)
    expect(period?.savings).toBe(300)
  })

  it('converts reservation hours into dollars before mixing them with Savings Plans', async () => {
    silenceCostExplorer()
    ce.on(GetReservationUtilizationCommand).resolves({
      UtilizationsByTime: [
        {
          TimePeriod: { Start: '2026-07-01', End: '2026-08-01' },
          Total: {
            UnusedHours: '250',
            TotalActualHours: '750',
            AmortizedRecurringFee: '400',
            AmortizedUpfrontFee: '0',
            NetRISavings: '120',
          },
        },
      ],
    })

    const [period] = await queryCommitmentPeriods(RANGE, 'monthly', { budget: budget() })

    // Reservations report utilization in hours and cost in money. Adding an hour
    // count to a dollar figure would produce a ratio with no meaning; the fee is
    // apportioned by the unused-hour share instead. 25% of $400 = $100.
    expect(period?.unusedCommitment).toBeCloseTo(100, 6)
    expect(period?.utilization).toBeCloseTo(0.75, 6)
    expect(period?.savings).toBe(120)
  })

  it('survives 100% utilization', async () => {
    // The exact response from account 571279452153 for 2026-07. A fully-used
    // plan is the *good* case, and the merge step reconstructed denominators by
    // inverting the ratio — `unused / (1 - 1)` — so it reported no commitment at
    // all and left utilization blank beside $318 of real savings. The seeded
    // estate never reaches 100%, so nothing caught it until live data did.
    silenceCostExplorer()
    ce.on(GetSavingsPlansUtilizationCommand).resolves({
      SavingsPlansUtilizationsByTime: [
        {
          TimePeriod: { Start: '2026-07-01', End: '2026-08-01' },
          Utilization: {
            TotalCommitment: '1105.584',
            UsedCommitment: '1105.584',
            UnusedCommitment: '0.0',
            UtilizationPercentage: '100',
          },
          Savings: { NetSavings: '317.7731031641' },
        },
      ],
    })

    const [period] = await queryCommitmentPeriods(RANGE, 'monthly', { budget: budget() })

    expect(period?.utilization).toBe(1)
    expect(period?.unusedCommitment).toBe(0)
    // The amount is carried, not inferred, so merging across accounts can sum it.
    expect(period?.committedAmount).toBeCloseTo(1105.584, 4)
    expect(period?.savings).toBeCloseTo(317.7731, 4)
  })

  it('reports whether Cost Explorer returned any reservation data', async () => {
    // Observed live: four active RDS reservations and `UtilizationsByTime: []`.
    // Without this the coverage and utilization figures are Savings-Plans-only
    // while the labels claim otherwise.
    silenceCostExplorer()
    const { reservationDataReturned } = await queryCommitmentPeriodsWithDiagnostics(
      RANGE,
      'monthly',
      { budget: budget() },
    )
    expect(reservationDataReturned).toBe(false)

    // Coverage alone does not count. This account returns reservation coverage
    // and an empty utilization, so an "either" check passed and the missing
    // reservation savings stayed hidden behind labels claiming to include them.
    ce.on(GetReservationCoverageCommand).resolves({
      CoveragesByTime: [
        {
          TimePeriod: { Start: '2026-07-01', End: '2026-08-01' },
          Total: { CoverageCost: { OnDemandCost: '10' } },
        },
      ],
    })
    const coverageOnly = await queryCommitmentPeriodsWithDiagnostics(RANGE, 'monthly', {
      budget: budget(),
    })
    expect(coverageOnly.reservationDataReturned).toBe(false)

    ce.on(GetReservationUtilizationCommand).resolves({
      UtilizationsByTime: [
        {
          TimePeriod: { Start: '2026-07-01', End: '2026-08-01' },
          Total: { AmortizedRecurringFee: '100', TotalActualHours: '700', UnusedHours: '0' },
        },
      ],
    })
    const withUtilization = await queryCommitmentPeriodsWithDiagnostics(RANGE, 'monthly', {
      budget: budget(),
    })
    expect(withUtilization.reservationDataReturned).toBe(true)
  })

  it('leaves a ratio undefined rather than reporting zero when nothing applied', async () => {
    silenceCostExplorer()
    ce.on(GetSavingsPlansCoverageCommand).resolves({
      SavingsPlansCoverages: [
        {
          TimePeriod: { Start: '2026-07-01', End: '2026-08-01' },
          Coverage: { SpendCoveredBySavingsPlans: '0', OnDemandCost: '0' },
        },
      ],
    })

    const [period] = await queryCommitmentPeriods(RANGE, 'monthly', { budget: budget() })

    // A month with nothing eligible has no coverage figure. Zero would read as
    // "you covered nothing", which is a problem that does not exist.
    expect(period?.coverage).toBeUndefined()
    expect(period?.utilization).toBeUndefined()
  })

  it('charges the budget for all four requests before making them', async () => {
    silenceCostExplorer()
    const api = budget()

    await queryCommitmentPeriods(RANGE, 'monthly', { budget: api })

    expect(api.requestCount).toBe(4)
    expect(api.spentUsd).toBeCloseTo(0.04, 6)
  })

  it('refuses rather than billing past the ceiling', async () => {
    silenceCostExplorer()
    const api = budget(0.02) // room for two requests, not four

    await expect(queryCommitmentPeriods(RANGE, 'monthly', { budget: api })).rejects.toMatchObject({
      kind: 'budget_exceeded',
    })
  })
})

describe('monthlyReservationCost', () => {
  it('prices a No Upfront reservation from RecurringCharges, not UsagePrice', () => {
    // The real shape from account 571279452153: UsagePrice is 0.0 and the rate
    // lives in RecurringCharges. Pricing on UsagePrice reported $0/month for
    // every reservation in the account — an expiry screen announcing that $0 of
    // cover is about to end is worse than no screen at all.
    const { monthly, hourly } = monthlyReservationCost({
      usagePrice: 0,
      fixedPrice: 0,
      recurringCharges: [{ amount: 0.256, frequency: 'Hourly' }],
      count: 2,
      durationSeconds: 31_536_000,
    })

    expect(hourly).toBeCloseTo(0.512, 6)
    expect(monthly).toBeCloseTo(0.512 * 730, 4)
    expect(monthly).toBeGreaterThan(0)
  })

  it('amortizes an All Upfront reservation instead of calling it free', () => {
    // All Upfront reports zero for both hourly fields. Ignoring FixedPrice would
    // make the reservation whose expiry frees the most cash look like it costs
    // nothing.
    const { monthly, hourly } = monthlyReservationCost({
      usagePrice: 0,
      fixedPrice: 1200,
      recurringCharges: [],
      count: 1,
      durationSeconds: 31_536_000,
    })

    expect(hourly).toBe(0)
    // A year's term at 730-hour months is 12 months.
    expect(monthly).toBeCloseTo(100, 0)
  })

  it('adds both halves of a Partial Upfront reservation', () => {
    const { monthly } = monthlyReservationCost({
      usagePrice: 0,
      fixedPrice: 600,
      recurringCharges: [{ amount: 0.1, frequency: 'Hourly' }],
      count: 1,
      durationSeconds: 31_536_000,
    })

    expect(monthly).toBeCloseTo(0.1 * 730 + 50, 0)
  })

  it('ignores a non-hourly recurring charge rather than treating it as hourly', () => {
    const { hourly } = monthlyReservationCost({
      recurringCharges: [{ amount: 100, frequency: 'Monthly' }],
      count: 1,
    })

    expect(hourly).toBe(0)
  })
})

describe('listCommitments', () => {
  it('reports what it could read when one service is denied', async () => {
    // An account with no EC2 reservations and an expiring Savings Plan must see
    // the Savings Plan, not an error about EC2.
    sp.on(DescribeSavingsPlansCommand).resolves({
      savingsPlans: [
        {
          savingsPlanId: 'sp-1',
          savingsPlanType: 'Compute',
          commitment: '1.486',
          paymentOption: 'No Upfront',
          productTypes: ['EC2', 'Fargate'],
          start: '2025-09-08T00:00:00Z',
          end: '2026-09-08T00:00:00Z',
        },
      ],
    })
    rds.on(DescribeReservedDBInstancesCommand).rejects(new Error('AccessDenied'))
    ec2.on(DescribeReservedInstancesCommand).resolves({ ReservedInstances: [] })

    const { commitments, failures } = await listCommitments({ region: 'ap-northeast-2' })

    expect(commitments).toHaveLength(1)
    expect(commitments[0]?.id).toBe('sp-1')
    // The hourly commitment is normalized to a month so plans and reservations
    // with different fulfillment intervals can be summed.
    expect(commitments[0]?.monthlyCommitment).toBeCloseTo(1.486 * 730, 4)
    expect(commitments[0]?.endDate).toBe('2026-09-08')
    expect(failures).toHaveLength(1)
    expect(failures[0]).toContain('RDS')
  })

  it('excludes commitments that are not active', async () => {
    sp.on(DescribeSavingsPlansCommand).resolves({ savingsPlans: [] })
    rds.on(DescribeReservedDBInstancesCommand).resolves({
      ReservedDBInstances: [
        {
          ReservedDBInstanceId: 'live',
          State: 'active',
          // Exactly what the real account returns for No Upfront.
          UsagePrice: 0.0,
          FixedPrice: 0.0,
          RecurringCharges: [{ RecurringChargeAmount: 0.256, RecurringChargeFrequency: 'Hourly' }],
          DBInstanceCount: 2,
          Duration: 31_536_000,
          StartTime: new Date('2025-09-08T00:00:00Z'),
        },
        {
          ReservedDBInstanceId: 'gone',
          State: 'retired',
          UsagePrice: 0.0,
          RecurringCharges: [{ RecurringChargeAmount: 0.256, RecurringChargeFrequency: 'Hourly' }],
          DBInstanceCount: 2,
          Duration: 31_536_000,
          StartTime: new Date('2024-09-08T00:00:00Z'),
        },
      ],
    })
    ec2.on(DescribeReservedInstancesCommand).resolves({ ReservedInstances: [] })

    const { commitments } = await listCommitments({ region: 'ap-northeast-2' })

    // A retired reservation is history. Including it turns the expiry list into
    // a log, and buries the one row that needs a decision.
    expect(commitments.map((c) => c.id)).toEqual(['live'])
    expect(commitments[0]?.endDate).toBe('2026-09-08')
    // Priced from RecurringCharges, so it is not zero.
    expect(commitments[0]?.monthlyCommitment).toBeCloseTo(0.512 * 730, 4)
  })

  it('orders by expiry so the nearest decision reads first', async () => {
    sp.on(DescribeSavingsPlansCommand).resolves({
      savingsPlans: [
        { savingsPlanId: 'later', commitment: '1', start: '2025-01-01T00:00:00Z', end: '2027-01-01T00:00:00Z' },
        { savingsPlanId: 'sooner', commitment: '1', start: '2025-01-01T00:00:00Z', end: '2026-09-08T00:00:00Z' },
      ],
    })
    rds.on(DescribeReservedDBInstancesCommand).resolves({ ReservedDBInstances: [] })
    ec2.on(DescribeReservedInstancesCommand).resolves({ ReservedInstances: [] })

    const { commitments } = await listCommitments({ region: 'ap-northeast-2' })

    expect(commitments.map((c) => c.id)).toEqual(['sooner', 'later'])
  })
})
