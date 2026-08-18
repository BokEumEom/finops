'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useTransition } from 'react'
import { COST_METRICS, SELECTABLE_COST_METRICS } from '@finops/focus'
import { RANGE_PRESETS } from '@/lib/ranges'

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
 */
export function FilterBar({
  showMetric = true,
  extra,
}: {
  showMetric?: boolean
  extra?: readonly {
    param: string
    label: string
    options: readonly FilterOption[]
    value: string
  }[]
}) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [isPending, startTransition] = useTransition()

  const setParam = useCallback(
    (key: string, value: string) => {
      const next = new URLSearchParams(params.toString())
      if (value) next.set(key, value)
      else next.delete(key)
      startTransition(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }))
    },
    [params, pathname, router],
  )

  const range = params.get('range') ?? '30d'
  const metric = params.get('metric') ?? 'EffectiveCost'
  const activeMetric = COST_METRICS[metric as keyof typeof COST_METRICS] ?? COST_METRICS.EffectiveCost

  return (
    <div className="filter-bar" style={{ opacity: isPending ? 0.62 : 1 }}>
      <label className="control">
        <span className="control-label">Period</span>
        <select value={range} onChange={(e) => setParam('range', e.target.value)}>
          {RANGE_PRESETS.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.label}
            </option>
          ))}
        </select>
      </label>

      {showMetric ? (
        <label className="control">
          <span className="control-label">Metric</span>
          <select value={metric} onChange={(e) => setParam('metric', e.target.value)}>
            {SELECTABLE_COST_METRICS.map((column) => (
              <option key={column} value={column}>
                {COST_METRICS[column].label}
              </option>
            ))}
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
          {activeMetric.description}
        </p>
      ) : null}
    </div>
  )
}
