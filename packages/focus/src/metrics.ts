import type { CostColumn } from './columns'

/**
 * Which cost column a view is reporting on.
 *
 * This choice is not cosmetic. Unblended cost charges a reserved instance's full
 * on-demand rate to whoever ran it and books the discount separately, so every
 * team covered by a commitment looks more expensive than it is and the team that
 * bought the commitment looks impossibly cheap. Amortized cost spreads the
 * commitment onto the workloads that consumed it, which is the only basis on
 * which a showback number survives contact with the team being shown it.
 *
 * @see https://techblog.woowahan.com/22855/
 */
export interface CostMetricDefinition {
  readonly column: CostColumn
  readonly label: string
  /** One line, shown next to the active metric so the number is never ambiguous. */
  readonly description: string
  /** The equivalent AWS Cost Explorer metric, for the adapter and the docs. */
  readonly awsCostExplorerMetric: string
}

export const COST_METRICS: Record<CostColumn, CostMetricDefinition> = {
  EffectiveCost: {
    column: 'EffectiveCost',
    label: 'Effective cost',
    description:
      'Commitment discounts amortized onto the workloads that used them. Use this for allocation and showback.',
    awsCostExplorerMetric: 'NetAmortizedCost',
  },
  BilledCost: {
    column: 'BilledCost',
    label: 'Billed cost',
    description: 'What lands on the invoice for this period. Use this to reconcile with finance.',
    awsCostExplorerMetric: 'NetUnblendedCost',
  },
  ListCost: {
    column: 'ListCost',
    label: 'List cost',
    description: 'Public rates before any discount. Use this to measure how much discounting earns.',
    awsCostExplorerMetric: 'UnblendedCost',
  },
  ContractedCost: {
    column: 'ContractedCost',
    label: 'Contracted cost',
    description: 'Negotiated rates before commitment discounts are applied.',
    awsCostExplorerMetric: 'UnblendedCost',
  },
}

/**
 * The default for every view.
 *
 * Blended cost is deliberately absent: it averages rates across a consolidated
 * billing family, so it describes no real account's costs and misleads in every
 * allocation context.
 */
export const DEFAULT_COST_METRIC: CostColumn = 'EffectiveCost'

/** The metrics offered in the UI, in the order they should appear. */
export const SELECTABLE_COST_METRICS: readonly CostColumn[] = [
  'EffectiveCost',
  'BilledCost',
  'ListCost',
]
