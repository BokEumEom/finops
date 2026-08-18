import type { DateRange, Grain } from '@finops/focus'

/**
 * Preset ids double as dictionary keys.
 *
 * The English label used to live here. It moved to the dictionaries so that
 * adding a language cannot leave one dropdown in the wrong one — and so this
 * module, which does date arithmetic, stops owning presentation.
 */
export type RangePresetId = '7d' | '30d' | '90d' | '6m' | '12m'

export interface RangePreset {
  readonly id: RangePresetId
  readonly days: number
  readonly grain: Grain
}

/**
 * Ranges are expressed relative to the dataset's own end date rather than to
 * wall-clock today. Billing data always lags, so anchoring to "now" would leave
 * every default view ending in a few empty days and make the tool look broken.
 */
export const RANGE_PRESETS: readonly RangePreset[] = [
  { id: '7d', days: 7, grain: 'daily' },
  { id: '30d', days: 30, grain: 'daily' },
  { id: '90d', days: 90, grain: 'daily' },
  { id: '6m', days: 183, grain: 'monthly' },
  { id: '12m', days: 365, grain: 'monthly' },
]

export const DEFAULT_RANGE_ID: RangePresetId = '30d'

export function findPreset(id: string | undefined): RangePreset {
  return (
    RANGE_PRESETS.find((p) => p.id === id) ??
    RANGE_PRESETS.find((p) => p.id === DEFAULT_RANGE_ID) ??
    (RANGE_PRESETS[1] as RangePreset)
  )
}

function shift(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`)
  return new Date(date.getTime() + days * 86_400_000).toISOString().slice(0, 10)
}

/** Resolve a preset against the dataset's end date. End is exclusive. */
export function resolveRange(preset: RangePreset, datasetEnd: string): DateRange {
  return { start: shift(datasetEnd, -preset.days), end: datasetEnd }
}

/** The immediately preceding window of equal length, for period-over-period comparison. */
export function previousRange(range: DateRange): DateRange {
  const start = new Date(`${range.start}T00:00:00Z`).getTime()
  const end = new Date(`${range.end}T00:00:00Z`).getTime()
  const span = end - start
  return {
    start: new Date(start - span).toISOString().slice(0, 10),
    end: range.start,
  }
}

export function dayCount(range: DateRange): number {
  const start = new Date(`${range.start}T00:00:00Z`).getTime()
  const end = new Date(`${range.end}T00:00:00Z`).getTime()
  return Math.max(1, Math.round((end - start) / 86_400_000))
}
