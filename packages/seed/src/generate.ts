import type { FocusRow } from '@finops/focus'
import { ACCOUNTS, ANOMALIES, TEAMS } from './catalog'
import { addDays, eachDay, startOfMonth, startOfNextMonth, toIsoDate } from './dates'
import { createRng } from './random'
import { END_ANCHOR, buildSeries, dailyCost, toCharges } from './series'

export interface SeedBudget {
  readonly id: string
  readonly name: string
  readonly scope: 'account' | 'team'
  readonly scopeValue: string
  readonly monthlyLimit: number
}

export interface SeedAnomalyRecord {
  readonly id: string
  readonly detectedOn: string
  readonly startDate: string
  readonly endDate: string
  readonly accountName: string
  readonly serviceName: string
  readonly impact: number
  readonly baseline: number
  readonly cause: string
}

export interface Dataset {
  readonly rows: readonly FocusRow[]
  readonly budgets: readonly SeedBudget[]
  readonly anomalies: readonly SeedAnomalyRecord[]
  readonly meta: {
    readonly seed: number
    readonly startDate: string
    readonly endDate: string
    readonly generatedFor: string
  }
}

export interface GenerateOptions {
  readonly seed?: number
  /**
   * The dataset's last day (exclusive). Defaults to today so the dashboard looks
   * current; tests pin it so output is byte-identical across runs.
   */
  readonly endDate?: Date
  readonly months?: number
}

const DEFAULT_SEED = 20260818

export function generateDataset(options: GenerateOptions = {}): Dataset {
  const seed = options.seed ?? DEFAULT_SEED
  const months = options.months ?? 13

  const end = options.endDate ?? new Date(`${toIsoDate(new Date())}T00:00:00.000Z`)
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - (months - 1), 1))

  END_ANCHOR.value = end

  const rng = createRng(seed)
  const series = buildSeries(rng)
  const days = eachDay(start, end)

  const rows: FocusRow[] = []
  /** Covered effective cost per `${accountId}|${YYYY-MM-DD}`, balanced by a Purchase row. */
  const commitmentByAccountDay = new Map<string, number>()

  for (const s of series) {
    for (const day of days) {
      const { cost } = dailyCost(s, day, start, rng)
      if (cost <= 0.005) continue

      const { rows: charges, coveredEffective } = toCharges(s, day, cost, rng)
      rows.push(...charges)

      if (coveredEffective > 0) {
        const key = `${s.account.id}|${toIsoDate(day)}`
        commitmentByAccountDay.set(key, (commitmentByAccountDay.get(key) ?? 0) + coveredEffective)
      }
    }
  }

  rows.push(...buildCommitmentPurchases(commitmentByAccountDay))

  return {
    rows,
    budgets: buildBudgets(rows),
    anomalies: buildAnomalyRecords(end),
    meta: {
      seed,
      startDate: toIsoDate(start),
      endDate: toIsoDate(end),
      generatedFor: 'Acme Delivery — synthetic FOCUS 1.2 dataset',
    },
  }
}

/**
 * One `Purchase` charge per account per day, billed for exactly the effective
 * cost the commitments delivered that day.
 *
 * Daily rather than monthly because a no-upfront Savings Plan bills hourly — and
 * because a once-a-month lump would put a false spike on the 1st of every daily
 * billed-cost chart.
 *
 * This is what makes billed and effective cost reconcile across a period while
 * differing sharply per service — the situation that breaks naive dashboards and
 * the reason this project defaults to effective cost.
 */
