import { describe, expect, it } from 'vitest'
import { findPreset, resolveRange } from './ranges'

describe('resolveRange', () => {
  it('snaps a monthly range to the first of the month', () => {
    // Cost Explorer rejects a long range that does not start on the 1st:
    // "your start date needs to be the first day of the month". The longest
    // preset returned a 500 against a live account while working against the
    // seeded store, which is why no test caught it.
    for (const id of ['6m', '12m', '13m'] as const) {
      const range = resolveRange(findPreset(id), '2026-08-18')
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
