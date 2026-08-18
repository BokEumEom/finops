'use client'

import { useMemo, useState } from 'react'
import { formatCurrency, formatCurrencyCompact, formatPeriod, ticksFor } from '@/lib/format'
import { useChartWidth } from './use-chart-width'
import { DEFAULT_FRAME } from './types'
import type { ChartMarker, PointDatum } from './types'

/**
 * A single measure over time: 2px line, 10% area wash, an end dot with a surface
 * ring, and a crosshair tooltip.
 *
 * One series and one axis on purpose. When a second measure matters it gets its
 * own chart — two y-scales on one plot invent a relationship the data does not
 * contain, which is the single most common way a cost chart misleads.
 */
export function TrendChart({
  points,
  markers = [],
  color = 'var(--series-1)',
  currency,
  grain,
  label,
  height = DEFAULT_FRAME.height,
}: {
  points: readonly PointDatum[]
  markers?: readonly ChartMarker[]
  color?: string
  currency: string
  grain: 'daily' | 'monthly'
  label: string
  height?: number
}) {
  const [ref, width] = useChartWidth()
  const [hover, setHover] = useState<number | null>(null)

  const { padLeft, padRight, padTop, padBottom } = DEFAULT_FRAME
  const plotWidth = Math.max(1, width - padLeft - padRight)
  const plotHeight = Math.max(1, height - padTop - padBottom)

  const geometry = useMemo(() => {
    const max = Math.max(...points.map((p) => p.value), 0)
    const ticks = ticksFor(max)
    const top = ticks[ticks.length - 1] ?? 1
    const x = (i: number) =>
      padLeft + (points.length <= 1 ? plotWidth / 2 : (plotWidth * i) / (points.length - 1))
    const y = (v: number) => padTop + plotHeight - (v / top) * plotHeight
    return { ticks, top, x, y }
  }, [points, padLeft, padTop, plotWidth, plotHeight])

  if (points.length === 0) {
    return <ChartEmpty height={height} message="No charges in this period." />
  }

  const { ticks, x, y } = geometry
  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i)} ${y(p.value)}`).join(' ')
  const areaPath = `${linePath} L${x(points.length - 1)} ${padTop + plotHeight} L${x(0)} ${padTop + plotHeight} Z`

  const last = points[points.length - 1]
  const markerIndex = new Map(markers.map((m) => [m.period, m]))

  // One label every N ticks — enough to orient without colliding.
  const xTickStep = Math.max(1, Math.ceil(points.length / (grain === 'monthly' ? 8 : 6)))
  const active = hover !== null ? points[hover] : undefined

  return (
    <div className="chart-frame" ref={ref}>
      <svg
        className="chart-svg"
        width={width}
        height={height}
        role="img"
        aria-label={`${label} over time`}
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
                {formatCurrencyCompact(tick, currency)}
              </text>
            </g>
          ))}
        </g>

        {/* Anomaly windows, drawn under the data so they never obscure it. */}
        {points.map((p, i) =>
          markerIndex.has(p.period) ? (
            <line
              key={`marker-${p.period}`}
              x1={x(i)}
              x2={x(i)}
              y1={padTop}
              y2={padTop + plotHeight}
              stroke="var(--serious)"
              strokeWidth={2}
              opacity={0.55}
            />
          ) : null,
        )}

        <path d={areaPath} fill={color} opacity={0.1} />
        <path
          d={linePath}
          fill="none"
          stroke={color}
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {last ? (
          <circle
            cx={x(points.length - 1)}
            cy={y(last.value)}
            r={4}
            fill={color}
            stroke="var(--surface)"
            strokeWidth={2}
          />
        ) : null}

        {points.map((p, i) =>
          i % xTickStep === 0 || i === points.length - 1 ? (
            <text
              key={`x-${p.period}`}
              x={x(i)}
              y={height - 10}
              textAnchor={i === points.length - 1 ? 'end' : i === 0 ? 'start' : 'middle'}
              fontSize={11}
              fill="var(--ink-muted)"
            >
              {formatPeriod(p.period, grain)}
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
            <circle
              cx={x(hover)}
              cy={y(active.value)}
              r={4.5}
              fill={color}
              stroke="var(--surface)"
              strokeWidth={2}
            />
          </g>
        ) : null}

        {/* Full-height hit bands: the target is the column, not the 8px dot. */}
        {points.map((p, i) => (
          <rect
            key={`hit-${p.period}`}
            x={x(i) - plotWidth / Math.max(1, points.length - 1) / 2}
            y={padTop}
            width={Math.max(8, plotWidth / Math.max(1, points.length - 1))}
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
            left: Math.min(Math.max(x(hover) - 88, 0), Math.max(0, width - 190)),
            top: 4,
          }}
        >
          <div className="chart-tooltip-head">{formatPeriod(active.period, grain)}</div>
          <div className="chart-tooltip-row">
            <span>
              <span className="swatch" style={{ background: color }} aria-hidden />
              {label}
            </span>
            <span>{formatCurrency(active.value, currency)}</span>
          </div>
          {markerIndex.get(active.period) ? (
            <div
              className="chart-tooltip-row"
              style={{ color: 'var(--serious)', paddingTop: 5, fontSize: 11.5 }}
            >
              <span>{markerIndex.get(active.period)?.label}</span>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export function ChartEmpty({ height, message }: { height: number; message: string }) {
  return (
    <div
      style={{
        height,
        display: 'grid',
        placeItems: 'center',
        color: 'var(--ink-muted)',
        fontSize: 13,
        border: '1px dashed var(--border)',
        borderRadius: 'var(--radius-sm)',
      }}
    >
      {message}
    </div>
  )
}
