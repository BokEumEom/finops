import { describe, expect, it } from 'vitest'
import { COST_COLUMNS, DIMENSION_COLUMNS } from '@finops/focus'
import type { CostColumn, DateRange, DimensionColumn } from '@finops/focus'
import { ProviderError, type Connection, type CostProvider } from '@finops/core'

/**
 * The contract, as tests any adapter has to pass.
 *
 * `CostProvider` says an adapter is finished when it passes this suite, and
 * until now the suite did not exist — which made the extensibility claim a
 * comment. A type signature is not a contract: it cannot say that a bucket must
 * fall inside the range that was asked for, that a group key must be the one
 * that was requested, or that an unanswerable question must be *refused* rather
 * than quietly answered with less than was asked for. Those are the promises the
 * screens are built on, and every one of them is a promise a second adapter can
 * break while typechecking perfectly.
 *
 * Written against the interface and never against a provider. The point is that
 * one file describes what "an adapter" means, so the second one is judged by the
 * same standard as the first rather than by whatever the first happened to do.
 *
 * Every subject runs against a stub. A suite that reached a real Cost Explorer
 * would bill the maintainer $0.01 a request per CI run and would fail
 * differently depending on whose account it ran in.
 */
export interface ConformanceSubject {
  readonly provider: CostProvider
  readonly connection: Connection
  /** A range the stub answers for. Half-open, like every range here. */
  readonly range: DateRange
  /**
   * A dimension this provider declares support for.
   *
   * Supplied rather than derived so the stub can be primed with a matching
   * response: the suite checks the *shape* of what comes back, and a provider
   * cannot be asked to invent rows for a dimension its fixture does not carry.
   */
  readonly groupBy: DimensionColumn
}

const DAY_MS = 86_400_000

