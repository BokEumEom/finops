/**
 * Turning raw cost into cost somebody owns.
 *
 * Two rules govern everything here:
 *
 *  1. **Nothing disappears.** Allocated plus unallocated always equals the total,
 *     to the cent. A showback report whose parts do not sum to the invoice gets
 *     argued with instead of acted on, and rightly so.
 *  2. **Unallocated is never hidden.** Silently spreading untagged cost across
 *     teams makes the report reconcile while destroying the signal that tagging
 *     is broken — which is the one thing the report could have fixed.
 */

export type SharedCostStrategy = 'unallocated' | 'proportional' | 'even'

export const SHARED_COST_STRATEGIES: readonly {
  id: SharedCostStrategy
  label: string
  description: string
}[] = [
  {
    id: 'unallocated',
    label: 'Leave unallocated',
    description:
      'Untagged cost stays in its own bucket. Honest by default — the bucket is the backlog.',
  },
  {
    id: 'proportional',
    label: 'Split proportionally',
    description:
      'Untagged cost is spread in proportion to each team’s directly-attributed spend.',
  },
  {
    id: 'even',
    label: 'Split evenly',
    description: 'Untagged cost is divided equally between teams, regardless of their size.',
  },
]

export interface AllocationInput {
  readonly key: string | null
  readonly cost: number
}

export interface AllocationLine {
  readonly key: string
  /** Cost attributed by the entity's own tags. */
  readonly directCost: number
  /** Share of the untagged pool assigned by the active strategy. */
  readonly sharedCost: number
  readonly totalCost: number
  readonly share: number
}

export interface AllocationResult {
  readonly lines: readonly AllocationLine[]
  /** Untagged cost that remains unattributed after the strategy runs. */
  readonly unallocated: number
  readonly total: number
  readonly strategy: SharedCostStrategy
}

/** Round to whole cents so repeated splits cannot accumulate float drift. */
function cents(value: number): number {
  return Math.round(value * 100) / 100
}

export function allocate(
  input: readonly AllocationInput[],
  strategy: SharedCostStrategy = 'unallocated',
): AllocationResult {
  const direct = new Map<string, number>()
  let untagged = 0

  for (const row of input) {
    if (row.key === null || row.key === '') untagged += row.cost
    else direct.set(row.key, (direct.get(row.key) ?? 0) + row.cost)
  }

  const total = cents([...direct.values()].reduce((a, b) => a + b, 0) + untagged)
  const entities = [...direct.entries()].sort((a, b) => b[1] - a[1])
  const directTotal = [...direct.values()].reduce((a, b) => a + b, 0)

  const shares = computeShares(entities, untagged, directTotal, strategy)

  // Whatever rounding leaves over goes to the largest recipient rather than
  // vanishing, which is what keeps the sum exact.
  const distributed = cents([...shares.values()].reduce((a, b) => a + b, 0))
  const remainder = cents(strategy === 'unallocated' ? 0 : untagged - distributed)
  const largest = entities[0]?.[0]
  if (largest && remainder !== 0) shares.set(largest, (shares.get(largest) ?? 0) + remainder)

  const lines: AllocationLine[] = entities.map(([key, directCost]) => {
    const sharedCost = cents(shares.get(key) ?? 0)
    const totalCost = cents(directCost + sharedCost)
    return {
      key,
      directCost: cents(directCost),
      sharedCost,
      totalCost,
      share: total > 0 ? totalCost / total : 0,
    }
  })

  return {
    lines: lines.sort((a, b) => b.totalCost - a.totalCost),
    unallocated: strategy === 'unallocated' ? cents(untagged) : 0,
    total,
    strategy,
  }
}

function computeShares(
  entities: readonly (readonly [string, number])[],
  untagged: number,
  directTotal: number,
  strategy: SharedCostStrategy,
): Map<string, number> {
  const shares = new Map<string, number>()
  if (strategy === 'unallocated' || untagged <= 0 || entities.length === 0) return shares

  if (strategy === 'even') {
    const perEntity = untagged / entities.length
    for (const [key] of entities) shares.set(key, cents(perEntity))
    return shares
  }

  // Proportional. With no direct cost to weight by, fall back to an even split
  // rather than dividing by zero and emitting NaN across the whole report.
  if (directTotal <= 0) return computeShares(entities, untagged, directTotal, 'even')
  for (const [key, cost] of entities) shares.set(key, cents(untagged * (cost / directTotal)))
  return shares
}
