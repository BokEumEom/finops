'use client'

import { useFormatters } from '@/lib/i18n/client'
import { useChartWidth } from './use-chart-width'
import type { SeriesDef } from './types'

/**
 * One small chart per service, all on the same money axis.
 *
 * This exists because a stacked column chart cannot answer "is this service
 * getting worse". Only the bottom band sits on a flat baseline; every band above
 * it rides on the ones below, so its shape is the sum's shape and not its own.
 * Stacking is right for composition and wrong for trend, and the two questions
 * get asked in the same breath.
 *
 * **The shared axis is the whole point.** Per-panel scaling would make a $40
 * service and a $4,000 service draw identical mountains, which is the most
 * flattering possible lie about a small line item.
 */
export interface MultipleSeries extends SeriesDef {
  readonly values: readonly number[]
  readonly total: number
}

const PANEL_HEIGHT = 78
const PAD = { left: 0, right: 0, top: 10, bottom: 4 }

export function SmallMultiples({
  periods,
  series,
  grain,
  currency,
  columns = 1,
}: {
  periods: readonly string[]
  series: readonly MultipleSeries[]
  grain: 'daily' | 'monthly'
  currency: string
  columns?: number
}) {
  const fmt = useFormatters(currency)
  const [ref, width] = useChartWidth()

  if (series.length === 0 || periods.length === 0) {
    return (
      <p style={{ color: 'var(--ink-muted)', fontSize: 13, margin: 0 }}>
        No services in this period.
      </p>
    )
  }

  // One ceiling for every panel.
  const max = Math.max(...series.flatMap((s) => s.values), 0) || 1
  const panelWidth = Math.max(1, width / columns - 12)
  const plotHeight = PANEL_HEIGHT - PAD.top - PAD.bottom

  return (
    <div
      ref={ref}
      style={{ display: 'grid', gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: 12 }}
    >
      {series.map((s) => {
        const x = (i: number) =>
          periods.length <= 1 ? panelWidth / 2 : (panelWidth * i) / (periods.length - 1)
        const y = (v: number) => PAD.top + plotHeight - (v / max) * plotHeight
        const line = s.values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i)} ${y(v)}`).join(' ')
        const area = `${line} L${x(s.values.length - 1)} ${PAD.top + plotHeight} L${x(0)} ${PAD.top + plotHeight} Z`
        const last = s.values[s.values.length - 1] ?? 0
        const first = s.values[0] ?? 0

        return (
          <div key={s.key}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'baseline',
                gap: 8,
                marginBottom: 2,
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                <span className="swatch" style={{ background: s.color }} aria-hidden />
                <span
                  style={{
                    fontSize: 12.5,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                  title={s.key}
                >
                  {s.key}
                </span>
              </span>
              <span
                style={{ fontSize: 12.5, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}
              >
                {fmt.currency(s.total)}
              </span>
            </div>

            <svg
              width={panelWidth}
              height={PANEL_HEIGHT}
              role="img"
              aria-label={`${s.key}: ${fmt.currency(first)} to ${fmt.currency(last)}`}
              style={{ display: 'block', overflow: 'visible' }}
            >
              <path d={area} fill={s.color} opacity={0.1} />
              <path
                d={line}
                fill="none"
                stroke={s.color}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle
                cx={x(s.values.length - 1)}
                cy={y(last)}
                r={3.5}
                fill={s.color}
                stroke="var(--surface)"
                strokeWidth={2}
              />
            </svg>
          </div>
        )
      })}

      <p
        style={{
          gridColumn: '1 / -1',
          margin: '2px 0 0',
          fontSize: 11.5,
          color: 'var(--ink-muted)',
        }}
      >
        {fmt.period(periods[0] ?? '', grain)} — {fmt.period(periods[periods.length - 1] ?? '', grain)} ·{' '}
        {fmt.currency(max)}
      </p>
    </div>
  )
}
