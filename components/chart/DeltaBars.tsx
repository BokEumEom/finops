'use client'

import { useState } from 'react'
import { formatSignedPercent } from '@/lib/format'
import { useFormatters, useLocale } from '@/lib/i18n/client'
import { useChartWidth } from './use-chart-width'
import { ChartEmpty } from './ChartEmpty'

/**
 * Period-over-period change, as bars either side of a zero line.
 *
 * Diverging by sign, not by rank: increase takes the warm pole, decrease the
 * cool one, and the zero line is drawn on top of the bars so it is never
 * ambiguous which side a short bar is on.
 *
 * The axis is symmetric around zero even when the data is not. A +180% month
 * next to a −4% month would otherwise render the −4% as a bar of the same
 * visual weight, which is exactly backwards.
 */
export interface DeltaDatum {
  readonly period: string
  /** Change against the previous period, as a ratio. `undefined` = no prior. */
  readonly change?: number
  readonly current: number
  readonly previous?: number
}

const DEFAULT_HEIGHT = 200
const PAD = { left: 68, right: 14, top: 14, bottom: 28 }

export function DeltaBars({
  data,
  grain,
  currency,
  selected,
  onSelect,
  height = DEFAULT_HEIGHT,
}: {
  data: readonly DeltaDatum[]
  grain: 'daily' | 'monthly'
  currency: string
  /** Set when the chart shares a row with a taller card, so neither leaves a void. */
  height?: number
  /** Period the rest of the page is scoped to, highlighted here. */
  selected?: string
  onSelect?: (period: string) => void
}) {
  const fmt = useFormatters(currency)
  const { t } = useLocale()
  const [ref, width] = useChartWidth()
  const [hover, setHover] = useState<number | null>(null)

  const points = data.filter((d) => d.change !== undefined)
  if (points.length === 0) return <ChartEmpty height={height} message={t.changes.noPrior} />

  const plotWidth = Math.max(1, width - PAD.left - PAD.right)
  const plotHeight = height - PAD.top - PAD.bottom

  // Symmetric scale: a small decrease must not look like a large one because it
  // happened to be the only negative bar.
  const extent = Math.max(...points.map((d) => Math.abs(d.change ?? 0)), 0.05)
  const zeroY = PAD.top + plotHeight / 2
  const y = (v: number) => zeroY - (v / extent) * (plotHeight / 2)

  const slot = plotWidth / points.length
  const barWidth = Math.min(34, Math.max(4, slot * 0.62))
  const x = (i: number) => PAD.left + slot * i + slot / 2

  const ticks = [extent, extent / 2, 0, -extent / 2, -extent]
  const labelStep = Math.max(1, Math.ceil(points.length / (grain === 'monthly' ? 10 : 7)))

  return (
    <div className="chart-frame" ref={ref}>
      <svg
        className="chart-svg"
        width={width}
        height={height}
        role="img"
        aria-label="Period-over-period change"
        onMouseLeave={() => setHover(null)}
      >
        <g aria-hidden>
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={PAD.left}
                x2={width - PAD.right}
                y1={y(tick)}
                y2={y(tick)}
                stroke="var(--grid)"
                strokeWidth={1}
                shapeRendering="crispEdges"
              />
              <text
                x={PAD.left - 8}
                y={y(tick) + 4}
                textAnchor="end"
                fontSize={11}
                fill="var(--ink-muted)"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {formatSignedPercent(tick, 0)}
              </text>
            </g>
          ))}
        </g>

        {points.map((datum, i) => {
          const change = datum.change ?? 0
          const top = change >= 0 ? y(change) : zeroY
          const barHeight = Math.max(2, Math.abs(y(change) - zeroY))
          const isSelected = selected === datum.period

          return (
            <g key={datum.period}>
              <rect
                x={x(i) - barWidth / 2}
                y={top}
                width={barWidth}
                height={barHeight}
                rx={2}
                fill={change >= 0 ? 'var(--series-8)' : 'var(--series-1)'}
                opacity={hover === null || hover === i ? 1 : 0.5}
                stroke={isSelected ? 'var(--ink)' : 'none'}
                strokeWidth={isSelected ? 1.5 : 0}
              />
              <rect
                x={x(i) - slot / 2}
                y={PAD.top}
                width={slot}
                height={plotHeight}
                fill="transparent"
                style={{ cursor: onSelect ? 'pointer' : 'default' }}
                onMouseEnter={() => setHover(i)}
                onClick={() => onSelect?.(datum.period)}
              />
            </g>
          )
        })}

        {/* Drawn last so it sits above the bars and the sign is never in doubt. */}
        <line
          x1={PAD.left}
          x2={width - PAD.right}
          y1={zeroY}
          y2={zeroY}
          stroke="var(--ink-muted)"
          strokeWidth={1}
          shapeRendering="crispEdges"
          aria-hidden
        />

        <g aria-hidden>
          {points.map((datum, i) =>
            i % labelStep === 0 || i === points.length - 1 ? (
              <text
                key={datum.period}
                x={x(i)}
                y={height - 9}
                textAnchor="middle"
                fontSize={11}
                fill="var(--ink-muted)"
              >
                {fmt.period(datum.period, grain)}
              </text>
            ) : null,
          )}
        </g>
      </svg>

      {hover !== null && points[hover] ? (
        <div className="chart-tooltip" style={{ left: x(hover), top: PAD.top }}>
          <div className="chart-tooltip-head">{fmt.period(points[hover].period, grain)}</div>
          <div className="chart-tooltip-row">
            <span
              className="swatch"
              style={{
                background:
                  (points[hover].change ?? 0) >= 0 ? 'var(--series-8)' : 'var(--series-1)',
              }}
              aria-hidden
            />
            <span>{formatSignedPercent(points[hover].change ?? 0)}</span>
            <span>{fmt.currency(points[hover].current)}</span>
          </div>
        </div>
      ) : null}
    </div>
  )
}
