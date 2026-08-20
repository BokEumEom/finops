import type { DateRange, Grain } from '@finops/focus'

/**
 * Preset ids double as dictionary keys.
 *
 * The English label used to live here. It moved to the dictionaries so that
 * adding a language cannot leave one dropdown in the wrong one — and so this
 * module, which does date arithmetic, stops owning presentation.
 */
export type RangePresetId = '7d' | '30d' | '90d' | '6m' | '12m' | 'all'

/** A rolling window of days. Every bucket is a finished day. */
export interface DailyPreset {
  readonly id: RangePresetId
  readonly grain: 'daily'
  readonly days: number
}

/**
 * A window of whole calendar months.
 *
 * Counted in months rather than in days on purpose. "Last 12 months" measured as
 * 365 days back from today starts mid-month, which puts a partial bucket at each
 * end — and a short bar reads as a spending drop rather than as a month that has
 * not finished. `months: null` means everything the source holds.
 */
export interface MonthlyPreset {
  readonly id: RangePresetId
  readonly grain: 'monthly'
  readonly months: number | null
}

export type RangePreset = DailyPreset | MonthlyPreset

/**
 * Ranges are expressed relative to the dataset's own end date rather than to
 * wall-clock today. Billing data always lags, so anchoring to "now" would leave
 * every default view ending in a few empty days and make the tool look broken.
 */
export const RANGE_PRESETS: readonly RangePreset[] = [
  { id: '7d', grain: 'daily', days: 7 },
  { id: '30d', grain: 'daily', days: 30 },
  { id: '90d', grain: 'daily', days: 90 },
  { id: '6m', grain: 'monthly', months: 6 },
  { id: '12m', grain: 'monthly', months: 12 },
  // Everything the source holds. The reference report calls this "전체 19개월";
  // here the span is discovered rather than hard-coded, so the label says "all".
  { id: 'all', grain: 'monthly', months: null },
]

/**
 * Six complete months.
 *
 * Monthly rather than daily because every headline on this dashboard is a
 * month-over-month statement, and a daily default made the change analysis offer
 * "16 Aug → 17 Aug" as its comparison — arithmetically correct and useless.
 *
 * Six rather than twelve because the Overview compares against the *preceding*
 * window of equal length, and Cost Explorer keeps thirteen months. The year
 * before a twelve-month range is twenty-four months back, so a twelve-month
 * default would silently cost the page its headline delta.
 */
export const DEFAULT_RANGE_ID: RangePresetId = '6m'

/** Marks a window typed into the from~to control rather than picked as a preset. */
export const CUSTOM_RANGE_ID = 'custom'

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

/** `2026-08-18` → `2026-08-01`. */
function monthStart(iso: string): string {
  return `${iso.slice(0, 7)}-01`
}

/** Month arithmetic that does not drift: rebuilt from year and month, not from days. */
function addMonths(iso: string, delta: number): string {
  const year = Number(iso.slice(0, 4))
  const month = Number(iso.slice(5, 7)) - 1 + delta
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10)
}

const YEAR_PATTERN = /^y(\d{4})$/
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/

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
 * The exclusive end of the last month that has actually finished.
 *
 * Billing data ends today, so a monthly window anchored on the dataset end always
 * had a stub bucket for the month in progress — on the 17th of August that bucket
 * held seventeen days of charges and drew as a collapse. Every month-over-month
 * figure on this dashboard inherited it: the change analysis headlined a
 * double-digit drop, and the driver tables attributed it to whichever service
 * happened to be largest.
 *
 * Month-to-date is not lost, it is just not *monthly* — the daily presets still
 * show it, where a short final day is expected rather than misleading.
 */
export function lastCompleteMonthEnd(dataset: Dataset): string {
  const boundary = monthStart(dataset.endDate)
  // A source holding less than one finished month would otherwise resolve to an
  // empty window. Showing the partial month beats showing nothing at all.
  return boundary > monthStart(dataset.startDate) ? boundary : dataset.endDate
}

/**
 * Turn any range id into dates — a rolling window, a calendar year, or `all`.
 *
 * Calendar years are clamped to what the dataset holds. Asking a provider for a
 * year it has no data for returns an empty chart, which reads as "you spent
 * nothing" rather than "that is outside the window". A year entirely outside the
 * dataset falls back to the default rather than producing an empty range, which
 * Cost Explorer rejects outright.
 */
export function resolveRangeId(id: string | undefined, dataset: Dataset): ResolvedRange {
  const monthlyEnd = lastCompleteMonthEnd(dataset)
  const firstMonth = monthStart(dataset.startDate)
  const year = id?.match(YEAR_PATTERN)?.[1]

  if (year && id) {
    const start = `${year}-01-01`
    const end = `${Number(year) + 1}-01-01`
    const clamped = {
      start: start < firstMonth ? firstMonth : start,
      end: end > monthlyEnd ? monthlyEnd : end,
    }
    if (clamped.end <= clamped.start) return resolveRangeId(DEFAULT_RANGE_ID, dataset)
    return { id, grain: 'monthly', range: clamped }
  }

  const preset = findPreset(id)

  if (preset.grain === 'daily') {
    return {
      id: preset.id,
      grain: 'daily',
      range: { start: shift(dataset.endDate, -preset.days), end: dataset.endDate },
    }
  }

  const start = preset.months === null ? firstMonth : addMonths(monthlyEnd, -preset.months)
  return {
    id: preset.id,
    grain: 'monthly',
    range: { start: start < firstMonth ? firstMonth : start, end: monthlyEnd },
  }
}

/**
 * Every finished month the dataset covers, oldest first, as `YYYY-MM`.
 *
 * This is the option list for the from~to control, so it deliberately stops at
 * the last complete month for the same reason `lastCompleteMonthEnd` does.
 */
