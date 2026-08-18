/**
 * Series colour assignment.
 *
 * The rule this file exists to enforce: **colour follows the entity, never its
 * current rank.** If a reader learns that RDS is orange, filtering the view must
 * not hand orange to something else. So the slot order is computed once from a
 * stable, full-period ranking and reused for every filtered view, rather than
 * being derived from whatever happens to be on screen.
 */

/** Eight validated categorical slots. A ninth series is never generated — it folds into "Other". */
export const SERIES_VARS = [
  'var(--series-1)',
  'var(--series-2)',
  'var(--series-3)',
  'var(--series-4)',
  'var(--series-5)',
  'var(--series-6)',
  'var(--series-7)',
  'var(--series-8)',
] as const

export const OTHER_COLOR = 'var(--series-other)'
export const OTHER_LABEL = 'Other'

export const MAX_SERIES = SERIES_VARS.length

export type ColorScale = (key: string) => string

/**
 * @param stableOrder entity keys ranked over the *whole* dataset, not the current slice.
 */
export function buildColorScale(stableOrder: readonly string[]): ColorScale {
  const assigned = new Map<string, string>()

  // "Other" must not consume a slot. It is a fold, not an entity, and letting it
  // take rank 1 — which it usually would, being an aggregate — pushes a real
  // service off the end of the ramp and into the same gray.
  stableOrder
    .filter((key) => key !== OTHER_LABEL)
    .forEach((key, index) => {
      if (index < MAX_SERIES) assigned.set(key, SERIES_VARS[index] as string)
    })

  return (key: string) => assigned.get(key) ?? OTHER_COLOR
}

export interface SeriesEntry {
  readonly key: string
  readonly color: string
}

/**
 * Ranked entities first, "Other" last.
 *
 * Stacks render bottom-up, so putting the fold last floats it to the top where a
 * reader expects the residual — at the bottom it becomes the baseline everything
 * else sits on and visually dominates the chart.
 */
export function orderSeries(
  ranking: readonly { key: string }[],
  colorFor: ColorScale,
): SeriesEntry[] {
  const real = ranking.filter((r) => r.key !== OTHER_LABEL)
  const hasOther = ranking.length !== real.length

  return [
    ...real.map((r) => ({ key: r.key, color: colorFor(r.key) })),
    ...(hasOther ? [{ key: OTHER_LABEL, color: OTHER_COLOR }] : []),
  ]
}

/** Status colours are reserved — never reachable through `buildColorScale`. */
export const STATUS_COLORS = {
  good: 'var(--good)',
  warning: 'var(--warning)',
  serious: 'var(--serious)',
  critical: 'var(--critical)',
} as const

export type StatusLevel = keyof typeof STATUS_COLORS

/** Budget and coverage severity. Thresholds are stated so the colour is never the only signal. */
export function utilizationStatus(ratio: number): StatusLevel {
  if (ratio >= 1) return 'critical'
  if (ratio >= 0.9) return 'serious'
  if (ratio >= 0.75) return 'warning'
  return 'good'
}

export function coverageStatus(ratio: number): StatusLevel {
  if (ratio >= 0.9) return 'good'
  if (ratio >= 0.75) return 'warning'
  if (ratio >= 0.5) return 'serious'
  return 'critical'
}
