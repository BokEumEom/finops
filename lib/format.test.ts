import { describe, expect, it } from 'vitest'
import {
  createAxisFormatter,
  formatCurrency,
  formatUnitCost,
  formatCurrencyCompact,
  formatPercent,
  formatSignedPercent,
  ticksFor,
} from './format'

/**
 * These cases all come from pointing the dashboard at a real AWS account.
 * Seeded data is uniformly large, so it never produced a sub-dollar amount or a
 * near-zero ratio — and both rendered wrongly the first time real numbers
 * arrived.
 */
describe('formatCurrency', () => {
  it('keeps cents on small amounts', () => {
    // The API spend counter read "$0" after 14 billable requests.
    expect(formatCurrency(0.14)).toBe('$0.14')
    expect(formatCurrency(9.99)).toBe('$9.99')
  })

  it('drops cents once the figure is large enough not to need them', () => {
    expect(formatCurrency(7141.32)).toBe('$7,141')
    expect(formatCurrency(250193)).toBe('$250,193')
  })

  it('never renders negative zero', () => {
    // "-$0 below list" appeared when list and billed cost were equal.
    expect(formatCurrency(-0.0001)).toBe('$0')
    expect(formatCurrency(0)).toBe('$0')
  })

  it('keeps genuine negatives', () => {
    expect(formatCurrency(-4227)).toBe('-$4,227')
  })
})

describe('formatPercent', () => {
  it('never renders negative zero', () => {
    expect(formatPercent(-0.000001)).toBe('0.0%')
    expect(formatSignedPercent(-0.000001)).toBe('0.0%')
  })

  it('signs genuine movement', () => {
    expect(formatSignedPercent(0.107)).toBe('+10.7%')
    expect(formatSignedPercent(-0.107)).toBe('-10.7%')
  })
})

describe('formatCurrencyCompact', () => {
  it('compacts large figures and zeroes near-zero ones', () => {
    expect(formatCurrencyCompact(7141)).toBe('$7.1K')
    expect(formatCurrencyCompact(-0.0001)).toBe('$0')
  })
})

describe('createAxisFormatter', () => {
  it('gives one axis one unit and one decimal count', () => {
    // `compact` picks its unit per value, so a single axis read
    // "$1만 · $7.5천 · $5천 · $2.5천 · $0" — three units, two decimal counts,
    // on five labels whose entire job is being compared to each other.
    const label = createAxisFormatter(10_000)
    expect(ticksFor(9_400).map(label)).toEqual(['$0', '$2,500', '$5,000', '$7,500', '$10,000'])
  })

  it('keeps the same unit in Korean', () => {
    // Not a translation of the English unit — the point is that 만 and 천 do not
    // appear on the same axis, whichever one the locale would have chosen.
    const label = createAxisFormatter(10_000, 'USD', 'ko')
    expect(ticksFor(9_400).map(label)).toEqual(['$0', '$2,500', '$5,000', '$7,500', '$10,000'])
  })

  it('goes compact only past a million, and still to fixed digits', () => {
    // Full figures stop fitting the gutter. `$1.0M` beside `$1.5M`, never `$1M`.
    const label = createAxisFormatter(2_000_000)
    expect(ticksFor(1_900_000).map(label)).toEqual(['$0.0', '$500.0K', '$1.0M', '$1.5M', '$2.0M'])
  })
})

/**
 * A unit rate is not a bill, and formatting it like one erases it.
 *
 * Cost per order, per request, per GB — these are routinely sub-cent, and every
 * money formatter in this file is deliberately tuned for bill-sized figures.
 * Handing $0.0108 to `formatCurrency` gives "$0.01"; handing an axis a maximum
 * of 0.011 gave five ticks all reading "$0". Found by rendering the unit
 * economics screen, which is the first view whose numbers live down here.
 */
describe('formatUnitCost', () => {
  it('keeps four decimals for a sub-cent rate', () => {
    expect(formatUnitCost(0.0108)).toBe('$0.0108')
  })

  it('goes further for a rate that is sub-thousandth, as cost per request is', () => {
    expect(formatUnitCost(0.000523)).toBe('$0.000523')
  })

  it('does not round a real rate away to zero', () => {
    expect(formatUnitCost(0.0004)).not.toBe('$0.00')
    expect(formatUnitCost(0.0004)).not.toBe('$0')
  })

  it('formats an ordinary rate the way money is normally written', () => {
    expect(formatUnitCost(1.5)).toBe('$1.50')
    expect(formatUnitCost(12.5)).toBe('$12.50')
  })

  it('renders an exact zero plainly rather than as $0.000000', () => {
    expect(formatUnitCost(0)).toBe('$0.00')
  })

  it('keeps the narrow symbol in Korean, like every other figure here', () => {
    expect(formatUnitCost(0.0108, 'USD', 'ko')).toContain('$')
    expect(formatUnitCost(0.0108, 'USD', 'ko')).not.toContain('US$')
  })
})

describe('createAxisFormatter on small magnitudes', () => {
  it('does not collapse every tick to $0', () => {
    const format = createAxisFormatter(0.012)
    const ticks = ticksFor(0.012).map(format)

    expect(new Set(ticks).size).toBe(ticks.length)
    expect(ticks.filter((t) => t === '$0')).toHaveLength(0)
  })

  it('still writes whole dollars for a bill-sized axis', () => {
    const format = createAxisFormatter(10_000)

    expect(format(7500)).toBe('$7,500')
  })

  it('uses one decimal count for the whole axis, small or large', () => {
    const decimals = (s: string) => (s.split('.')[1] ?? '').length
    const ticks = ticksFor(0.012).map(createAxisFormatter(0.012)).filter((t) => t !== '$0.00')

    expect(new Set(ticks.map(decimals)).size).toBe(1)
  })
})
