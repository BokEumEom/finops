'use client'

import { useState } from 'react'
import { useFormatters } from '@/lib/i18n/client'
import { useChartWidth } from './use-chart-width'
import { ChartEmpty } from './TrendChart'

/**
 * Which services moved the total, as steps from the previous figure to the current one.
 *
 * The point is that it **reconciles**. A ranked list of movers tells you RDS went
 * up $1,025; it does not tell you whether that explains the change in the bill.
 * Every bar here is a step between two anchored totals, so the contributions add
 * up to the delta by construction — the same discipline the allocation screen
 * applies to unallocated cost.
 *
 * Anything too small to draw is folded into a single labelled step rather than
 * dropped, because a waterfall that does not land on the closing total is worse
 * than no waterfall.
 */
export interface WaterfallStep {
  readonly key: string
  readonly change: number
}

const HEIGHT = 280
const PAD = { left: 64, right: 14, top: 16, bottom: 62 }

export function Waterfall({
  openingLabel,
  opening,
  closingLabel,
  closing,
  steps,
  otherLabel,
  currency,
}: {
  openingLabel: string
  opening: number
  closingLabel: string
  closing: number
  steps: readonly WaterfallStep[]
  otherLabel: string
  currency: string
}) {
  const fmt = useFormatters(currency)
  const [ref, width] = useChartWidth()
  const [hover, setHover] = useState<number | null>(null)

  if (steps.length === 0 && opening === 0) {
    return <ChartEmpty height={HEIGHT} message="No change to attribute." />
  }

  // The residual keeps the arithmetic honest: opening + every step + residual
  // must equal closing, so a folded tail cannot quietly break the reconciliation.
  const stepped = steps.reduce((sum, s) => sum + s.change, 0)
  const residual = closing - opening - stepped

  type Bar =
    | { kind: 'anchor'; label: string; value: number }
    | { kind: 'step'; label: string; change: number; from: number; to: number }

  const bars: Bar[] = [{ kind: 'anchor', label: openingLabel, value: opening }]
  let running = opening
  for (const step of steps) {
    bars.push({ kind: 'step', label: step.key, change: step.change, from: running, to: running + step.change })
    running += step.change
  }
  if (Math.abs(residual) > 0.005) {
    bars.push({ kind: 'step', label: otherLabel, change: residual, from: running, to: running + residual })
  }
  bars.push({ kind: 'anchor', label: closingLabel, value: closing })

  const values = bars.flatMap((b) => (b.kind === 'anchor' ? [0, b.value] : [b.from, b.to]))
  const max = Math.max(...values, 0)
  const min = Math.min(...values, 0)
  const span = max - min || 1

  const plotWidth = Math.max(1, width - PAD.left - PAD.right)
  const plotHeight = HEIGHT - PAD.top - PAD.bottom
  const y = (v: number) => PAD.top + plotHeight - ((v - min) / span) * plotHeight

  const slot = plotWidth / bars.length
  const barWidth = Math.min(46, Math.max(6, slot * 0.66))
  const x = (i: number) => PAD.left + slot * i + slot / 2

  const ticks = [min, min + span / 2, max]

  return (
    <div className="chart-frame" ref={ref}>
      <svg
        className="chart-svg"
        width={width}
        height={HEIGHT}
        role="img"
        aria-label="Contribution to the period-over-period change"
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
                {fmt.compact(tick)}
              </text>
            </g>
          ))}
        </g>

        {bars.map((bar, i) => {
          const isAnchor = bar.kind === 'anchor'
          const top = isAnchor ? y(bar.value) : y(Math.max(bar.from, bar.to))
          const bottom = isAnchor ? y(0) : y(Math.min(bar.from, bar.to))
          const height = Math.max(2, bottom - top)
          const colour = isAnchor
            ? 'var(--series-3)'
            : bar.change >= 0
              ? 'var(--series-8)'
              : 'var(--series-1)'

          return (
            <g key={`${bar.label}-${i}`}>
              {/* Connector to the next step, so the eye follows the running total. */}
              {i < bars.length - 1 ? (
                <line
                  x1={x(i)}
                  x2={x(i + 1)}
                  y1={isAnchor ? y(bar.value) : y(bar.to)}
                  y2={isAnchor ? y(bar.value) : y(bar.to)}
                  stroke="var(--grid)"
                  strokeWidth={1}
                  strokeDasharray="2 2"
                  aria-hidden
                />
              ) : null}
              <rect
                x={x(i) - barWidth / 2}
                y={top}
                width={barWidth}
                height={height}
                rx={2}
                fill={colour}
                opacity={hover === null || hover === i ? 1 : 0.5}
                onMouseEnter={() => setHover(i)}
              />
            </g>
          )
        })}

        <g aria-hidden>
          {bars.map((bar, i) => (
            <text
              key={`label-${bar.label}-${i}`}
              x={x(i)}
              y={HEIGHT - PAD.bottom + 16}
              textAnchor="end"
              fontSize={10.5}
              fill="var(--ink-muted)"
              transform={`rotate(-38 ${x(i)} ${HEIGHT - PAD.bottom + 16})`}
            >
              {bar.label.length > 18 ? `${bar.label.slice(0, 17)}…` : bar.label}
            </text>
          ))}
        </g>
      </svg>

      {hover !== null && bars[hover] ? (
        <div className="chart-tooltip" style={{ left: x(hover), top: PAD.top }}>
          <div className="chart-tooltip-head">{bars[hover].label}</div>
          <div className="chart-tooltip-row">
            <span>
              {bars[hover].kind === 'anchor'
                ? fmt.currency((bars[hover] as { value: number }).value)
                : `${(bars[hover] as { change: number }).change >= 0 ? '+' : ''}${fmt.currency(
                    (bars[hover] as { change: number }).change,
                  )}`}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  )
}
