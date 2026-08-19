import type { FocusRow } from '@finops/focus'
import {
  ACCOUNTS,
  ANOMALIES,
  ENVIRONMENTS_BY_ACCOUNT,
  REGION_NAMES,
  SERVICES,
  TEAMS,
  type SeedAccount,
  type SeedService,
} from './catalog'
import { addDays, dayOfWeek, monthsBetween, toIsoDate } from './dates'
import type { Rng } from './random'

/**
 * A resource that emits charges every day. Building these up front — rather than
 * inventing a resource per row — is what makes tags, teams, and resource IDs
 * stable across the whole time series, which is in turn what makes the Coverage
 * and Allocation screens meaningful.
 */
export interface Series {
  readonly account: SeedAccount
  readonly service: SeedService
  readonly regionId: string
  readonly resourceId: string
  readonly resourceName: string
  readonly tags: Readonly<Record<string, string>>
  /** Per-resource multiplier, so resources within a service differ in size. */
  readonly weight: number
}

/** Which services appear in which account. Not every account runs everything. */
function servicesForAccount(account: SeedAccount, rng: Rng): readonly SeedService[] {
  if (account.name === 'acme-prod') return SERVICES
  if (account.name === 'acme-staging') {
    return SERVICES.filter((s) => s.category !== 'AI and Machine Learning' && rng.chance(0.7))
  }
  if (account.name === 'acme-data-platform') {
    return SERVICES.filter(
      (s) =>
        s.category === 'Analytics' ||
        s.category === 'Storage' ||
        s.category === 'AI and Machine Learning' ||
        s.category === 'Databases' ||
        rng.chance(0.35),
    )
  }
  // Legacy: a handful of forgotten resources.
  return SERVICES.filter(() => rng.chance(0.28))
}

function teamForService(service: SeedService, rng: Rng): string {
  const owners = TEAMS.filter((t) => t.owns.includes(service.category))
  return owners.length > 0 ? rng.pick(owners).id : 'platform'
}

function shortName(serviceName: string): string {
  return serviceName
    .replace(/^(Amazon|AWS|Elastic)\s+/, '')
    .split(/\s+/)
    .map((w) => w.slice(0, 3).toLowerCase())
    .join('')
    .slice(0, 12)
}

/**
 * Tags are assigned per resource with a compliance probability, and partial
 * tagging is modelled deliberately: real estates are rarely all-or-nothing, and
 * a Coverage screen that only ever sees fully-tagged or fully-untagged resources
 * would not surface the case that actually costs teams money.
 */
function buildTags(
  account: SeedAccount,
  service: SeedService,
  team: string,
  rng: Rng,
): Record<string, string> {
  const env = ENVIRONMENTS_BY_ACCOUNT[account.name] ?? 'unknown'

  if (rng.chance(account.tagCompliance)) {
    return { team, service: shortName(service.name), env }
  }
  if (rng.chance(0.45)) {
    // Partially tagged — the most common real-world failure.
    return rng.chance(0.5) ? { team } : { env }
  }
  return {}
}

export function buildSeries(rng: Rng): readonly Series[] {
  const series: Series[] = []

  for (const account of ACCOUNTS) {
    for (const service of servicesForAccount(account, rng)) {
      const regions = account.regions.filter((_, i) => i === 0 || rng.chance(0.45))
      const perRegion = Math.max(1, Math.round((service.resourceCount * account.scale) / regions.length))

      for (const regionId of regions) {
        for (let i = 0; i < perRegion; i += 1) {
          const team = teamForService(service, rng)
          const short = shortName(service.name)
          const resourceName = `${short}-${team}-${regionId.split('-').pop()}-${i + 1}`

          series.push({
            account,
            service,
            regionId,
            resourceId: `arn:aws:${short}:${regionId}:${account.id}:${service.resourceType.toLowerCase().replace(/\s+/g, '-')}/${resourceName}`,
            resourceName,
            tags: buildTags(account, service, team, rng),
            weight: rng.between(0.45, 1.75),
          })
        }
      }
    }
  }

  return series
}

