'use client'

import { useState } from 'react'
import { useFormatters, useLocale } from '@/lib/i18n/client'
import { summarizePanels } from './panels'
import { useChartWidth } from './use-chart-width'
import { ChartEmpty } from './ChartEmpty'
import type { SeriesDef, StackDatum } from './types'

/** Tall enough for a shape, short enough that five panels are one glance. */
const PANEL_HEIGHT = 54

const PANEL_PAD = 4

/**
 * Room for one y-axis tick, which is the panel's own top.
 *
 * Compact rather than grouped (`$9.2K`, not `$9,231`), because this is the
 * number that stops the rescaling from lying and it has to fit beside four
 * others without taking the width the chart is for.
 */
const AXIS_GUTTER = 44

/**
 * One panel per service, each scaled to itself.
 *
 * `MultiLine` puts every service on one amount axis and argues for it: comparing
 * a $9k service against a $200 one is the point, and per-series axes would draw
 * them the same height. That argument is still right, and this chart does not
 * replace it — it answers a different question.
 *
 * The shared axis answers "how do these compare". It cannot answer "how is each
 * one trending", because on the account this was built against one service is an
 * order of magnitude above the rest and the others are four flat lines along the
 * bottom. Separating them without also rescaling them changes nothing: a $200
 * service drawn on a $9,000 axis is a flat line whether or not it has a panel to
 * itself.
 *
 * So each panel carries its own scale, and **each panel prints its own peak**,
 * because a chart that rescales silently invites exactly the comparison it has
 * made meaningless. The shapes are comparable; the heights are not; the numbers
 * beside them say which is which. Panels are ordered by period total, so
 * magnitude is still encoded — by position rather than by height.
 *
 * Hovering any panel marks the same bucket in all of them and swaps every
 * header to that bucket's amount. That is the comparison the shared axis was
 * protecting, restored as a readout instead of as a shape.
 *
 * **Every panel starts at zero**, which is why a large steady service draws as a
 * flat line near the top of its panel rather than filling it. Scaling to the
 * series' own minimum would fill the panel and would turn a 20% drift into a
 * cliff — the truncated-axis distortion, which is the same lie as the dual axis
 * this project already refuses. A flat line means flat. The service that
 * genuinely went from $50 to $400 gets the dramatic climb, and it has earned it.
 */
export function SmallMultiples({
  data,
  series,
  currency,
  grain,
}: {
  data: readonly StackDatum[]
  series: readonly SeriesDef[]
  currency: string
  grain: 'daily' | 'monthly'
}) {
  const fmt = useFormatters(currency)
  const { t } = useLocale()
  const [ref, width] = useChartWidth()
  const [hover, setHover] = useState<number | null>(null)

  if (data.length === 0 || series.length === 0) {
    return <ChartEmpty height={PANEL_HEIGHT * 3} message={t.common.noData} />
  }

  const plotHeight = PANEL_HEIGHT - PANEL_PAD * 2
  const plotWidth = Math.max(1, width - AXIS_GUTTER - 2)
  const x = (i: number) =>
    AXIS_GUTTER + (data.length <= 1 ? plotWidth / 2 : (plotWidth * i) / (data.length - 1))
  const band = plotWidth / Math.max(1, data.length - 1)

  const panels = summarizePanels(data, series)

  return (
    <div ref={ref} style={{ display: 'grid', gap: 12 }} onMouseLeave={() => setHover(null)}>
      {panels.map((panel) => {
        // A flat-zero series still gets a panel and a baseline rather than a
        // division by zero. It is a fact about the service, not missing data.
        const top = panel.peak > 0 ? panel.peak : 1
        const y = (v: number) => PANEL_PAD + plotHeight - (v / top) * plotHeight
        const line = panel.points.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i)} ${y(v)}`).join(' ')
        const area = `${line} L${x(data.length - 1)} ${PANEL_PAD + plotHeight} L${x(0)} ${
          PANEL_PAD + plotHeight
        } Z`
        const hovered = hover !== null ? panel.points[hover] : undefined

        return (
          <div key={panel.series.key}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'baseline',
                gap: 10,
                fontSize: 12,
              }}
            >
              <span
                style={{ display: 'flex', alignItems: 'center', gap: 6, wordBreak: 'keep-all' }}
              >
                <span className="swatch" style={{ background: panel.series.color }} aria-hidden />
                {panel.series.key}
              </span>
              <span style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                {hovered === undefined ? fmt.currency(panel.total) : fmt.currency(hovered)}
              </span>
            </div>

            <svg
              className="chart-svg"
              width={width}
              height={PANEL_HEIGHT}
              role="img"
              aria-label={t.overview.panelLabel(
                panel.series.key,
                fmt.currency(panel.total),
                fmt.currency(panel.peak),
              )}
            >
              <line
                x1={AXIS_GUTTER}
                x2={width}
                y1={PANEL_PAD + plotHeight}
                y2={PANEL_PAD + plotHeight}
                stroke="var(--grid)"
                strokeWidth={1}
                shapeRendering="crispEdges"
                aria-hidden
              />
              {/*
                The panel's own top, stated.

                Without it the rescaling is silent, and a reader comparing two
                panels of equal height would be comparing $9,231 against $412.
                One tick is enough: the baseline is zero and the top is this.
              */}
              <text
                x={AXIS_GUTTER - 8}
                y={PANEL_PAD + 9}
                textAnchor="end"
                fontSize={10.5}
                fill="var(--ink-muted)"
                style={{ fontVariantNumeric: 'tabular-nums' }}
                aria-hidden
              >
                {fmt.compact(panel.peak)}
              </text>
              <path d={area} fill={panel.series.color} opacity={0.13} aria-hidden />
              <path
                d={line}
                fill="none"
                stroke={panel.series.color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                aria-hidden
              />
              {hover !== null && hovered !== undefined ? (
                <g aria-hidden>
                  <line
                    x1={x(hover)}
                    x2={x(hover)}
                    y1={PANEL_PAD}
                    y2={PANEL_PAD + plotHeight}
                    stroke="var(--axis)"
                    strokeWidth={1}
                  />
                  <circle
                    cx={x(hover)}
                    cy={y(hovered)}
                    r={3.5}
                    fill={panel.series.color}
                    stroke="var(--surface)"
                    strokeWidth={2}
                  />
                </g>
              ) : null}

              {/* The column is the target, not the line. Every panel carries the
                  same bands so a reader can enter the row they are looking at. */}
              {data.map((d, i) => (
                <rect
                  key={`hit-${d.period}`}
                  x={x(i) - band / 2}
                  y={0}
                  width={Math.max(6, band)}
                  height={PANEL_HEIGHT}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                />
              ))}
            </svg>
          </div>
        )
      })}

      {/*
        The scale, in words, under the panels rather than as five y-axes.

        Naming the peak per panel is what keeps the rescaling honest, and naming
        the window once is what keeps five repeated date axes off a card this
        size.
      */}
      <p style={{ margin: 0, fontSize: 11.5, color: 'var(--ink-muted)' }}>
        {hover !== null && data[hover]
          ? fmt.period(data[hover].period, grain)
          : t.overview.panelsScale(
              fmt.period(data[0]?.period ?? '', grain),
              fmt.period(data[data.length - 1]?.period ?? '', grain),
            )}
      </p>
    </div>
  )
}
