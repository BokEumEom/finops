'use client'

import { useMemo, useState } from 'react'
import { ticksFor } from '@/lib/format'
import { useFormatters, useLocale } from '@/lib/i18n/client'
import { useChartWidth } from './use-chart-width'
import { ChartEmpty } from './ChartEmpty'
import { labelStride, labelsAt } from '@/lib/chart-text'
import { DEFAULT_FRAME } from './types'
import type { SeriesDef, StackDatum } from './types'

/** Beyond this many buckets, per-point markers stop reading as points. */
const MAX_POINT_MARKERS = 24

const TICK_FONT_SIZE = 11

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
  valueKind = 'amount',
}: {
  data: readonly StackDatum[]
  series: readonly SeriesDef[]
  currency: string
  grain: 'daily' | 'monthly'
  height?: number
  /**
   * Whether the values are bill-sized amounts or unit rates.
   *
   * A rate is routinely sub-cent, and the amount formatter rounds it to "$0.01".
   * The axis already picks its precision from the maximum; the crosshair readout
   * has to be told, because one point carries no scale of its own.
   */
  valueKind?: 'amount' | 'rate'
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
  const axisLabel = fmt.axis(top)
  const x = (i: number) =>
    padLeft + (data.length <= 1 ? plotWidth / 2 : (plotWidth * i) / (data.length - 1))
  const y = (v: number) => padTop + plotHeight - (v / top) * plotHeight

  const band = plotWidth / Math.max(1, data.length - 1)

  // Label density follows measured width, not bucket count. A fixed count is
  // right at full width and collides in a half-width card, which is exactly
  // where this chart lives — "2026년 2월 2026년 3월" ran together.
  const periodLabels = data.map((datum) => fmt.period(datum.period, grain))
  const showTickAt = labelsAt(data.length, labelStride(periodLabels, band, TICK_FONT_SIZE))
  const showPoints = data.length <= MAX_POINT_MARKERS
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
                {axisLabel(tick)}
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

        {/*
          A dot on every bucket, each with a surface ring.

          The ring is what makes them work: where two services cross, two bare
          dots merge into one shape and the lines read as joining. It also marks
          where the data actually is — between two monthly points a line implies
          a path through values that were never measured.

          Dropped on dense axes: ninety daily buckets across five services is
          four hundred and fifty marks, which is texture, not data.
        */}
        {showPoints
          ? series.map((s) =>
              data.map((d, i) => (
                <circle
                  key={`dot-${s.key}-${d.period}`}
                  cx={x(i)}
                  cy={y(d.values[s.key] ?? 0)}
                  r={3.5}
                  fill={s.color}
                  stroke="var(--surface)"
                  strokeWidth={2}
                />
              )),
            )
          : series.map((s) => {
              const lastIndex = data.length - 1
              return (
                <circle
                  key={`end-${s.key}`}
                  cx={x(lastIndex)}
                  cy={y(data[lastIndex]?.values[s.key] ?? 0)}
                  r={3.5}
                  fill={s.color}
                  stroke="var(--surface)"
                  strokeWidth={2}
                />
              )
            })}

        {data.map((d, i) =>
          showTickAt(i) ? (
            <text
              key={`x-${d.period}`}
              x={x(i)}
              y={height - 10}
              textAnchor={i === data.length - 1 ? 'end' : i === 0 ? 'start' : 'middle'}
              fontSize={TICK_FONT_SIZE}
              fill="var(--ink-muted)"
              aria-hidden
            >
              {periodLabels[i]}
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
                <span>
                  {valueKind === 'rate'
                    ? fmt.unitCost(active.values[s.key] ?? 0)
                    : fmt.currency(active.values[s.key] ?? 0)}
                </span>
              </div>
            ))}
        </div>
      ) : null}
    </div>
  )
}