/** Weekday traffic pattern: a delivery platform peaks Friday and Saturday. */
const WEEKDAY_FACTOR = [0.88, 0.94, 0.96, 0.98, 1.02, 1.18, 1.12] as const

/**
 * Cost for one series on one day, before the commitment split.
 *
 * Combines four independent effects so the charts show the shapes a FinOps
 * practitioner actually looks for: weekly seasonality, compound growth, random
 * noise, and discrete incidents.
 */
export function dailyCost(
  s: Series,
  day: Date,
  startDate: Date,
  rng: Rng,
): { cost: number; anomalyCause: string | null } {
  const weekday = WEEKDAY_FACTOR[dayOfWeek(day)] ?? 1
  const seasonality = 1 + (weekday - 1) * s.service.elasticity

  const monthsElapsed = monthsBetween(startDate, day)
  const growth = (1 + s.service.monthlyGrowth) ** monthsElapsed

  const noise = 1 + rng.jitter(0.09)

  let multiplier = 1
  let anomalyCause: string | null = null
  for (const anomaly of ANOMALIES) {
    if (s.account.name !== anomaly.accountName || s.service.name !== anomaly.serviceName) continue
    const anomalyStart = addDays(END_ANCHOR.value, -anomaly.daysAgo)
    const anomalyEnd = addDays(anomalyStart, anomaly.durationDays)
    if (day >= anomalyStart && day < anomalyEnd) {
      multiplier *= anomaly.multiplier
      anomalyCause = anomaly.cause
    }
  }

  const base = (s.service.baseDailyCost / Math.max(1, s.service.resourceCount)) * s.weight
  const cost = base * s.account.scale * seasonality * growth * noise * multiplier

  return { cost: Math.max(0, cost), anomalyCause }
}

/**
 * The dataset's "today". Set once by the generator so anomaly windows land at a
 * known offset from the end of the series.
 */
export const END_ANCHOR: { value: Date } = { value: new Date(0) }

/** Negotiated enterprise discount applied to on-demand usage. */
const EDP_DISCOUNT = 0.06

/** How much a commitment saves versus on-demand for the covered portion. */
const COMMITMENT_SAVINGS_RATE = 0.31

/**
 * Split one day's cost into FOCUS charge rows.
 *
 * A commitment-covered hour and an on-demand hour are different charges with
 * different accounting, and collapsing them is precisely the mistake that makes
 * unblended-cost dashboards misattribute. Covered usage carries no billed cost —
 * the commitment was already paid for — but it does carry an effective cost,
 * which is what the workload actually consumed.
 */
/**
 * The team that renamed itself, and the date it did.
 *
 * Deliberate, like the commitment cliff: a seeded estate where nothing is ever
 * renamed cannot demonstrate the failure the mapping layer exists for. Grouping
 * on the raw tag value splits `payments` and `billing` into two rows that never
 * rejoin, and no report can tell that the second continues the first. With
 * `data/org-mapping.csv` loaded they resolve to one entity.
 */
export const RENAME = { from: 'payments', to: 'billing', on: '2026-05-01' } as const

/** Tags as they were written on a given day. */
function tagsOn(tags: Record<string, string>, day: Date): Record<string, string> {
  if (tags['team'] !== RENAME.from || toIsoDate(day) < RENAME.on) return tags
  return { ...tags, team: RENAME.to }
}

