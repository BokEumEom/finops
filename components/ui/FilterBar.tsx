'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useTransition, type ReactNode } from 'react'
import { SELECTABLE_COST_METRICS, type CostColumn } from '@finops/focus'
import { useLocale } from '@/lib/i18n/client'
import { RANGE_PRESETS, yearOf } from '@/lib/ranges'

export interface FilterOption {
  readonly value: string
  readonly label: string
}

/**
 * One filter row above everything it scopes.
 *
 * Filters live in the URL rather than component state so a view is linkable —
 * "the thing I'm looking at" is the unit of collaboration in a cost review, and
 * a filter you cannot paste into Slack does not survive one.
 *
 * Language is deliberately *not* in the URL: a shared link should show the
 * recipient the same numbers in their own language, not in the sender's.
 */
export function FilterBar({
  showMetric = true,
  showTopN = false,
  /** Calendar years present in the data, so the two period controls agree. */
  years = [],
  extra,
  trailing,
}: {
  showMetric?: boolean
  /** Top-N selector, for screens that rank or stack by service. */
  showTopN?: boolean
  years?: readonly string[]
  extra?: readonly {
    param: string
    label: string
    options: readonly FilterOption[]
    value: string
  }[]
  /** A page-specific control, rendered in the same row. */
  trailing?: ReactNode
}) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [isPending, startTransition] = useTransition()
  const { t } = useLocale()

  const setParam = useCallback(
    (key: string, value: string) => {
      const next = new URLSearchParams(params.toString())
      if (value) next.set(key, value)
      else next.delete(key)
      startTransition(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }))
    },
    [params, pathname, router],
  )

  // Every id the chips can produce has to be an option here too. It was not, so
  // picking "2026년" left this select showing "Last 7 days" — two controls
  // describing the same state differently, which is worse than one control.
  const range = params.get('range') ?? '30d'
  const metric = (params.get('metric') ?? 'EffectiveCost') as CostColumn
  const activeMetric = SELECTABLE_COST_METRICS.includes(metric) ? metric : 'EffectiveCost'

  const metricDescriptions: Record<CostColumn, string> = {
    EffectiveCost: t.metrics.effectiveDescription,
    BilledCost: t.metrics.billedDescription,
    ListCost: t.metrics.listDescription,
    ContractedCost: t.metrics.contractedDescription,
  }

  return (
    <div className="filter-bar" style={{ opacity: isPending ? 0.62 : 1 }}>
      <label className="control">
        <span className="control-label">{t.filters.period}</span>
        <select value={range} onChange={(e) => setParam('range', e.target.value)}>
          {RANGE_PRESETS.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {t.ranges[preset.id]}
            </option>
          ))}
          {years.map((id) => (
            <option key={id} value={id}>
              {t.filtersExtra.year(yearOf(id) ?? id)}
            </option>
          ))}
        </select>
      </label>

      {showMetric ? (
        <label className="control">
          <span className="control-label">{t.filters.metric}</span>
          <select value={metric} onChange={(e) => setParam('metric', e.target.value)}>
            {SELECTABLE_COST_METRICS.map((column) => (
              <option key={column} value={column}>
                {t.metrics[column]}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {showTopN ? (
        <label className="control">
          <span className="control-label">{t.filtersExtra.topN}</span>
          <select
            value={params.get('top') ?? '8'}
            onChange={(e) => setParam('top', e.target.value)}
          >
            {['5', '8', '10', '15'].map((n) => (
              <option key={n} value={n}>
                Top {n}
              </option>
            ))}
            <option value="all">{t.filtersExtra.all}</option>
          </select>
        </label>
      ) : null}

      {extra?.map((filter) => (
        <label className="control" key={filter.param}>
          <span className="control-label">{filter.label}</span>
          <select
            value={filter.value}
            onChange={(e) => setParam(filter.param, e.target.value)}
          >
            {filter.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      ))}

      {trailing}

      {showMetric ? (
        <p
          style={{
            margin: 0,
            marginLeft: 'auto',
            fontSize: 12,
            color: 'var(--ink-muted)',
            maxWidth: '46ch',
            textAlign: 'right',
          }}
        >
          {metricDescriptions[activeMetric]}
        </p>
      ) : null}
    </div>
  )
}
