import { ProviderError } from '@finops/core'
import type { CostColumn, DimensionColumn, Filter, Grain } from '@finops/focus'

/**
 * FOCUS ↔ Azure Cost Management, and the places the two do not line up.
 *
 * Kept apart from the adapter for the same reason the AWS one is: the
 * translation is where a provider is most wrong and most testable, and a
 * mapping table reads as a list of claims that can each be checked.
 */

/**
 * FOCUS dimension → Cost Management dimension name.
 *
 * A column absent from this map is one this provider refuses to group by. That
 * refusal is the contract — `@finops/provider-conformance` asserts it — because
 * an adapter that answers an ungrouped total to a grouped question returns a
 * result that looks right and reconciles with nothing.
 *
 * Region maps twice on purpose, exactly as it does for AWS: Cost Management has
 * one location dimension and FOCUS distinguishes an id from a display name, so
 * both FOCUS columns resolve to it and the caller gets whichever Azure reports.
 */
export const DIMENSION_BY_COLUMN: Partial<Record<DimensionColumn, string>> = {
  ServiceName: 'ServiceName',
  SubAccountId: 'SubscriptionId',
  SubAccountName: 'SubscriptionName',
  RegionId: 'ResourceLocation',
  RegionName: 'ResourceLocation',
  ResourceId: 'ResourceId',
  ResourceType: 'ResourceType',
  ChargeCategory: 'ChargeType',
  PublisherName: 'PublisherType',
}

export function toAzureDimension(column: DimensionColumn): string {
  const dimension = DIMENSION_BY_COLUMN[column]
  if (!dimension) {
    throw new ProviderError(
      'unsupported',
      `Cost Management cannot group by "${column}". Groupable columns: ${Object.keys(DIMENSION_BY_COLUMN).join(', ')}.`,
    )
  }
  return dimension
}

/**
 * FOCUS cost column → the query `type`, not the aggregation name.
 *
 * This is the part of Azure that does not resemble Cost Explorer at all. AWS
 * picks amortized-versus-billed by naming a *metric*; Azure picks it by naming
 * the *dataset* and then sums one cost column either way. Getting it backwards
 * would produce a plausible number from the wrong ledger — the same class of
 * mistake as reading `AmortizedCost` where `NetAmortizedCost` was meant, which
 * the AWS adapter carries a test for.
 *
 * `ListCost` and `ContractedCost` are absent because the Query API does not
 * expose public or contracted rates at all; they live in the price sheet and in
 * FOCUS exports. Declaring them and returning actual cost would quietly make
 * every savings-rate figure on the dashboard read 0%.
 */
export const QUERY_TYPE_BY_COLUMN: Partial<Record<CostColumn, string>> = {
  EffectiveCost: 'AmortizedCost',
  BilledCost: 'ActualCost',
}

export function toGranularity(grain: Grain): string {
  return grain === 'monthly' ? 'Monthly' : 'Daily'
}

/**
 * The names Cost Management gives the date column.
 *
 * `UsageDate` is what the documented Daily examples return. Monthly responses
 * have been observed under `BillingMonth` on some scopes, and the response is
 * self-describing — columns arrive by name — so the parser looks for whichever
 * is present rather than assuming one. Assuming would fail as "no rows" against
 * exactly the scopes this project cannot test on.
 */
export const DATE_COLUMNS = ['UsageDate', 'BillingMonth', 'Date'] as const

/**
 * A bucket key, from either representation Azure uses.
 *
 * Daily rows carry a *number*, `20260731`, which is not a date and is not a
 * timestamp. Monthly rows carry an ISO datetime string. Both become the same
 * `YYYY-MM-DD` or `YYYY-MM` the rest of this codebase reads, because a chart
 * axis that has to know which provider answered is not an abstraction.
 */
export function toPeriod(value: unknown, grain: Grain): string | undefined {
  const iso = toIsoDate(value)
  if (iso === undefined) return undefined
  return grain === 'monthly' ? iso.slice(0, 7) : iso
}

function toIsoDate(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 10_000_000) {
    const text = String(value)
    return `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)}`
  }
  if (typeof value === 'string' && value.length >= 10) {
    const head = value.slice(0, 10)
    return /^\d{4}-\d{2}-\d{2}$/.test(head) ? head : undefined
  }
  return undefined
}

/** `1.2345` from whatever the row cell happens to be, or 0 — never `NaN`. */
export function parseAmount(value: unknown): number {
  const amount = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(amount) ? amount : 0
}

export interface AzureFilter {
  readonly and: readonly {
    readonly dimensions: { readonly name: string; readonly operator: string; readonly values: readonly string[] }
  }[]
}

/**
 * FOCUS filters → the Cost Management filter tree.
 *
 * `notIn` is refused rather than inverted. Cost Management's dimension operator
 * is a membership test, and the only way to express exclusion here would be to
 * enumerate every other value — which means an extra billed round trip, a
 * silently truncated list when there are more values than the page holds, and a
 * filter that starts including new services the day somebody creates one.
 */
export function toAzureFilter(filters: readonly Filter[]): AzureFilter | undefined {
  if (filters.length === 0) return undefined

  return {
    and: filters.map((filter) => {
      if (filter.operator !== 'in') {
        throw new ProviderError(
          'unsupported',
          `Cost Management cannot express a "${filter.operator}" filter on ${filter.column}. Ask for the values you want instead.`,
        )
      }

      return {
        dimensions: {
          name: toAzureDimension(filter.column),
          operator: 'In',
          values: filter.values,
        },
      }
    }),
  }
}

/**
 * The scope a connection names.
 *
 * Azure scopes are paths and there are half a dozen kinds — subscription,
 * resource group, management group, billing account, billing profile. Rather
 * than model the taxonomy, a connection id that already looks like a scope is
 * used verbatim, and a bare subscription id is expanded. An operator reading
 * their own Azure portal URL can paste either.
 */
export function toScope(id: string): string {
  const trimmed = id.trim()
  if (trimmed.length === 0) {
    throw new ProviderError('unsupported', 'This Azure connection has no subscription id or scope path.')
  }
  return trimmed.startsWith('/') ? trimmed : `/subscriptions/${trimmed}`
}
