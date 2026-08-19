import 'server-only'
import { z } from 'zod'
import {
  COST_METRICS,
  DEFAULT_COST_METRIC,
  DIMENSION_COLUMNS,
  GRAINS,
  SELECTABLE_COST_METRICS,
} from '@finops/focus'
import type { CostColumn, DateRange, DimensionColumn, Grain } from '@finops/focus'
import {
  SHARED_COST_STRATEGIES,
  allocate,
  quickWins,
  summarizeOptimizations,
  averageRatio,
  commitmentState,
  daysUntil,
  expiryImpact,
  groupByExpiry,
  recentMonthlyRates,
  summarizeLoss,
} from '@finops/core'
import type { SharedCostStrategy } from '@finops/core'
import { getSource } from '@/lib/source'

/**
 * MCP tool definitions, sharing the exact query path the UI uses.
 *
 * Nothing here knows about AWS. An agent asking `finops_query_costs` is asking a
 * FOCUS question, so when the Azure adapter lands these same tools answer it
 * without a line changing — the point of putting the abstraction under the core
 * rather than inside the dashboard.
 */

const REQUIRED_TAGS = ['team', 'service', 'env']

export const metricSchema = z
  .enum(SELECTABLE_COST_METRICS as unknown as [CostColumn, ...CostColumn[]])
  .default(DEFAULT_COST_METRIC)
  .describe(
    'Which cost column to report. EffectiveCost amortizes commitment discounts onto the workloads that used them and is the right basis for allocation; BilledCost is what appears on the invoice.',
  )

export const rangeSchema = z
  .object({
    start: z.iso.date().describe('Inclusive start date, YYYY-MM-DD.'),
    end: z.iso.date().describe('Exclusive end date, YYYY-MM-DD.'),
  })
  .describe('Half-open date range. Omit to use the most recent 30 days of data.')

/** Fall back to the dataset's own last 30 days rather than wall-clock today. */
async function resolveRange(input?: DateRange): Promise<DateRange> {
  if (input) return input
  const meta = await getSource().getMeta()
  const end = new Date(`${meta.endDate}T00:00:00Z`)
  const start = new Date(end.getTime() - 30 * 86_400_000)
  return { start: start.toISOString().slice(0, 10), end: meta.endDate }
}

function text(payload: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }] }
}