export function monthsIn(dataset: Dataset): readonly string[] {
  const end = lastCompleteMonthEnd(dataset)
  const months: string[] = []

  let cursor = monthStart(dataset.startDate)
  // Bounded so a malformed meta cannot spin here. Twenty years is far beyond any
  // provider's retention.
  while (cursor < end && months.length < 240) {
    months.push(cursor.slice(0, 7))
    cursor = addMonths(cursor, 1)
  }

  return months
}

/**
 * An explicit `YYYY-MM` … `YYYY-MM` window, inclusive of both ends.
 *
 * Returns undefined rather than guessing when either bound is malformed or falls
 * outside the dataset: a range the provider cannot serve fails as a 500, and a
 * silently substituted one is worse — the numbers change and the control still
 * says what you asked for.
 */
export function resolveMonthRange(
  from: string,
  to: string,
  dataset: Dataset,
): ResolvedRange | undefined {
  if (!MONTH_PATTERN.test(from) || !MONTH_PATTERN.test(to)) return undefined

  const months = monthsIn(dataset)
  if (!months.includes(from) || !months.includes(to)) return undefined

  // Reversed bounds are a slip, not an error: the user picked a later "from"
  // than "to" and meant the window between them.
  const [low, high] = from <= to ? [from, to] : [to, from]
  const rawEnd = addMonths(`${high}-01`, 1)

  return {
    id: CUSTOM_RANGE_ID,
    grain: 'monthly',
    range: {
      start: `${low}-01`,
      end: rawEnd > dataset.endDate ? dataset.endDate : rawEnd,
    },
  }
}

export interface RangeQuery {
  readonly range?: string | undefined
  readonly from?: string | undefined
  readonly to?: string | undefined
}

/** The from~to pair wins when it is valid; otherwise the preset or year id does. */
export function resolveViewRange(query: RangeQuery, dataset: Dataset): ResolvedRange {
  if (query.from && query.to) {
    const custom = resolveMonthRange(query.from, query.to, dataset)
    if (custom) return custom
  }
  return resolveRangeId(query.range, dataset)
}

/**
 * The inclusive `YYYY-MM` bounds a resolved range covers.
 *
 * `range.end` is exclusive, so the last *covered* month is the one containing the
 * day before it. Without that step the control offered to show "through August"
 * for a window that stops at the end of July.
 */
export function monthBounds(range: DateRange): { readonly from: string; readonly to: string } {
  return { from: range.start.slice(0, 7), to: shift(range.end, -1).slice(0, 7) }
}

/**
 * How long the window is, in the unit its grain is counted in.
 *
 * Derived from the range, deliberately, because the obvious alternative is
 * wrong: counting the rows a query returned. Both sources drop empty buckets —
 * the SQLite store by `GROUP BY`, and the Cost Explorer adapter explicitly, with
 * `if (amount !== 0)` — so a month with no charges, or a weekend on a small
 * account, shrinks the row count without shortening the window. The page would
 * then say "vs the previous 22 days" of a comparison that really covered 30,
 * and every figure beside it would stay correct, which is what makes it hard to
 * notice.
 *
 * Monthly ranges snap to month boundaries, so the month arithmetic is exact
 * rather than a division by an average month.
 */
export function rangeLength(range: DateRange, grain: Grain): number {
  if (grain !== 'monthly') {
    return Math.round(
      (Date.parse(`${range.end}T00:00:00Z`) - Date.parse(`${range.start}T00:00:00Z`)) / 86_400_000,
    )
  }

  // `end` is exclusive, so the last month in the window is the one before it.
  const last = shift(range.end, -1)
  const months = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7))
  return months(last) - months(range.start) + 1
}

/**
 * The quick picks to offer, given what the dataset actually covers.
 *
 * Calendar years are derived rather than listed: a dataset spanning 2025–26
 * offers both, one spanning only 2026 offers one, and neither case needs a
 * release to stay correct. The reference report hard-codes "2025년 / 2026년",
 * which is right for a report generated once and wrong for a live dashboard.
 *
 * The last year comes from the last *complete* month, not from the dataset end.
 * On 5 January a dashboard would otherwise offer a "2027" chip covering four
 * days that no monthly view will ever show.
 *
 * The daily presets are here too, and this is the *only* place they appear. They
 * used to live in a second dropdown alongside the chips, which meant two
 * controls describing one piece of state — and they disagreed the moment a chip
 * produced an id the dropdown had no option for.
 */
export function quickPicks(dataset: Dataset): readonly string[] {
  const firstYear = Number(dataset.startDate.slice(0, 4))
  const lastYear = Number(shift(lastCompleteMonthEnd(dataset), -1).slice(0, 4))

  const years = Number.isFinite(firstYear)
    ? Array.from({ length: Math.max(0, lastYear - firstYear + 1) }, (_, i) => `y${firstYear + i}`)
    : []

  return ['7d', '30d', '90d', '6m', '12m', ...years, 'all']
}

/** `y2026` → `2026`. Returns undefined for a rolling preset. */
export function yearOf(id: string): string | undefined {
  return id.match(YEAR_PATTERN)?.[1]
}

/**
 * The immediately preceding window of equal length.
 *
 * Snaps to the 1st when the range it is derived from does, for the same reason
 * `resolveRangeId` does: Cost Explorer rejects a long range that starts mid-month.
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
    start: range.start.endsWith('-01') ? monthStart(previousStart) : previousStart,
    end: range.start,
  }
}

export function dayCount(range: DateRange): number {
  const start = new Date(`${range.start}T00:00:00Z`).getTime()
  const end = new Date(`${range.end}T00:00:00Z`).getTime()
  return Math.max(1, Math.round((end - start) / 86_400_000))
}
