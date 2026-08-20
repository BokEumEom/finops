import type { SeriesDef, StackDatum } from './types'

/**
 * What each small-multiple panel needs to know about its own series.
 *
 * Pulled out of the component because it is the part that can be wrong: the
 * ordering carries the magnitude information that per-panel scaling gives up,
 * and `peak` is the number printed to stop that scaling from misleading anyone.
 * Both are arithmetic, and arithmetic belongs somewhere it can be tested.
 */
export interface PanelSummary {
  readonly series: SeriesDef
  /** One value per bucket, in bucket order. A missing key is zero, not a gap. */
  readonly points: readonly number[]
  readonly total: number
  /** The panel's own axis top. Zero when the series never charged. */
  readonly peak: number
}

/**
 * Ordered largest first, because position is the only place magnitude survives.
 *
 * Once every panel is scaled to itself, height says nothing about size. The
 * ranking has to carry it instead — the same order the ranking card beside this
 * one uses, so the two never disagree about which service is third.
 */
export function summarizePanels(
  data: readonly StackDatum[],
  series: readonly SeriesDef[],
): readonly PanelSummary[] {
  return series
    .map((def) => {
      const points = data.map((datum) => datum.values[def.key] ?? 0)
      return {
        series: def,
        points,
        total: points.reduce((sum, value) => sum + value, 0),
        peak: Math.max(...points, 0),
      }
    })
    .sort((a, b) => b.total - a.total)
}
