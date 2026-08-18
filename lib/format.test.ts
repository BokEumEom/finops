import { describe, expect, it } from 'vitest'
import { formatCurrency, formatCurrencyCompact, formatPercent, formatSignedPercent } from './format'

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