export const TOOLS = [
  {
    name: 'finops_query_costs',
    config: {
      title: 'Query costs',
      description:
        'Aggregate cost over a date range, grouped by up to three FOCUS dimensions. This is the general-purpose question; the other tools are shortcuts for common shapes.',
      inputSchema: z.object({
        range: rangeSchema.optional(),
        metric: metricSchema.optional(),
        grain: z.enum(GRAINS).default('daily').describe('Time bucket for the series.'),
        groupBy: z
          .array(z.enum(DIMENSION_COLUMNS as unknown as [DimensionColumn, ...DimensionColumn[]]))
          .max(3)
          .default([])
          .describe('FOCUS columns to group by. Empty returns a single total per bucket.'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe('Keep the top N groups by cost; the remainder is folded into "Other".'),
      }),
    },
    handler: async (args: {
      range?: DateRange
      metric?: CostColumn
      grain?: Grain
      groupBy?: DimensionColumn[]
      limit?: number
    }) => {
      const range = await resolveRange(args.range)
      const metric = args.metric ?? DEFAULT_COST_METRIC
      const result = await getSource().queryCosts({
        range,
        metric,
        grain: args.grain ?? 'daily',
        groupBy: args.groupBy ?? [],
        filters: [],
        ...(args.limit ? { limit: args.limit } : {}),
      })

      return text({
        range,
        metric,
        metricMeaning: COST_METRICS[metric].description,
        currency: result.currency,
        source: result.source,
        asOf: result.asOf,
        rows: result.rows,
      })
    },
  },

  {
    name: 'finops_list_dimensions',
    config: {
      title: 'List dimension values',
      description:
        'Enumerate the values a FOCUS dimension takes over a period, ranked by cost — use it to discover what is worth filtering on before querying.',
      inputSchema: z.object({
        column: z.enum(DIMENSION_COLUMNS as unknown as [DimensionColumn, ...DimensionColumn[]]),
        range: rangeSchema.optional(),
        limit: z.number().int().min(1).max(200).default(25),
      }),
    },
    handler: async (args: { column: DimensionColumn; range?: DateRange; limit?: number }) => {
      const range = await resolveRange(args.range)
      const values = await getSource().listDimensionValues(args.column, range, args.limit ?? 25)
      return text({ column: args.column, range, values })
    },
  },

  {
    name: 'finops_get_allocation',
    config: {
      title: 'Get allocation',
      description:
        'Showback by an organizational tag. Untagged cost is reported separately and never silently spread — the unallocated figure is the tagging backlog, in money.',
      inputSchema: z.object({
        tagKey: z.enum(['team', 'service', 'env']).default('team'),
        range: rangeSchema.optional(),
        metric: metricSchema.optional(),
        sharedCostStrategy: z
          .enum(['unallocated', 'proportional', 'even'])
          .default('unallocated')
          .describe('How to treat cost carrying no value for this tag.'),
      }),
    },
    handler: async (args: {
      tagKey?: 'team' | 'service' | 'env'
      range?: DateRange
      metric?: CostColumn
      sharedCostStrategy?: SharedCostStrategy
    }) => {
      const range = await resolveRange(args.range)
      const metric = args.metric ?? DEFAULT_COST_METRIC
      const rows = await getSource().queryCostsByTag(
        range,
        metric,
        args.tagKey ?? 'team',
        'monthly',
      )
      const result = allocate(
        rows.map((r) => ({ key: r.groupValue, cost: r.cost })),
        args.sharedCostStrategy ?? 'unallocated',
      )

      return text({
        range,
        metric,
        tagKey: args.tagKey ?? 'team',
        strategyMeaning: SHARED_COST_STRATEGIES.find((s) => s.id === result.strategy)?.description,
        ...result,
      })
    },
  },

  {
    name: 'finops_tag_coverage',
    config: {
      title: 'Tag coverage',
      description:
        'How much cost carries the required tags, weighted by money rather than resource count, plus the most expensive untagged resources.',
      inputSchema: z.object({
        range: rangeSchema.optional(),
        metric: metricSchema.optional(),
        requiredTags: z.array(z.string()).default(REQUIRED_TAGS),
      }),
    },
    handler: async (args: {
      range?: DateRange
      metric?: CostColumn
      requiredTags?: string[]
    }) => {
      const range = await resolveRange(args.range)
      const metric = args.metric ?? DEFAULT_COST_METRIC
      const report = await getSource().tagCoverage(
        range,
        metric,
        args.requiredTags ?? REQUIRED_TAGS,
      )
      return text({
        range,
        metric,
        coverageRatio: report.totalCost > 0 ? report.fullyTaggedCost / report.totalCost : 0,
        ...report,
      })
    },
  },

  {
    name: 'finops_explain_change',
    config: {
      title: 'Explain a change',
      description:
        'Attribute the cost difference between two periods to individual dimension values, so a spike can be traced to what caused it. Contributions sum to the total delta.',
      inputSchema: z.object({
        current: rangeSchema,
        previous: rangeSchema,
        metric: metricSchema.optional(),
        dimension: z
          .enum(DIMENSION_COLUMNS as unknown as [DimensionColumn, ...DimensionColumn[]])
          .default('ServiceName'),
      }),
    },
    handler: async (args: {
      current: DateRange
      previous: DateRange
      metric?: CostColumn
      dimension?: DimensionColumn
    }) => {
      const metric = args.metric ?? DEFAULT_COST_METRIC
      const dimension = args.dimension ?? 'ServiceName'
      const store = getSource()

      const [current, previous] = await Promise.all([
        store.queryCosts({
          range: args.current,
          metric,
          grain: 'monthly',
          groupBy: [dimension],
          filters: [],
        }),
        store.queryCosts({
          range: args.previous,
          metric,
          grain: 'monthly',
          groupBy: [dimension],
          filters: [],
        }),
      ])

      const totals = (rows: typeof current.rows) => {
        const map = new Map<string, number>()
        for (const row of rows) {
          const key = row.groups[dimension] ?? '(none)'
          map.set(key, (map.get(key) ?? 0) + row.cost)
        }
        return map
      }

      const now = totals(current.rows)
      const before = totals(previous.rows)
      const keys = new Set([...now.keys(), ...before.keys()])

      const contributions = [...keys]
        .map((key) => ({
          key,
          current: now.get(key) ?? 0,
          previous: before.get(key) ?? 0,
          change: (now.get(key) ?? 0) - (before.get(key) ?? 0),
        }))
        .filter((c) => Math.abs(c.change) > 0.01)
        .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))

      const totalChange = contributions.reduce((sum, c) => sum + c.change, 0)

      return text({ metric, dimension, totalChange, contributions })
    },
  },

  {
    name: 'finops_list_anomalies',
    config: {
      title: 'List anomalies',
      description:
        'Detected cost anomalies with their estimated spend above baseline and a probable cause.',
      inputSchema: z.object({}),
    },
    handler: async () => text({ anomalies: await getSource().listAnomalies() }),
  },

  {
    name: 'finops_list_budgets',
    config: {
      title: 'List budgets',
      description:
        'Budgets with month-to-date actuals and a straight-line projection to month end.',
      inputSchema: z.object({}),
    },
    handler: async () => {
      const budgets = await getSource().listBudgets()
      return text({
        budgets: budgets.map((b) => ({
          ...b,
          forecastBreach: b.forecast > b.monthlyLimit,
          utilization: b.monthlyLimit > 0 ? b.actual / b.monthlyLimit : null,
        })),
      })
    },
  },

  {
    name: 'finops_list_commitments',
    config: {
      title: 'List commitments',
      description:
        'Savings Plans and Reserved Instances: inventory with expiry dates, coverage, utilization, and loss structure. ' +
        'Coverage and utilization are different questions — coverage is the share of eligible spend a commitment paid for, ' +
        'utilization is the share of the commitment actually consumed. Low coverage means buy more; low utilization means ' +
        'buy less. Never combine them into one score, and never report the two loss figures netted against each other.',
      inputSchema: z.object({
        range: rangeSchema.optional(),
        grain: z.enum(['daily', 'monthly']).optional(),
      }),
    },
    handler: async (args: { range?: DateRange; grain?: Grain }) => {
      const range = await resolveRange(args.range)
      const grain = args.grain ?? 'monthly'
      const [report, meta] = await Promise.all([
        getSource().commitments(range, grain),
        getSource().getMeta(),
      ])

      const today = meta.endDate
      const loss = summarizeLoss(report.periods)
      const rates = recentMonthlyRates(report.periods, {
        excludeLast: grain === 'monthly' ? !range.end.endsWith('-01') : false,
      })

      return text({
        range,
        asOf: today,
        commitments: report.commitments.map((c) => ({
          ...c,
          state: commitmentState(c, today),
          daysRemaining: daysUntil(c.endDate, today),
        })),
        expiringSoon: groupByExpiry(report.commitments, today).map((group) => {
          const impact = expiryImpact(
            group.commitments,
            report.commitments,
            rates.savings,
            rates.unusedCommitment,
          )
          return {
            endDate: group.endDate,
            daysRemaining: group.daysRemaining,
            count: group.commitments.length,
            monthlyCommitment: group.monthlyCommitment,
            estimatedMonthlyIncreaseIfNotRenewed: impact.monthlyIncrease,
            // Stated so an agent relaying this figure can say so too.
            estimateBasis:
              'Apportioned by commitment size from portfolio-wide savings over the three most ' +
              'recent complete periods; assumes a uniform discount rate across the book.',
          }
        }),
        averages: {
          coverage: averageRatio(report.periods, (p) => p.coverage) ?? null,
          utilization: averageRatio(report.periods, (p) => p.utilization) ?? null,
        },
        loss,
        periods: report.periods,
        unavailable: report.unavailable,
        warning: meta.isSeed
          ? 'Synthetic seed data. These commitments do not exist.'
          : undefined,
      })
    },
  },

  {
    name: 'finops_list_optimizations',
    config: {
      title: 'List workload optimizations',
      description:
        'What to stop running, rather than what to pay less for: unattached and idle resources, over-provisioned sizes, ' +
        'and outdated generations, each with an estimated monthly saving, an implementation effort, and whether it is ' +
        'reversible. Two things to carry into any answer built on this. First, the estimates do NOT add up — each assumes ' +
        'the others are not taken, so never present the total as a number achievable by doing everything. Second, ' +
        'commitment purchases are deliberately absent here because finops_list_commitments reports them; adding the two ' +
        'totals together double-counts the same dollars.',
      inputSchema: z.object({
        quickWinsOnly: z
          .boolean()
          .optional()
          .describe('Only low-effort, reversible items — what a team could take this week.'),
      }),
    },
    handler: async (args: { quickWinsOnly?: boolean }) => {
      const [report, meta] = await Promise.all([
        getSource().optimizations(),
        getSource().getMeta(),
      ])

      const summary = summarizeOptimizations(report.optimizations)
      const items = args.quickWinsOnly ? quickWins(report.optimizations, 25) : report.optimizations

      return text({
        currency: report.currency,
        totalMonthlySavings: summary.totalMonthlySavings,
        resourceCount: summary.resourceCount,
        byAction: summary.byAction,
        quickWinMonthlySavings: quickWins(report.optimizations, 1000).reduce(
          (sum: number, w) => sum + w.monthlySavings,
          0,
        ),
        optimizations: items,
        estimateBasis:
          'Each saving assumes the other recommendations are not taken. Commitment purchases are ' +
          'excluded; see finops_list_commitments for those.',
        unavailable: report.unavailable,
        warning: meta.isSeed
          ? 'Synthetic seed data. These resources do not exist.'
          : undefined,
      })
    },
  },

  {
    name: 'finops_list_connections',
    config: {
      title: 'List connections',
      description:
        'Which providers are configured and where the data came from. Call this first if a number looks surprising — it reports whether the dashboard is on real or synthetic data.',
      inputSchema: z.object({}),
    },
    handler: async () => {
      const meta = await getSource().getMeta()
      return text({
        connections: meta.isSeed
          ? []
          : [{ provider: 'aws', status: 'connected', source: 'store' }],
        dataset: meta,
        warning: meta.isSeed
          ? 'No cloud account is connected. Every figure is synthetic seed data and must not be used for a real financial decision.'
          : undefined,
      })
    },
  },
] as const