function buildCommitmentPurchases(byAccountDay: ReadonlyMap<string, number>): FocusRow[] {
  const rows: FocusRow[] = []

  for (const [key, amount] of byAccountDay) {
    const [accountId, day] = key.split('|')
    if (!accountId || !day || amount <= 0) continue

    const account = ACCOUNTS.find((a) => a.id === accountId)
    if (!account) continue

    const dayStart = new Date(`${day}T00:00:00.000Z`)
    const monthStart = startOfMonth(dayStart)
    const monthEnd = startOfNextMonth(dayStart)

    rows.push({
      BillingAccountId: '100000000001',
      BillingAccountName: 'Acme Delivery (Payer)',
      SubAccountId: account.id,
      SubAccountName: account.name,
      BillingPeriodStart: toIsoDate(monthStart),
      BillingPeriodEnd: toIsoDate(monthEnd),
      ChargePeriodStart: toIsoDate(dayStart),
      ChargePeriodEnd: toIsoDate(addDays(dayStart, 1)),
      BilledCost: Math.round(amount * 100) / 100,
      EffectiveCost: 0,
      ListCost: 0,
      ContractedCost: Math.round(amount * 100) / 100,
      BillingCurrency: 'USD',
      ServiceName: 'Savings Plans',
      ServiceCategory: 'Other',
      SkuId: 'SP-COMPUTE-1YR-NOUPFRONT',
      ChargeCategory: 'Purchase',
      ChargeDescription: 'Compute Savings Plan recurring fee',
      RegionId: '',
      RegionName: '',
      ResourceId: '',
      ResourceName: '',
      ResourceType: 'Savings Plan',
      PricingQuantity: 0,
      PricingUnit: 'USD',
      CommitmentDiscountId: `sp-${account.id}-compute`,
      CommitmentDiscountType: 'Spend',
      CommitmentDiscountStatus: null,
      ProviderName: 'AWS',
      PublisherName: 'AWS',
      InvoiceIssuerName: 'AWS',
      Tags: {},
    })
  }

  return rows
}

/**
 * Budgets sized against the most recent complete month, so they sit close enough
 * to actuals that the screen shows a mix of comfortable, tight, and breached.
 */
function buildBudgets(rows: readonly FocusRow[]): SeedBudget[] {
  const rng = createRng(97531)
  const byAccount = new Map<string, number>()
  const byTeam = new Map<string, number>()

  const months = [...new Set(rows.map((r) => r.BillingPeriodStart))].sort()
  const lastComplete = months[months.length - 2]
  if (!lastComplete) return []

  for (const row of rows) {
    if (row.BillingPeriodStart !== lastComplete) continue
    byAccount.set(row.SubAccountName, (byAccount.get(row.SubAccountName) ?? 0) + row.EffectiveCost)
    const team = row.Tags['team']
    if (team) byTeam.set(team, (byTeam.get(team) ?? 0) + row.EffectiveCost)
  }

  const budgets: SeedBudget[] = []

  for (const [accountName, actual] of byAccount) {
    budgets.push({
      id: `budget-account-${accountName}`,
      name: `${accountName} monthly`,
      scope: 'account',
      scopeValue: accountName,
      monthlyLimit: roundTo(actual * rng.between(0.9, 1.25), 500),
    })
  }

  for (const [teamId, actual] of byTeam) {
    const team = TEAMS.find((t) => t.id === teamId)
    budgets.push({
      id: `budget-team-${teamId}`,
      name: `${team?.name ?? teamId} monthly`,
      scope: 'team',
      scopeValue: teamId,
      monthlyLimit: roundTo(actual * rng.between(0.85, 1.3), 250),
    })
  }

  return budgets
}

function buildAnomalyRecords(end: Date): SeedAnomalyRecord[] {
  const rng = createRng(24680)

  return ANOMALIES.map((anomaly, index) => {
    const startDate = addDays(end, -anomaly.daysAgo)
    const endDate = addDays(startDate, anomaly.durationDays)
    const baseline = rng.between(80, 620)
    const impact = baseline * (anomaly.multiplier - 1) * anomaly.durationDays

    return {
      id: `anomaly-${index + 1}`,
      // Detected the day after onset — matching the lag of a real daily monitor.
      detectedOn: toIsoDate(addDays(startDate, 1)),
      startDate: toIsoDate(startDate),
      endDate: toIsoDate(endDate),
      accountName: anomaly.accountName,
      serviceName: anomaly.serviceName,
      impact: Math.round(impact * 100) / 100,
      baseline: Math.round(baseline * 100) / 100,
      cause: anomaly.cause,
    }
  }).sort((a, b) => b.startDate.localeCompare(a.startDate))
}

function roundTo(value: number, step: number): number {
  return Math.max(step, Math.round(value / step) * step)
}
