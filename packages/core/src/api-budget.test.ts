import { describe, expect, it } from 'vitest'
import { createApiBudget, DEFAULT_BUDGET_WINDOW_MS } from './api-budget'
import { ProviderError } from './provider/types'

/**
 * A clock the test drives, so window rollover is exercised without waiting.
 *
 * `Date.now()` would make the interesting case — a process alive for longer than
 * one window — untestable, which is precisely how the bug below survived.
 */
function clock(start = 0) {
  let now = start
  return {
    now: () => now,
    advance(ms: number) {
      now += ms
    },
  }
}

function budget(ceilingUsd = 0.05, windowMs = DEFAULT_BUDGET_WINDOW_MS) {
  const time = clock()
  return {
    time,
    budget: createApiBudget({
      ceilingUsd,
      costPerRequestUsd: 0.01,
      windowMs,
      now: time.now,
    }),
  }
}

describe('createApiBudget', () => {
  it('refuses the call that would cross the ceiling, and names the operation', () => {
    const { budget: b } = budget(0.05)

    b.charge(5, 'queryCosts')

    expect(() => b.charge(1, 'listAnomalies')).toThrow(ProviderError)
    expect(() => b.charge(1, 'listAnomalies')).toThrow(/listAnomalies/)
  })

  it('does not spend the reserved capacity when canAfford is asked', () => {
    const { budget: b } = budget(0.05)

    expect(b.canAfford(5)).toBe(true)
    expect(b.spentUsd).toBe(0)
  })

  /**
   * The regression this file exists for.
   *
   * The counter used to accumulate for the lifetime of the process. On Vercel
   * that is invisible — instances are recycled constantly, so the counter is
   * effectively per-render. In a container it is not: `lib/source.ts` holds the
   * source in a module singleton, so one long-lived task reached the ceiling
   * once and then refused every live query until somebody restarted it.
   *
   * Both hosts run the same code and ADR-0007 made the container first-class, so
   * "bounded blast radius" has to mean the same thing on both.
   */
  it('resets once the window rolls, so a long-lived process recovers on its own', () => {
    const { budget: b, time } = budget(0.05)

    b.charge(5, 'queryCosts')
    expect(() => b.charge(1, 'queryCosts')).toThrow(ProviderError)

    time.advance(DEFAULT_BUDGET_WINDOW_MS)

    expect(b.canAfford(5)).toBe(true)
    expect(b.spentUsd).toBe(0)
    expect(() => b.charge(5, 'queryCosts')).not.toThrow()
  })

  it('does not reset partway through a window', () => {
    const { budget: b, time } = budget(0.05)

    b.charge(5, 'queryCosts')
    time.advance(DEFAULT_BUDGET_WINDOW_MS - 1)

    expect(b.spentUsd).toBeCloseTo(0.05)
    expect(() => b.charge(1, 'queryCosts')).toThrow(ProviderError)
  })

  it('reports spend for the current window, not for the life of the process', () => {
    const { budget: b, time } = budget(1)

    b.charge(10, 'queryCosts')
    expect(b.spentUsd).toBeCloseTo(0.1)

    time.advance(DEFAULT_BUDGET_WINDOW_MS)
    b.charge(1, 'queryCosts')

    expect(b.spentUsd).toBeCloseTo(0.01)
    expect(b.requestCount).toBe(1)
  })

  it('says how long the refusal lasts, because the caller cannot see the window', () => {
    const { budget: b } = budget(0.01)

    b.charge(1, 'queryCosts')

    expect(() => b.charge(1, 'queryCosts')).toThrow(/24h/)
  })
})
