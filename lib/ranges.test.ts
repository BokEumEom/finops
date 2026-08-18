import { describe, expect, it } from 'vitest'

const DATASET = { startDate: '2025-08-01', endDate: '2026-08-18' }
import { findPreset, quickPicks, resolveRange, resolveRangeId, yearOf } from './ranges'

describe('resolveRange', () => {
  it('snaps a monthly range to the first of the month', () => {
    // Cost Explorer rejects a long range that does not start on the 1st:
    // "your start date needs to be the first day of the month". The longest
    // preset returned a 500 against a live account while working against the
    // seeded store, which is why no test caught it.
    for (const id of ['6m', '12m', 'all'] as const) {
      const { range } = resolveRangeId(id, DATASET)
      expect(range.start.endsWith('-01'), `${id} -> ${range.start}`).toBe(true)
    }
  })

  it('leaves a daily range on the exact day', () => {
    // Daily views have no partial-bucket problem and snapping would silently
    // widen "last 7 days" to as much as five weeks.
    expect(resolveRange(findPreset('7d'), '2026-08-18').start).toBe('2026-08-11')
    expect(resolveRange(findPreset('30d'), '2026-08-18').start).toBe('2026-07-19')
  })

  it('keeps the end exclusive and untouched', () => {
    expect(resolveRange(findPreset('12m'), '2026-08-18').end).toBe('2026-08-18')
  })
})


describe('resolveRangeId', () => {
  it('resolves a calendar year to its own bounds', () => {
    const { range, grain } = resolveRangeId('y2026', DATASET)
    expect(range.start).toBe('2026-01-01')
    expect(grain).toBe('monthly')
  })

  it('clamps a year to what the dataset actually holds', () => {
    // Asking a provider for a year outside the window returns an empty chart,
    // which reads as "you spent nothing" rather than "that is out of range".
    const { range } = resolveRangeId('y2025', DATASET)
    expect(range.start).toBe('2025-08-01')

    const current = resolveRangeId('y2026', DATASET)
    expect(current.range.end).toBe('2026-08-18')
  })

  it('spans the whole dataset for `all`, starting on a month boundary', () => {
    const { range } = resolveRangeId('all', DATASET)
    expect(range).toEqual({ start: '2025-08-01', end: '2026-08-18' })
  })

  it('falls back to the default for an unknown id', () => {
    expect(resolveRangeId('nonsense', DATASET).id).toBe('30d')
    expect(resolveRangeId(undefined, DATASET).id).toBe('30d')
  })
})

describe('quickPicks', () => {
  it('derives the calendar years from the dataset rather than listing them', () => {
    // The reference report hard-codes "2025년 / 2026년" — correct for a report
    // generated once, wrong for a dashboard still running next January.
    expect(quickPicks(DATASET)).toEqual(['all', '6m', '12m', 'y2025', 'y2026'])
    expect(quickPicks({ startDate: '2026-03-01', endDate: '2026-08-18' })).toEqual([
      'all',
      '6m',
      '12m',
      'y2026',
    ])
  })
})

describe('yearOf', () => {
  it('reads a year id and ignores a rolling one', () => {
    expect(yearOf('y2026')).toBe('2026')
    expect(yearOf('12m')).toBeUndefined()
  })
})
