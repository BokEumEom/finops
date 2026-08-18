import 'server-only'
import { DEFAULT_COST_METRIC, isCostColumn, type CostColumn, type DateRange, type Grain } from '@finops/focus'
import type { SourceMeta } from '@finops/core'
import { createFormatters, type Formatters } from './format'
import type { Dictionary } from './i18n/dictionaries/en'
import { getTranslation } from './i18n/server'
import type { Locale } from './i18n/locales'
import { getSource } from './source'
import { monthBounds, monthsIn, resolveViewRange } from './ranges'

export interface PageContext {
  readonly meta: SourceMeta
  readonly range: DateRange
  readonly grain: Grain
  readonly metric: CostColumn
  readonly rangeId: string
  readonly currency: string
  /** Resolved once per request, so no page has to negotiate language itself. */
  readonly locale: Locale
  readonly t: Dictionary
  /** Bound to this request's language and the dataset currency. */
  readonly fmt: Formatters
  /** Series to chart before folding the rest into "Other". */
  readonly topN: number
  /** Every finished month the source holds — the from~to control's options. */
  readonly months: readonly string[]
  /** The inclusive `YYYY-MM` bounds of the resolved range, for that control. */
  readonly bounds: { readonly from: string; readonly to: string }
}

export type SearchParams = Record<string, string | string[] | undefined>

/**
 * How many series to chart.
 *
 * `all` is capped rather than honoured literally: the categorical palette has
 * eight validated slots, and beyond about sixteen bands a stacked chart stops
 * being readable regardless of colour. The cap is applied here so no screen has
 * to remember it.
 */
const MAX_TOP_N = 16

function resolveTopN(raw: string | undefined): number {
  if (raw === 'all') return MAX_TOP_N
  const parsed = Number(raw)
  return Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, MAX_TOP_N) : 8
}

function first(params: SearchParams, key: string): string | undefined {
  const value = params[key]
  return Array.isArray(value) ? value[0] : value
}

/**
 * Resolve the shared view state every page needs.
 *
 * Ranges anchor to the dataset's last day rather than wall-clock today: billing
 * data always lags, so "last 30 days" measured from now would silently include
 * days that have no charges yet and understate every total.
 */
export async function getPageContext(searchParams: SearchParams): Promise<PageContext> {
  const [meta, translation] = await Promise.all([getSource().getMeta(), getTranslation()])
  const resolved = resolveViewRange(
    {
      range: first(searchParams, 'range'),
      from: first(searchParams, 'from'),
      to: first(searchParams, 'to'),
    },
    meta,
  )

  const requested = first(searchParams, 'metric')
  const metric: CostColumn =
    requested && isCostColumn(requested) ? requested : DEFAULT_COST_METRIC

  return {
    meta,
    range: resolved.range,
    grain: resolved.grain,
    metric,
    rangeId: resolved.id,
    currency: meta.currency,
    locale: translation.locale,
    t: translation.t,
    fmt: createFormatters(translation.locale, meta.currency),
    topN: resolveTopN(first(searchParams, 'top')),
    months: monthsIn(meta),
    bounds: monthBounds(resolved.range),
  }
}

/** Long-form result rows → one record per period, keyed by group value. */
export function pivot(
  rows: readonly { period: string; groups: Record<string, string>; cost: number }[],
  groupColumn: string,
): { period: string; values: Record<string, number> }[] {
  const byPeriod = new Map<string, Record<string, number>>()

  for (const row of rows) {
    const key = row.groups[groupColumn] ?? '(none)'
    const bucket = byPeriod.get(row.period) ?? {}
    bucket[key] = (bucket[key] ?? 0) + row.cost
    byPeriod.set(row.period, bucket)
  }

  return [...byPeriod.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([period, values]) => ({ period, values }))
}

/**
 * Keep the largest `limit` groups; fold the rest into one bucket.
 *
 * The provider can do this, and for a chart it should. But a *comparison* has to
 * see everything: with the top eight of this window diffed against all of the
 * last one, a service that stopped entirely fell out of the current top eight
 * and its disappearance — the largest decrease there is — never appeared. And
 * anything that survived only in the folded tail diffed against its own full
 * prior figure, inventing a drop that never happened.
 *
 * Folding here instead lets one unfiltered query serve both. It costs nothing:
 * the provider applies its own limit after the response is merged, so asking
 * without one is the same request.
 */
export function foldTopN(
  rows: readonly { period: string; groups: Record<string, string>; cost: number }[],
  groupColumn: string,
  limit: number,
  otherLabel: string,
): { period: string; groups: Record<string, string>; cost: number }[] {
  const keep = new Set(rank(rows, groupColumn).slice(0, limit).map((r) => r.key))

  return rows.map((row) => {
    const key = row.groups[groupColumn] ?? '(none)'
    return keep.has(key) ? row : { ...row, groups: { ...row.groups, [groupColumn]: otherLabel } }
  })
}

/** Collapse a grouped result to totals per group, descending. */
export function rank(
  rows: readonly { groups: Record<string, string>; cost: number }[],
  groupColumn: string,
): { key: string; cost: number }[] {
  const totals = new Map<string, number>()
  for (const row of rows) {
    const key = row.groups[groupColumn] ?? '(none)'
    totals.set(key, (totals.get(key) ?? 0) + row.cost)
  }
  return [...totals.entries()]
    .map(([key, cost]) => ({ key, cost }))
    .sort((a, b) => b.cost - a.cost)
}
