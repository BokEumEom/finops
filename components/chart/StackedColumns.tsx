'use client'

import { useMemo, useState } from 'react'
import { ticksFor } from '@/lib/format'
import { useFormatters, useLocale } from '@/lib/i18n/client'
import { useChartWidth } from './use-chart-width'
import { ChartEmpty } from './ChartEmpty'
import { labelStride, labelsAt } from '@/lib/chart-text'
import { DEFAULT_FRAME } from './types'
import type { ChartMarker, SeriesDef, StackDatum } from './types'

const MAX_BAR_WIDTH = 46
/** White does the separating — never a stroke around the mark. */
const SEGMENT_GAP = 2

const VALUE_FONT_SIZE = 11.5
const TICK_FONT_SIZE = 11
/** Clearance between the top of a bar and the figure above it. */
const VALUE_OFFSET = 9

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

  const active = hover !== null ? data[hover] : undefined
  const markerIndex = new Map(markers.map((m) => [m.period, m]))

  // The bucket total, written above its bar — the reference report's `dlab`.
  //
  // The axis gives you the magnitude of a bar; it does not give you the figure,
  // and "what did July cost" is the question this chart is opened to answer.
  // Reading it off a gridline is an estimate the data does not need to be.
  const totalLabels = totals.map((total) => fmt.currency(total))
  const showValueAt = labelsAt(data.length, labelStride(totalLabels, band, VALUE_FONT_SIZE))

  // Period labels get the same treatment, measured rather than counted. A fixed
  // "eight labels" is right at full width and collides in a half-width card.
  const periodLabels = data.map((datum) => fmt.period(datum.period, grain))
  const showTickAt = labelsAt(data.length, labelStride(periodLabels, band, TICK_FONT_SIZE))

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
          showValueAt(i) ? (
            <text
              key={`value-${datum.period}`}
              x={bandCenter(i)}
              // Never above the frame. `niceCeiling` leaves headroom unless the
              // maximum is already a round number, and a clipped label is worse
              // than one sitting on the top gridline.
              y={Math.max(VALUE_FONT_SIZE, y(totals[i] ?? 0) - VALUE_OFFSET)}
              textAnchor="middle"
              fontSize={VALUE_FONT_SIZE}
              fontWeight={560}
              fill="var(--ink-2)"
              style={{ fontVariantNumeric: 'tabular-nums' }}
              aria-hidden
            >
              {totalLabels[i]}
            </text>
          ) : null,
        )}

        {data.map((datum, i) =>
          showTickAt(i) ? (
            <text
              key={`x-${datum.period}`}
              x={bandCenter(i)}
              y={height - 10}
              textAnchor="middle"
              fontSize={TICK_FONT_SIZE}
              fill="var(--ink-muted)"
              aria-hidden
            >
              {periodLabels[i]}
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
