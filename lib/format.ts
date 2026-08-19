import { DEFAULT_LOCALE, bcp47, type Locale } from './i18n/locales'

/**
 * Every number a reader sees, formatted for their language.
 *
 * Two details that are not obvious and both came from looking at real output:
 *
 * **`currencyDisplay: 'narrowSymbol'`.** Korean CLDR renders USD as `US$7,141`.
 * That is correct and it is noise on a screen where every figure is the same
 * currency — and it is not what Korean cloud cost reports actually write. Narrow
 * symbol gives `$7,141` in both languages.
 *
 * **Compact notation is genuinely different, not just translated.** English
 * steps in thousands (`$37.5K`); Korean steps in 만 = 10⁴ (`$3.8만`). Forcing
 * English magnitudes on a Korean axis would be the kind of localization that
 * technically happened.
 */

/**
 * One cache per option set — never one cache shared by two.
 *
 * The key is `locale|currency`, so a second caller passing different options to
 * the same map silently receives the first caller's formatter. That happened:
 * the axis formatter asked `COMPACT` for fixed one-decimal output and got back
 * the general compact formatter, which had already been built with
 * *maximum* one decimal. `$1M` where `$1.0M` was asked for, and no error.
 */
type Cache = Map<string, Intl.NumberFormat>

const WHOLE: Cache = new Map()
const CENTS: Cache = new Map()
const COMPACT: Cache = new Map()
const AXIS_COMPACT: Cache = new Map()

function formatter(
  cache: Cache,
  locale: Locale,
  currency: string,
  options: Intl.NumberFormatOptions,
): Intl.NumberFormat {
  // Locale is part of the key: caching on currency alone returned an English
  // formatter to a Korean reader, whichever language rendered first.
  const key = `${locale}|${currency}`
  const cached = cache.get(key)
  if (cached) return cached

  const created = new Intl.NumberFormat(bcp47(locale), {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    ...options,
  })
  cache.set(key, created)
  return created
}

/**
 * Amounts below ten dollars keep their cents.
 *
 * Whole dollars are right for a $250,000 bill and wrong for the API spend
 * counter, which showed "$0" after fourteen billable Cost Explorer requests —
 * a meter reading zero while it charges you is worse than no meter.
 */
const CENTS_THRESHOLD = 10

/** Kill negative zero: `-$0` and `-0.0%` read as a real negative, and are not. */
function denormalize(value: number, epsilon: number): number {
  return Math.abs(value) < epsilon ? 0 : value
}

