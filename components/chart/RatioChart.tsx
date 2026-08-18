'use client'

import { useMemo, useState } from 'react'
import { formatPercent } from '@/lib/format'
import { useFormatters, useLocale } from '@/lib/i18n/client'
import { useChartWidth } from './use-chart-width'
import { ChartEmpty } from './ChartEmpty'
import { DEFAULT_FRAME } from './types'
import type { SeriesDef } from './types'

/**
 * Two or more ratios of the same kind, on one axis.
 *
 * This is deliberately *not* `TrendChart` with a second series bolted on.
 * `TrendChart` is one measure on a currency axis and says so; putting coverage
 * and utilization there would have meant either a second y-scale — the single
 * most common way a cost chart misleads — or percentages formatted as dollars.
 *
 * The rule that makes this legitimate: every series here is a **percentage of
 * something, sharing one 0–100% scale**. Coverage and utilization are directly
 * comparable in that frame. Two measures in different units would not be, and
 * would belong in two charts.
 */
export interface RatioSeries extends SeriesDef {
  /** Ratios 0..1, aligned to `periods` by index. `undefined` breaks the line. */
  readonly values: readonly (number | undefined)[]
}

export function RatioChart({
  periods,
  series,
  grain,
  height = DEFAULT_FRAME.height,
}: {
  periods: readonly string[]
  series: readonly RatioSeries[]
  grain: 'daily' | 'monthly'
  height?: number
}) {
  const fmt = useFormatters()
  const { t } = useLocale()
  const [ref, width] = useChartWidth()
  const [hover, setHover] = useState<number | null>(null)

  const { padLeft, padRight, padTop, padBottom } = DEFAULT_FRAME
  const plotWidth = Math.max(1, width - padLeft - padRight)
  const plotHeight = Math.max(1, height - padTop - padBottom)

  const geometry = useMemo(() => {
    // Fixed 0–100% scale, never data-driven. A percentage axis that rescales to
    // its own maximum makes 64% look like a full bar, which is the opposite of
    // what a coverage chart is for.
    const ticks = [0, 0.25, 0.5, 0.75, 1]
    const x = (i: number) =>
      padLeft + (periods.length <= 1 ? plotWidth / 2 : (plotWidth * i) / (periods.length - 1))
    const y = (v: number) => padTop + plotHeight - v * plotHeight
    return { ticks, x, y }
  }, [periods.length, padLeft, padTop, plotWidth, plotHeight])

  if (periods.length === 0 || series.length === 0) {
    return <ChartEmpty height={height} message={t.common.noData} />
  }

  const { ticks, x, y } = geometry
  const xTickStep = Math.max(1, Math.ceil(periods.length / (grain === 'monthly' ? 8 : 6)))

  return (
    <div className="chart-frame" ref={ref}>
      <svg
        className="chart-svg"
        width={width}
        height={height}
        role="img"
        aria-label={series.map((s) => s.key).join(' and ')}
        onMouseLeave={() => setHover(null)}
      >
        <g aria-hidden>
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y(tick)}
                y2={y(tick)}
                stroke="var(--grid)"
                strokeWidth={1}
                shapeRendering="crispEdges"
              />
              <text
                x={padLeft - 10}
                y={y(tick) + 4}
                textAnchor="end"
                fontSize={11}
                fill="var(--ink-muted)"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {formatPercent(tick, 0)}
              </text>
            </g>
          ))}
        </g>

        {series.map((s) => {
          // A gap in the data breaks the line rather than interpolating across
          // it: a month with nothing eligible has no coverage figure, and a
          // straight line through it would assert one.
          const segments: string[] = []
          let current: string[] = []

          s.values.forEach((value, i) => {
            if (value === undefined) {
              if (current.length > 1) segments.push(current.join(' '))
              current = []
              return
            }
            current.push(`${current.length === 0 ? 'M' : 'L'}${x(i)} ${y(value)}`)
          })
          if (current.length > 1) segments.push(current.join(' '))

          return (
            <g key={s.key}>
              {segments.map((path) => (
                <path
                  key={path.slice(0, 32)}
                  d={path}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
              {s.values.map((value, i) =>
                value === undefined ? null : (
                  <circle
                    key={`${s.key}-${periods[i]}`}
                    cx={x(i)}
                    cy={y(value)}
                    r={hover === i ? 4.5 : 0}
                    fill={s.color}
                    stroke="var(--surface)"
                    strokeWidth={2}
                  />
                ),
              )}
            </g>
          )
        })}

        <g aria-hidden>
          {periods.map((period, i) =>
            i % xTickStep === 0 || i === periods.length - 1 ? (
              <text
                key={period}
                x={x(i)}
                y={height - 10}
                textAnchor="middle"
                fontSize={11}
                fill="var(--ink-muted)"
              >
                {fmt.period(period, grain)}
              </text>
            ) : null,
          )}
        </g>

        {/* Hit targets wider than the marks, so hovering does not require aim. */}
        {periods.map((period, i) => (
          <rect
            key={`hit-${period}`}
            x={x(i) - plotWidth / Math.max(1, periods.length) / 2}
            y={padTop}
            width={plotWidth / Math.max(1, periods.length)}
            height={plotHeight}
            fill="transparent"
            onMouseEnter={() => setHover(i)}
          />
        ))}

        {hover !== null ? (
          <line
            x1={x(hover)}
            x2={x(hover)}
            y1={padTop}
            y2={padTop + plotHeight}
            stroke="var(--ink-muted)"
            strokeWidth={1}
            opacity={0.4}
            aria-hidden
          />
        ) : null}
      </svg>

      {hover !== null ? (
        <div className="chart-tooltip" style={{ left: x(hover), top: padTop }}>
          <div className="chart-tooltip-head">{fmt.period(periods[hover] ?? '', grain)}</div>
          {series.map((s) => (
            <div className="chart-tooltip-row" key={s.key}>
              <span className="swatch" style={{ background: s.color }} aria-hidden />
              <span>{s.key}</span>
              <span>
                {s.values[hover] === undefined ? '—' : formatPercent(s.values[hover] as number)}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/**
 * The table twin.
 *
 * Every chart in this project ships one, so no value is reachable only through
 * colour or only through a hover.
 */
export function RatioTableView({
  periods,
  series,
  grain,
  caption,
}: {
  periods: readonly string[]
  series: readonly RatioSeries[]
  grain: 'daily' | 'monthly'
  caption: string
}) {
  const fmt = useFormatters()

  return (
    <details className="table-view">
      <summary>{caption}</summary>
      <div className="table-wrap">
        <table className="data">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              <th scope="col">{caption}</th>
              {series.map((s) => (
                <th scope="col" key={s.key} style={{ textAlign: 'right' }}>
                  {s.key}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {periods.map((period, i) => (
              <tr key={period}>
                <td className="name">{fmt.period(period, grain)}</td>
                {series.map((s) => (
                  <td className="num" key={s.key}>
                    {s.values[i] === undefined ? '—' : formatPercent(s.values[i] as number)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}
