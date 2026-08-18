'use client'

import { useMemo, useState } from 'react'
import { ticksFor } from '@/lib/format'
import { useFormatters, useLocale } from '@/lib/i18n/client'
import { useChartWidth } from './use-chart-width'
import { ChartEmpty } from './ChartEmpty'
import { DEFAULT_FRAME } from './types'
import type { SeriesDef, StackDatum } from './types'

/**
 * Several services over time, on one shared amount axis.
 *
 * Shared, emphatically: comparing a $9k service against a $200 one is the whole
 * point, and per-series axes would draw them the same height. That is the
 * dual-axis mistake wearing a different hat — the reference report says so
 * outright ("동일한 금액 축을 사용합니다"), and this keeps the promise.
 *
 * A crosshair reads every series at one bucket rather than asking the eye to
 * trace five lines back to an axis, which is where a multi-line chart usually
 * fails.
 */
export function MultiLine({
  data,
  series,
  currency,
  grain,
  height = DEFAULT_FRAME.height,
}: {
  data: readonly StackDatum[]
  series: readonly SeriesDef[]
  currency: string
  grain: 'daily' | 'monthly'
  height?: number
}) {
  const fmt = useFormatters(currency)
  const { t } = useLocale()
  const [ref, width] = useChartWidth()
  const [hover, setHover] = useState<number | null>(null)

  const { padLeft, padRight, padTop, padBottom } = DEFAULT_FRAME
  const plotWidth = Math.max(1, width - padLeft - padRight)
  const plotHeight = Math.max(1, height - padTop - padBottom)

  const geometry = useMemo(() => {
    const peak = Math.max(
      ...data.flatMap((d) => series.map((s) => d.values[s.key] ?? 0)),
      0,
    )
    const ticks = ticksFor(peak)
    return { ticks, top: ticks[ticks.length - 1] ?? 1 }
  }, [data, series])

  if (data.length === 0 || series.length === 0) {
    return <ChartEmpty height={height} message={t.common.noData} />
  }

  const { ticks, top } = geometry
  const x = (i: number) =>
    padLeft + (data.length <= 1 ? plotWidth / 2 : (plotWidth * i) / (data.length - 1))
  const y = (v: number) => padTop + plotHeight - (v / top) * plotHeight

  const xTickStep = Math.max(1, Math.ceil(data.length / (grain === 'monthly' ? 8 : 6)))
  const band = plotWidth / Math.max(1, data.length - 1)
  const active = hover !== null ? data[hover] : undefined

  return (
    <div className="chart-frame" ref={ref}>
      <svg
        className="chart-svg"
        width={width}
        height={height}
        role="img"
        aria-label="Cost over time for the leading services"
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
                {fmt.compact(tick)}
              </text>
            </g>
          ))}
        </g>

        {series.map((s) => {
          const path = data
            .map((d, i) => `${i === 0 ? 'M' : 'L'}${x(i)} ${y(d.values[s.key] ?? 0)}`)
            .join(' ')
          return (
            <path
              key={s.key}
              d={path}
              fill="none"
              stroke={s.color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              // Dimming the rest on hover is what makes five lines legible; the
              // crosshair alone still leaves the eye chasing crossings.
              opacity={hover === null ? 1 : 0.85}
            />
          )
        })}

        {/* End dots with a surface ring, so a crossing never reads as a join. */}
        {series.map((s) => {
          const lastIndex = data.length - 1
          const value = data[lastIndex]?.values[s.key] ?? 0
          return (
            <circle
              key={`end-${s.key}`}
              cx={x(lastIndex)}
              cy={y(value)}
              r={3.5}
              fill={s.color}
              stroke="var(--surface)"
              strokeWidth={2}
            />
          )
        })}

        {data.map((d, i) =>
          i % xTickStep === 0 || i === data.length - 1 ? (
            <text
              key={`x-${d.period}`}
              x={x(i)}
              y={height - 10}
              textAnchor={i === data.length - 1 ? 'end' : i === 0 ? 'start' : 'middle'}
              fontSize={11}
              fill="var(--ink-muted)"
              aria-hidden
            >
              {fmt.period(d.period, grain)}
            </text>
          ) : null,
        )}

        {hover !== null && active ? (
          <g aria-hidden>
            <line
              x1={x(hover)}
              x2={x(hover)}
              y1={padTop}
              y2={padTop + plotHeight}
              stroke="var(--axis)"
              strokeWidth={1}
            />
            {series.map((s) => (
              <circle
                key={`hit-dot-${s.key}`}
                cx={x(hover)}
                cy={y(active.values[s.key] ?? 0)}
                r={4}
                fill={s.color}
                stroke="var(--surface)"
                strokeWidth={2}
              />
            ))}
          </g>
        ) : null}

        {/* Full-height hit bands: the target is the column, not the 8px dot. */}
        {data.map((d, i) => (
          <rect
            key={`hit-${d.period}`}
            x={x(i) - band / 2}
            y={padTop}
            width={Math.max(8, band)}
            height={plotHeight}
            fill="transparent"
            onMouseEnter={() => setHover(i)}
          />
        ))}
      </svg>

      {hover !== null && active ? (
        <div
          className="chart-tooltip"
          style={{
            left: Math.min(Math.max(x(hover) - 96, 0), Math.max(0, width - 210)),
            top: 4,
          }}
        >
          <div className="chart-tooltip-head">{fmt.period(active.period, grain)}</div>
          {[...series]
            .sort((a, b) => (active.values[b.key] ?? 0) - (active.values[a.key] ?? 0))
            .map((s) => (
              <div className="chart-tooltip-row" key={s.key}>
                <span>
                  <span className="swatch" style={{ background: s.color }} aria-hidden />
                  {s.key}
                </span>
                <span>{fmt.currency(active.values[s.key] ?? 0)}</span>
              </div>
            ))}
        </div>
      ) : null}
    </div>
  )
}
