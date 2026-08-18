import type { DateRange, Grain } from '@finops/focus'

export interface RangePreset {
  readonly id: string
  readonly label: string
  readonly days: number
  readonly grain: Grain
}

/**
 * Ranges are expressed relative to the dataset's own end date rather than to
 * wall-clock today. Billing data always lags, so anchoring to "now" would leave
 * every default view ending in a few empty days and make the tool look broken.
 */
export const RANGE_PRESETS: readonly RangePreset[] = [
  { id: '7d', label: 'Last 7 days', days: 7, grain: 'daily' },
  { id: '30d', label: 'Last 30 days', days: 30, grain: 'daily' },
  { id: '90d', label: 'Last 90 days', days: 90, grain: 'daily' },
  { id: '6m', label: 'Last 6 months', days: 183, grain: 'monthly' },
  { id: '12m', label: 'Last 12 months', days: 365, grain: 'monthly' },
]

export const DEFAULT_RANGE_ID = '30d'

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
