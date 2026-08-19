import type { FocusRow } from '@finops/focus'
import type { Rng } from './random'

/**
 * Business volume for the seeded estate.
 *
 * Derived from the generated charges rather than invented beside them. The
 * commitment inventory was once written independently of the cost rows it was
 * supposed to describe — real-account figures pasted into a dataset thirty times
 * the size — and every number was individually plausible while the ratio between
 * them was nonsense. Cost per order is nothing *but* a ratio, so the same
 * mistake here would produce a screen that is wrong in exactly the dimension it
 * exists to show.
 *
 * So: pick a cost-per-order curve, then solve for the order count that the day's
 * actual cost implies. The curve is the story the demo tells — efficiency
 * improving through the middle of the window, then regressing — and the volume
 * follows from it.
 */

export interface SeedMetricRow {
  readonly metric: string
  readonly label: string
  readonly unit: string
  readonly aggregation: 'sum' | 'average'
  readonly date: string
  readonly value: number
}

/** Requests per order. Roughly an API-heavy consumer app. */
const REQUESTS_PER_ORDER = 47

/**
 * Cost per order over the window, as a fraction of the starting figure.
 *
 * Down to 0.82 around two-thirds through, then back up — the shape a real estate
 * makes when an optimization lands and then growth erodes it. A monotonic curve
 * would let every comparison on the screen point the same way, which is not what
 * this screen is for.
 */
function efficiencyAt(progress: number): number {
  const improvement = Math.sin(progress * Math.PI) * 0.18
  const drift = progress * 0.09
  return 1 - improvement + drift
}

const BASE_COST_PER_ORDER = 0.42

export function buildBusinessMetrics(
  rows: readonly FocusRow[],
  rng: Rng,
): readonly SeedMetricRow[] {
  const costByDay = new Map<string, number>()

  for (const row of rows) {
    // Purchases balance the commitment amortization and are not a cost of
    // serving an order; including them would double-count the covered spend.
    if (row.ChargeCategory === 'Purchase') continue
    costByDay.set(
      row.ChargePeriodStart,
      (costByDay.get(row.ChargePeriodStart) ?? 0) + row.EffectiveCost,
    )
  }

  const days = [...costByDay.keys()].sort()
  if (days.length === 0) return []

  const out: SeedMetricRow[] = []

  days.forEach((date, index) => {
    const cost = costByDay.get(date) ?? 0
    const progress = days.length > 1 ? index / (days.length - 1) : 0

    // ±3%, so the ratio is not suspiciously smooth and a reader can see that
    // cost per order is measured rather than declared.
    const noise = 1 + (rng.next() - 0.5) * 0.06
    const costPerOrder = BASE_COST_PER_ORDER * efficiencyAt(progress) * noise
    const orders = Math.round(cost / costPerOrder)

    out.push({
      metric: 'orders',
      label: 'Orders',
      unit: 'order',
      aggregation: 'sum',
      date,
      value: orders,
    })

    out.push({
      metric: 'requests',
      label: 'API requests',
      unit: 'request',
      aggregation: 'sum',
      date,
      value: Math.round(orders * REQUESTS_PER_ORDER * (1 + (rng.next() - 0.5) * 0.1)),
    })
  })

  return out
}

/** Long format, one row per metric per day — what a GROUP BY produces. */
export function toMetricsCsv(rows: readonly SeedMetricRow[]): string {
  const header = 'metric,label,unit,aggregation,date,value'
  const lines = rows.map(
    (r) => `${r.metric},${r.label},${r.unit},${r.aggregation},${r.date},${r.value}`,
  )
  return [header, ...lines].join('\n') + '\n'
}