/** The last day a half-open range actually covers. */
function lastDay(range: DateRange): string {
  return new Date(Date.parse(`${range.end}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10)
}

export function runProviderConformance(name: string, make: () => ConformanceSubject): void {
  describe(`${name} — provider conformance`, () => {
    describe('capabilities', () => {
      it('declares at least one grain and one metric it can answer in', () => {
        const { provider } = make()
        const capabilities = provider.capabilities()

        expect(capabilities.grains.length).toBeGreaterThan(0)
        expect(capabilities.supportedMetrics.size).toBeGreaterThan(0)
      })

      it('names the dimensions it can group by, rather than leaving the planner to guess', () => {
        const { provider } = make()
        const capabilities = provider.capabilities()

        expect(capabilities.maxGroupByColumns).toBeGreaterThanOrEqual(1)
        expect(capabilities.supportedColumns.size).toBeGreaterThan(0)
        for (const column of capabilities.supportedColumns) {
          expect(DIMENSION_COLUMNS).toContain(column)
        }
      })

      /**
       * A provider with no resource-level data must not claim a window over it.
       * `resourceLevelDays: 14` beside `resourceLevel: false` reads as "detail
       * for a fortnight" to every caller that checks the number first.
       */
      it('does not advertise a resource window it has no resource data for', () => {
        const { provider } = make()
        const { resourceLevel, resourceLevelDays } = provider.capabilities()

        if (!resourceLevel) expect(resourceLevelDays).toBeNull()
        if (resourceLevelDays !== null) expect(resourceLevelDays).toBeGreaterThan(0)
      })

      it('states what a query costs, even when the answer is nothing', () => {
        const { provider } = make()
        const capabilities = provider.capabilities()

        // Zero is a real answer and a meaningful one — it is why the seeded
        // store and the Optimization Hub need no budget guard. What is not
        // allowed is leaving it undefined and letting the planner assume.
        expect(capabilities.costPerQueryUsd).toBeGreaterThanOrEqual(0)
        expect(Number.isFinite(capabilities.costPerQueryUsd)).toBe(true)
        expect(capabilities.maxHistoryMonths).toBeGreaterThanOrEqual(1)
      })
    })

    describe('queryCosts', () => {
      it('echoes back the question it was asked', async () => {
        const { provider, connection, range, groupBy } = make()
        const metric = [...provider.capabilities().supportedMetrics][0] as CostColumn
        const grain = provider.capabilities().grains[0] ?? 'daily'

        const result = await provider.queryCosts(connection, {
          range,
          metric,
          grain,
          groupBy: [groupBy],
          filters: [],
        })

        // A result set that disagrees with its own query is unreadable: every
        // caller labels the chart from the query and the axis from the result.
        expect(result.metric).toBe(metric)
        expect(result.grain).toBe(grain)
        expect(result.groupBy).toEqual([groupBy])
        expect(result.currency.length).toBeGreaterThan(0)
      })

      it('returns buckets shaped like the grain that was requested', async () => {
        const { provider, connection, range } = make()
        const metric = [...provider.capabilities().supportedMetrics][0] as CostColumn

        for (const grain of provider.capabilities().grains) {
          const result = await provider.queryCosts(connection, {
            range,
            metric,
            grain,
            groupBy: [],
            filters: [],
          })

          for (const row of result.rows) {
            // `2026-07` and `2026-07-01` are both plausible and only one of them
            // is right for a given grain. Every chart axis formats on this.
            expect(row.period).toMatch(grain === 'monthly' ? /^\d{4}-\d{2}$/ : /^\d{4}-\d{2}-\d{2}$/)
          }
        }
      })

      it('returns no bucket outside the range it was given', async () => {
        const { provider, connection, range } = make()
        const metric = [...provider.capabilities().supportedMetrics][0] as CostColumn

        for (const grain of provider.capabilities().grains) {
          const result = await provider.queryCosts(connection, {
            range,
            metric,
            grain,
            groupBy: [],
            filters: [],
          })

          for (const row of result.rows) {
            if (grain === 'monthly') {
              // The end is exclusive, so the last month in scope is the one the
              // last covered *day* falls in — not the month `end` names.
              expect(row.period >= range.start.slice(0, 7)).toBe(true)
              expect(row.period <= lastDay(range).slice(0, 7)).toBe(true)
            } else {
              expect(row.period >= range.start).toBe(true)
              expect(row.period < range.end).toBe(true)
            }
          }
        }
      })

      it('keys every row by exactly the columns that were grouped on', async () => {
        const { provider, connection, range, groupBy } = make()
        const metric = [...provider.capabilities().supportedMetrics][0] as CostColumn
        const grain = provider.capabilities().grains[0] ?? 'daily'

        const grouped = await provider.queryCosts(connection, {
          range,
          metric,
          grain,
          groupBy: [groupBy],
          filters: [],
        })

        for (const row of grouped.rows) {
          // Not "contains" — exactly. A caller reads `row.groups[column]` for the
          // column it asked for, and an adapter that answered under its own
          // provider-shaped key would hand every chart `undefined`.
          expect(Object.keys(row.groups)).toEqual([groupBy])
        }
      })

      it('returns bare buckets when nothing was grouped on', async () => {
        const { provider, connection, range } = make()
        const metric = [...provider.capabilities().supportedMetrics][0] as CostColumn
        const grain = provider.capabilities().grains[0] ?? 'daily'

        const total = await provider.queryCosts(connection, {
          range,
          metric,
          grain,
          groupBy: [],
          filters: [],
        })

        for (const row of total.rows) {
          expect(row.groups).toEqual({})
        }
      })

      it('never reports an amount that is not a number', async () => {
        const { provider, connection, range, groupBy } = make()
        const metric = [...provider.capabilities().supportedMetrics][0] as CostColumn
        const grain = provider.capabilities().grains[0] ?? 'daily'

        const result = await provider.queryCosts(connection, {
          range,
          metric,
          grain,
          groupBy: [groupBy],
          filters: [],
        })

        for (const row of result.rows) {
          // A missing amount has to become 0 or vanish. `NaN` propagates through
          // every sum on every screen and renders as "$NaN" hours later.
          expect(Number.isFinite(row.cost)).toBe(true)
        }
      })
    })

    /**
     * The half of the contract a type cannot express.
     *
     * Silently answering less than was asked is the failure this project is
     * built against: a 90-day request for resource detail served as 14 days of
     * data looks like a working screen, reconciles with nothing, and is believed.
     */
    describe('refusing what it cannot answer', () => {
      it('refuses a metric it does not support instead of substituting one', async () => {
        const { provider, connection, range } = make()
        const capabilities = provider.capabilities()
        const unsupported = COST_COLUMNS.find((column) => !capabilities.supportedMetrics.has(column))

        if (unsupported === undefined) {
          // A provider that answers every FOCUS cost column has nothing to
          // refuse. Asserting that is the honest alternative to skipping.
          expect(capabilities.supportedMetrics.size).toBe(COST_COLUMNS.length)
          return
        }

        await expect(
          provider.queryCosts(connection, {
            range,
            metric: unsupported,
            grain: capabilities.grains[0] ?? 'daily',
            groupBy: [],
            filters: [],
          }),
        ).rejects.toBeInstanceOf(ProviderError)
      })

      it('refuses a dimension it cannot group by instead of returning an ungrouped total', async () => {
        const { provider, connection, range } = make()
        const capabilities = provider.capabilities()
        const unsupported = DIMENSION_COLUMNS.find(
          (column) => !capabilities.supportedColumns.has(column),
        )

        if (unsupported === undefined) {
          expect(capabilities.supportedColumns.size).toBe(DIMENSION_COLUMNS.length)
          return
        }

        await expect(
          provider.queryCosts(connection, {
            range,
            metric: [...capabilities.supportedMetrics][0] as CostColumn,
            grain: capabilities.grains[0] ?? 'daily',
            groupBy: [unsupported],
            filters: [],
          }),
        ).rejects.toBeInstanceOf(ProviderError)
      })

      it('refuses more group-by columns than it declared it can take', async () => {
        const { provider, connection, range } = make()
        const capabilities = provider.capabilities()
        const groupable = [...capabilities.supportedColumns]

        // `FocusQuery` caps groupBy at three, so a provider taking three or more
        // can never be handed too many and has nothing to refuse.
        if (capabilities.maxGroupByColumns >= 3 || groupable.length <= capabilities.maxGroupByColumns) {
          expect(capabilities.maxGroupByColumns).toBeGreaterThanOrEqual(1)
          return
        }

        await expect(
          provider.queryCosts(connection, {
            range,
            metric: [...capabilities.supportedMetrics][0] as CostColumn,
            grain: capabilities.grains[0] ?? 'daily',
            groupBy: groupable.slice(0, capabilities.maxGroupByColumns + 1),
            filters: [],
          }),
        ).rejects.toBeInstanceOf(ProviderError)
      })
    })

    describe('checkConnection', () => {
      /**
       * The probe exists to explain a broken connection. One that throws takes
       * down the page whose job is to say which account is misconfigured.
       */
      it('answers rather than throwing, and dates its answer', async () => {
        const { provider, connection } = make()

        const health = await provider.checkConnection(connection)

        expect(typeof health.ok).toBe('boolean')
        expect(health.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
        expect(health.message.length).toBeGreaterThan(0)
      })
    })
  })
}