export function formatCurrency(value: number, currency = 'USD', locale: Locale = DEFAULT_LOCALE): string {
  const amount = denormalize(value, 0.005)

  return Math.abs(amount) < CENTS_THRESHOLD && amount !== 0
    ? formatter(CENTS, locale, currency, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(amount)
    : formatter(WHOLE, locale, currency, { maximumFractionDigits: 0 }).format(amount)
}

/**
 * Decimal places that keep a small figure legible.
 *
 * Not significant-digit rounding: every tick on one axis, and every row in one
 * column, has to use the *same* count or they stop being comparable — which is
 * the lesson `createAxisFormatter` already records for units.
 */
function digitsForMagnitude(magnitude: number): number {
  if (magnitude >= 10) return 2
  if (magnitude >= 1) return 2
  if (magnitude >= 0.01) return 4
  return 6
}

/** One cache per decimal count, for the same reason the others are separate. */
const RATE_CACHES = new Map<number, Cache>()

function rateCache(digits: number): Cache {
  const existing = RATE_CACHES.get(digits)
  if (existing) return existing
  const created: Cache = new Map()
  RATE_CACHES.set(digits, created)
  return created
}

/**
 * A rate, not a bill: `$0.0108` per order, `$0.000523` per request.
 *
 * Every other money formatter here is tuned for bill-sized figures — whole
 * dollars above ten, cents below, and anything under half a cent snapped to zero
 * so `-$0` cannot appear. That is right for a $250,000 estate and it erases a
 * unit cost, which lives two to four orders of magnitude further down and is
 * *supposed* to. `formatCurrency(0.0108)` returns "$0.01", which is the figure
 * rounded to nothing at exactly the precision the reader came for.
 *
 * Separate function rather than a wider `formatCurrency`, because the two answer
 * different questions and the bill-sized rounding is deliberate.
 */
export function formatUnitCost(
  value: number,
  currency = 'USD',
  locale: Locale = DEFAULT_LOCALE,
): string {
  const digits = value === 0 ? 2 : digitsForMagnitude(Math.abs(value))

  return formatter(rateCache(digits), locale, currency, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value)
}

/** `$4.2M` / `$420만` — axis ticks and dense tables where the full figure will not fit. */
export function formatCurrencyCompact(
  value: number,
  currency = 'USD',
  locale: Locale = DEFAULT_LOCALE,
): string {
  return formatter(COMPACT, locale, currency, {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(denormalize(value, 0.005))
}

export function formatPercent(ratio: number, digits = 1): string {
  return `${(denormalize(ratio, 0.5 * 10 ** -(digits + 2)) * 100).toFixed(digits)}%`
}

export function formatSignedPercent(ratio: number, digits = 1): string {
  const value = denormalize(ratio, 0.5 * 10 ** -(digits + 2))
  return `${value > 0 ? '+' : ''}${(value * 100).toFixed(digits)}%`
}

export function formatCount(value: number, locale: Locale = DEFAULT_LOCALE): string {
  return new Intl.NumberFormat(bcp47(locale)).format(value)
}

/** `Jul 14` / `7월 14일` — axis and table dates. Parsed as UTC so the label never shifts a day. */
export function formatDay(iso: string, locale: Locale = DEFAULT_LOCALE): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(bcp47(locale), {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
}

export function formatDayLong(iso: string, locale: Locale = DEFAULT_LOCALE): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(bcp47(locale), {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/** Accepts `YYYY-MM` or `YYYY-MM-DD`. */
export function formatMonth(iso: string, locale: Locale = DEFAULT_LOCALE): string {
  return new Date(`${iso.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString(bcp47(locale), {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

export function formatPeriod(
  iso: string,
  grain: 'daily' | 'monthly',
  locale: Locale = DEFAULT_LOCALE,
): string {
  return grain === 'monthly' ? formatMonth(iso, locale) : formatDay(iso, locale)
}

/** Round axis ticks to human numbers: 1, 2, 2.5, 5 × a power of ten. */
export function niceCeiling(value: number): number {
  if (value <= 0) return 1
  const magnitude = 10 ** Math.floor(Math.log10(value))
  const normalized = value / magnitude
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10
  return step * magnitude
}

export function ticksFor(max: number, count = 4): number[] {
  const top = niceCeiling(max)
  return Array.from({ length: count + 1 }, (_, i) => (top / count) * i)
}

/** Above this, full figures stop fitting in the axis gutter and go compact. */
const AXIS_COMPACT_THRESHOLD = 1_000_000

/**
 * One formatter for one axis: every tick in the same unit, to the same digits.
 *
 * `compact` decides its unit per value, so a single axis read `$10만 · $7.5천 ·
 * $5천 · $2.5천 · $0` — three different units and two different decimal counts,
 * on five labels that exist to be compared. The magnitude of a bar became
 * something you worked out rather than something you saw.
 *
 * Full grouped figures up to a million: `$10,000 · $7,500 · $5,000`. They are
 * longer than `$10K`, and being unambiguous is worth the gutter. Past a million
 * they stop fitting, so the axis goes compact — still one unit for every tick,
 * because the choice is made once from the maximum rather than per label.
 */
export function createAxisFormatter(
  max: number,
  currency = 'USD',
  locale: Locale = DEFAULT_LOCALE,
): (value: number) => string {
  // Below a dollar, whole-dollar ticks all read "$0" — five identical labels on
  // an axis whose only job is to give the bars a magnitude. A unit-cost chart
  // lives entirely down here, so the decimal count comes from the maximum, once,
  // exactly as the unit does above a million.
  if (max < 1) {
    const digits = digitsForMagnitude(max)
    const rate = formatter(rateCache(digits), locale, currency, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })
    // Epsilon scales with the axis: a fixed 0.5 would snap every tick to zero.
    return (value) => rate.format(denormalize(value, 0.5 * 10 ** -digits))
  }

  if (max < AXIS_COMPACT_THRESHOLD) {
    const whole = formatter(WHOLE, locale, currency, { maximumFractionDigits: 0 })
    return (value) => whole.format(denormalize(value, 0.5))
  }

  const compact = formatter(AXIS_COMPACT, locale, currency, {
    notation: 'compact',
    // Fixed, not maximum: `$1.0M` beside `$1.5M` rather than `$1M` beside `$1.5M`.
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })
  return (value) => (value === 0 ? compact.format(0) : compact.format(denormalize(value, 0.5)))
}

/**
 * Locale- and currency-bound formatters.
 *
 * Threading `locale` through every call site would have added an argument to a
 * few hundred calls and left one behind sooner or later — a single English
 * figure in a Korean table, which nobody would report as a bug. Binding once per
 * request makes the call sites *shorter* than before, and makes forgetting
 * impossible rather than merely unlikely.
 */
export interface Formatters {
  readonly locale: Locale
  readonly currencyCode: string
  currency(value: number): string
  /** A rate rather than a bill — cost per order, per request. Keeps sub-cent precision. */
  unitCost(value: number): string
  compact(value: number): string
  /** Bind once per axis from its maximum, then use for every tick on it. */
  axis(max: number): (value: number) => string
  percent(ratio: number, digits?: number): string
  signedPercent(ratio: number, digits?: number): string
  count(value: number): string
  day(iso: string): string
  dayLong(iso: string): string
  month(iso: string): string
  period(iso: string, grain: 'daily' | 'monthly'): string
}

export function createFormatters(locale: Locale, currencyCode = 'USD'): Formatters {
  return {
    locale,
    currencyCode,
    currency: (value) => formatCurrency(value, currencyCode, locale),
    unitCost: (value) => formatUnitCost(value, currencyCode, locale),
    compact: (value) => formatCurrencyCompact(value, currencyCode, locale),
    axis: (max) => createAxisFormatter(max, currencyCode, locale),
    percent: (ratio, digits) => formatPercent(ratio, digits),
    signedPercent: (ratio, digits) => formatSignedPercent(ratio, digits),
    count: (value) => formatCount(value, locale),
    day: (iso) => formatDay(iso, locale),
    dayLong: (iso) => formatDayLong(iso, locale),
    month: (iso) => formatMonth(iso, locale),
    period: (iso, grain) => formatPeriod(iso, grain, locale),
  }
}
