import type { DateRange, Grain } from '@finops/focus'

/**
 * Preset ids double as dictionary keys.
 *
 * The English label used to live here. It moved to the dictionaries so that
 * adding a language cannot leave one dropdown in the wrong one — and so this
 * module, which does date arithmetic, stops owning presentation.
 */
export type RangePresetId = '7d' | '30d' | '90d' | '6m' | '12m' | 'all'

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
  // Everything the source holds. The reference report calls this "전체 19개월";
  // here the span is discovered rather than hard-coded, so the label says "all".
  { id: 'all', days: Number.POSITIVE_INFINITY, grain: 'monthly' },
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

/**
 * Resolve a preset against the dataset's end date. End is exclusive.
 *
 * A monthly range starts on the 1st. Two reasons, and the second is the one that
 * made this a bug rather than a nicety:
 *
 * 1. A "last 12 months" view starting on the 14th has a partial bucket at each
 *    end, and a short first bar reads as low spending rather than as a month
 *    that had already begun.
 * 2. **Cost Explorer refuses it.** Beyond roughly fourteen months it returns
 *    `ValidationException: your start date needs to be the first day of the
 *    month`, so the longest preset failed with a 500 against a live account
 *    while working perfectly against the seeded store.
 */
export function resolveRange(preset: RangePreset, datasetEnd: string): DateRange {
  const start = shift(datasetEnd, -preset.days)
  return {
    start: preset.grain === 'monthly' ? `${start.slice(0, 7)}-01` : start,
    end: datasetEnd,
  }
}

const YEAR_PATTERN = /^y(\d{4})$/

export interface Dataset {
  readonly startDate: string
  readonly endDate: string
}

export interface ResolvedRange {
  readonly range: DateRange
  readonly grain: Grain
  /** Echoed back so a control can show which pick is active. */
  readonly id: string
}

/**
 * Turn any range id into dates — a rolling window, a calendar year, or `all`.
 *
 * Calendar years are clamped to what the dataset holds. Asking a provider for a
 * year it has no data for returns an empty chart, which reads as "you spent
 * nothing" rather than "that is outside the window".
 */
export function resolveRangeId(id: string | undefined, dataset: Dataset): ResolvedRange {
  const year = id?.match(YEAR_PATTERN)?.[1]
  if (year) {
    const start = `${year}-01-01`
    const end = `${Number(year) + 1}-01-01`
    return {
      id,
      grain: 'monthly',
      range: {
        start: start < dataset.startDate ? `${dataset.startDate.slice(0, 7)}-01` : start,
        end: end > dataset.endDate ? dataset.endDate : end,
      },
    }
  }

  const preset = findPreset(id)

  if (preset.id === 'all') {
    return {
      id: preset.id,
      grain: preset.grain,
      range: { start: `${dataset.startDate.slice(0, 7)}-01`, end: dataset.endDate },
    }
  }

  return { id: preset.id, grain: preset.grain, range: resolveRange(preset, dataset.endDate) }
}

/**
 * The quick picks to offer, given what the dataset actually covers.
 *
 * Calendar years are derived rather than listed: a dataset spanning 2025–26
 * offers both, one spanning only 2026 offers one, and neither case needs a
 * release to stay correct. The reference report hard-codes "2025년 / 2026년",
 * which is right for a report generated once and wrong for a live dashboard.
 */
export function quickPicks(dataset: Dataset): readonly string[] {
  const firstYear = Number(dataset.startDate.slice(0, 4))
  const lastYear = Number(dataset.endDate.slice(0, 4))

  const years = Number.isFinite(firstYear)
    ? Array.from({ length: Math.max(0, lastYear - firstYear + 1) }, (_, i) => `y${firstYear + i}`)
    : []

  return ['all', '6m', '12m', ...years]
}

/** `y2026` → `2026`. Returns undefined for a rolling preset. */
export function yearOf(id: string): string | undefined {
  return id.match(YEAR_PATTERN)?.[1]
}

/**
 * The immediately preceding window of equal length.
 *
 * Snaps to the 1st when the range it is derived from does, for the same reason
 * `resolveRange` does: Cost Explorer rejects a long range that starts mid-month.
 *
 * The caller still has to handle this returning something the provider cannot
 * serve at all — the prior year of a twelve-month range is twenty-four months
 * back, and Cost Explorer keeps thirteen. That is a fact about the API, not a
 * bug to route around here, and the Overview degrades to "no comparison"
 * rather than failing.
 */
export function previousRange(range: DateRange): DateRange {
  const start = new Date(`${range.start}T00:00:00Z`).getTime()
  const end = new Date(`${range.end}T00:00:00Z`).getTime()
  const span = end - start
  const previousStart = new Date(start - span).toISOString().slice(0, 10)

  return {
    start: range.start.endsWith('-01') ? `${previousStart.slice(0, 7)}-01` : previousStart,
    end: range.start,
  }
}

export function dayCount(range: DateRange): number {
  const start = new Date(`${range.start}T00:00:00Z`).getTime()
  const end = new Date(`${range.end}T00:00:00Z`).getTime()
  return Math.max(1, Math.round((end - start) / 86_400_000))
}
