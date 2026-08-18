const FULL = new Map<string, Intl.NumberFormat>()
const COMPACT = new Map<string, Intl.NumberFormat>()

function formatter(cache: Map<string, Intl.NumberFormat>, currency: string, compact: boolean) {
  const cached = cache.get(currency)
  if (cached) return cached

  const created = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    ...(compact
      ? { notation: 'compact', maximumFractionDigits: 1 }
      : { maximumFractionDigits: 0 }),
  })
  cache.set(currency, created)
  return created
}

export function formatCurrency(value: number, currency = 'USD'): string {
  return formatter(FULL, currency, false).format(value)
}

/** `$4.2M` — for axis ticks and dense tables where the full figure would not fit. */
export function formatCurrencyCompact(value: number, currency = 'USD'): string {
  return formatter(COMPACT, currency, true).format(value)
}

export function formatPercent(ratio: number, digits = 1): string {
  return `${(ratio * 100).toFixed(digits)}%`
}

export function formatSignedPercent(ratio: number, digits = 1): string {
  const sign = ratio > 0 ? '+' : ''
  return `${sign}${(ratio * 100).toFixed(digits)}%`
}

/** `Jul 14` — axis and table dates. Parsed as UTC so the label never shifts by a day. */
export function formatDay(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
}

export function formatDayLong(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/** Accepts `YYYY-MM` or `YYYY-MM-DD`. */
export function formatMonth(iso: string): string {
  return new Date(`${iso.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

export function formatPeriod(iso: string, grain: 'daily' | 'monthly'): string {
  return grain === 'monthly' ? formatMonth(iso) : formatDay(iso)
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