export function toCharges(
  s: Series,
  day: Date,
  cost: number,
  rng: Rng,
): { rows: FocusRow[]; coveredEffective: number } {
  const nextDay = addDays(day, 1)
  const monthStart = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1))
  const monthEnd = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 1))

  const common = {
    BillingAccountId: '100000000001',
    BillingAccountName: 'Acme Delivery (Payer)',
    SubAccountId: s.account.id,
    SubAccountName: s.account.name,
    BillingPeriodStart: toIsoDate(monthStart),
    BillingPeriodEnd: toIsoDate(monthEnd),
    ChargePeriodStart: toIsoDate(day),
    ChargePeriodEnd: toIsoDate(nextDay),
    BillingCurrency: 'USD',
    ServiceName: s.service.name,
    ServiceCategory: s.service.category,
    SkuId: `${shortName(s.service.name).toUpperCase()}-${s.service.pricingUnit.slice(0, 4).toUpperCase()}`,
    RegionId: s.regionId,
    RegionName: REGION_NAMES[s.regionId] ?? s.regionId,
    ResourceId: s.resourceId,
    ResourceName: s.resourceName,
    ResourceType: s.service.resourceType,
    PricingUnit: s.service.pricingUnit,
    ProviderName: 'AWS',
    PublisherName: 'AWS',
    InvoiceIssuerName: 'AWS',
    Tags: tagsOn(s.tags, day),
  } as const

  const rows: FocusRow[] = []
  const coverage = s.service.commitmentCoverage
  const listCovered = cost * coverage
  const listOnDemand = cost - listCovered

  if (listOnDemand > 0.005) {
    const contracted = listOnDemand * (1 - EDP_DISCOUNT)
    rows.push({
      ...common,
      ChargeCategory: 'Usage',
      ChargeDescription: `${s.service.resourceType} usage (on-demand)`,
      BilledCost: round(contracted),
      EffectiveCost: round(contracted),
      ListCost: round(listOnDemand),
      ContractedCost: round(contracted),
      PricingQuantity: round(listOnDemand / unitPrice(s), 4),
      CommitmentDiscountId: null,
      CommitmentDiscountType: null,
      CommitmentDiscountStatus: null,
    })
  }

  let coveredEffective = 0
  if (listCovered > 0.005) {
    const amortized = listCovered * (1 - COMMITMENT_SAVINGS_RATE)
    coveredEffective = amortized
    rows.push({
      ...common,
      ChargeCategory: 'Usage',
      ChargeDescription: `${s.service.resourceType} usage (commitment applied)`,
      // Paid for by the commitment purchase, so nothing is billed on this row.
      BilledCost: 0,
      EffectiveCost: round(amortized),
      ListCost: round(listCovered),
      ContractedCost: round(listCovered * (1 - EDP_DISCOUNT)),
      PricingQuantity: round(listCovered / unitPrice(s), 4),
      CommitmentDiscountId: `sp-${s.account.id}-${s.service.category.toLowerCase().replace(/\s+/g, '-')}`,
      CommitmentDiscountType: 'Spend',
      CommitmentDiscountStatus: 'Used',
    })

    // Commitments are bought ahead of demand, so some of it goes unused. This is
    // real money with no workload behind it, and it needs to be visible.
    const wasteRate = rng.between(0.01, 0.07)
    const unused = amortized * wasteRate
    if (unused > 0.005) {
      coveredEffective += unused
      rows.push({
        ...common,
        ChargeCategory: 'Usage',
        ChargeDescription: 'Unused commitment',
        ResourceId: '',
        ResourceName: '',
        BilledCost: 0,
        EffectiveCost: round(unused),
        ListCost: 0,
        ContractedCost: 0,
        PricingQuantity: 0,
        CommitmentDiscountId: `sp-${s.account.id}-${s.service.category.toLowerCase().replace(/\s+/g, '-')}`,
        CommitmentDiscountType: 'Spend',
        CommitmentDiscountStatus: 'Unused',
        Tags: {},
      })
    }
  }

  return { rows, coveredEffective }
}

function unitPrice(s: Series): number {
  // A stable pseudo-price per unit, so PricingQuantity is internally consistent.
  return 0.02 + (s.service.name.length % 7) * 0.011
}

function round(value: number, digits = 6): number {
  const f = 10 ** digits
  return Math.round(value * f) / f
}
