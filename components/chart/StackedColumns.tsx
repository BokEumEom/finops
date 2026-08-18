'use client'

import { useMemo, useState } from 'react'
import { ticksFor } from '@/lib/format'
import { useFormatters, useLocale } from '@/lib/i18n/client'
import { useChartWidth } from './use-chart-width'
import { ChartEmpty } from './ChartEmpty'
import { DEFAULT_FRAME } from './types'
import type { ChartMarker, SeriesDef, StackDatum } from './types'

const MAX_BAR_WIDTH = 46
/** White does the separating — never a stroke around the mark. */
const SEGMENT_GAP = 2

/**
 * Composition over time.
 *
 * Segments are separated by a gap in the surface colour rather than a border,
 * and rounded only at the top of the stack: a rounded foot on an interior
 * segment would read as a gap in the data.
 */
export function StackedColumns({
  data,
  series,
  currency,
  grain,
  markers = [],
  height = DEFAULT_FRAME.height,
}: {
  data: readonly StackDatum[]
  series: readonly SeriesDef[]
  currency: string
  grain: 'daily' | 'monthly'
  /** Periods worth calling out — detected anomalies. Must match the bucket grain. */
  markers?: readonly ChartMarker[]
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
    const totals = data.map((d) => series.reduce((sum, s) => sum + (d.values[s.key] ?? 0), 0))
    const ticks = ticksFor(Math.max(...totals, 0))
    const top = ticks[ticks.length - 1] ?? 1
    const band = plotWidth / Math.max(1, data.length)
    const barWidth = Math.min(MAX_BAR_WIDTH, Math.max(3, band * 0.62))
    return { totals, ticks, top, band, barWidth }
  }, [data, series, plotWidth])

  if (data.length === 0 || series.length === 0) {
    return <ChartEmpty height={height} message={t.common.noData} />
  }

  const { totals, ticks, top, band, barWidth } = geometry
  // One formatter for the whole axis, chosen from its maximum — see fmt.axis.
  const axisLabel = fmt.axis(top)
  const y = (v: number) => padTop + plotHeight - (v / top) * plotHeight
  const bandCenter = (i: number) => padLeft + band * i + band / 2

  const xTickStep = Math.max(1, Math.ceil(data.length / (grain === 'monthly' ? 8 : 7)))
  const active = hover !== null ? data[hover] : undefined
  const markerIndex = new Map(markers.map((m) => [m.period, m]))

  return (
    <div className="chart-frame" ref={ref}>
      <svg
        className="chart-svg"
        width={width}
        height={height}
        role="img"
        aria-label="Cost composition over time"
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
                {axisLabel(tick)}
              </text>
            </g>
          ))}
        </g>

        {/* Anomaly windows, drawn under the bars so they never obscure the data. */}
        {data.map((datum, i) =>
          markerIndex.has(datum.period) ? (
            <line
              key={`marker-${datum.period}`}
              x1={bandCenter(i)}
              x2={bandCenter(i)}
              y1={padTop}
              y2={padTop + plotHeight}
              stroke="var(--serious)"
              strokeWidth={2}
              opacity={0.55}
              aria-hidden
            />
          ) : null,
        )}

        {data.map((datum, i) => {
          let cursor = 0
          const isDim = hover !== null && hover !== i

          return (
            <g key={datum.period} opacity={isDim ? 0.42 : 1}>
              {series.map((s) => {
                const value = datum.values[s.key] ?? 0
                if (value <= 0) return null

                const segmentTop = y(cursor + value)
                const segmentBottom = y(cursor)
                cursor += value

                const rawHeight = segmentBottom - segmentTop
                const drawnHeight = Math.max(1, rawHeight - SEGMENT_GAP)
                const isTop = Math.abs(cursor - totals[i]!) < 1e-6

                return (
                  <rect
                    key={s.key}
                    x={bandCenter(i) - barWidth / 2}
                    y={segmentTop}
                    width={barWidth}
                    height={drawnHeight}
                    fill={s.color}
                    rx={isTop ? Math.min(4, barWidth / 2) : 0}
                  />
                )
              })}
            </g>
          )
        })}

        {data.map((datum, i) =>
          i % xTickStep === 0 || i === data.length - 1 ? (
            <text
              key={`x-${datum.period}`}
              x={bandCenter(i)}
              y={height - 10}
              textAnchor="middle"
              fontSize={11}
              fill="var(--ink-muted)"
            >
              {fmt.period(datum.period, grain)}
            </text>
          ) : null,
        )}

        {data.map((datum, i) => (
          <rect
            key={`hit-${datum.period}`}
            x={padLeft + band * i}
            y={padTop}
            width={band}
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
            left: Math.min(Math.max(bandCenter(hover) - 100, 0), Math.max(0, width - 210)),
            top: 4,
          }}
        >
          <div className="chart-tooltip-head">{fmt.period(active.period, grain)}</div>
          {series
            .map((s) => ({ s, value: active.values[s.key] ?? 0 }))
            .filter(({ value }) => value > 0)
            .sort((a, b) => b.value - a.value)
            .slice(0, 8)
            .map(({ s, value }) => (
              <div key={s.key} className="chart-tooltip-row">
                <span>
                  <span className="swatch" style={{ background: s.color }} aria-hidden />
                  {s.key}
                </span>
                <span>{fmt.currency(value)}</span>
              </div>
            ))}
          <div
            className="chart-tooltip-row"
            style={{
              borderTop: '1px solid var(--border)',
              marginTop: 5,
              paddingTop: 5,
              fontWeight: 600,
            }}
          >
            <span>{t.common.total}</span>
            <span>{fmt.currency(totals[hover] ?? 0)}</span>
          </div>
          <div hidden={!markerIndex.has(active.period)}>
            <div
              className="chart-tooltip-row"
              style={{ color: 'var(--serious)', paddingTop: 5, fontSize: 11.5 }}
            >
              <span>{markerIndex.get(active.period)?.label}</span>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
