import { createMcpHandler } from 'mcp-handler'
import { COST_METRICS, DIMENSION_COLUMNS, SERVICE_CATEGORIES } from '@finops/focus'
import { getSource } from '@/lib/source'
import { TOOLS } from './tools'

/**
 * MCP endpoint over Streamable HTTP.
 *
 * Stateless by design — no Redis, no session store — which is what makes it
 * viable on a serverless runtime where any given request may hit a cold
 * instance that has never seen the conversation before.
 */
const handler = createMcpHandler(
  (server) => {
    for (const tool of TOOLS) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- tool handlers are individually typed; the registry is heterogeneous
      server.registerTool(tool.name, tool.config as any, tool.handler as any)
    }

    server.registerResource(
      'focus-schema',
      'focus://schema/1.2',
      {
        title: 'FOCUS 1.2 column reference',
        description:
          'The dimensions and cost metrics this server understands, so an agent can compose a valid query without guessing column names.',
        mimeType: 'application/json',
      },
      async (uri) => ({
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(
              {
                specification: 'FOCUS 1.2',
                dimensions: DIMENSION_COLUMNS,
                serviceCategories: SERVICE_CATEGORIES,
                metrics: Object.values(COST_METRICS).map((m) => ({
                  column: m.column,
                  label: m.label,
                  meaning: m.description,
                  awsEquivalent: m.awsCostExplorerMetric,
                })),
                defaultMetric: 'EffectiveCost',
              },
              null,
              2,
            ),
          },
        ],
      }),
    )

    server.registerResource(
      'connections',
      'finops://connections',
      {
        title: 'Configured connections',
        description: 'Provider connections and the provenance of the current dataset.',
        mimeType: 'application/json',
      },
      async (uri) => {
        const meta = await getSource().getMeta()
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: 'application/json',
              text: JSON.stringify({ dataset: meta, providers: meta.isSeed ? [] : ['aws'] }, null, 2),
            },
          ],
        }
      },
    )

    server.registerPrompt(
      'cost-spike-investigation',
      {
        title: 'Investigate a cost spike',
        description: 'Trace an unexpected increase to the service, account, and resource behind it.',
      },
      () => ({
        messages: [
          {
            role: 'user' as const,
            content: {
              type: 'text' as const,
              text: [
                'Investigate the most recent cost increase.',
                '',
                '1. Call finops_list_connections first and state plainly whether this is real or synthetic data.',
                '2. Call finops_list_anomalies to see what has already been detected.',
                '3. Use finops_explain_change to attribute the change by ServiceName, then narrow with SubAccountName and ResourceId.',
                '4. Report using EffectiveCost, and say so — under BilledCost a commitment-covered workload looks free, which would send the investigation to the wrong team.',
                '5. Finish with the single most likely cause and what would confirm it.',
              ].join('\n'),
            },
          },
        ],
      }),
    )

    server.registerPrompt(
      'monthly-finops-review',
      {
        title: 'Monthly FinOps review',
        description: 'Assemble the month-end review: spend, allocation, coverage, and budgets.',
      },
      () => ({
        messages: [
          {
            role: 'user' as const,
            content: {
              type: 'text' as const,
              text: [
                'Prepare a month-end FinOps review.',
                '',
                '- Total EffectiveCost and how it moved against the prior month (finops_query_costs, finops_explain_change).',
                '- Allocation by team, including the unallocated figure (finops_get_allocation). Do not spread untagged cost — report it.',
                '- Tag coverage against a 90% target and the most expensive untagged resources (finops_tag_coverage).',
                '- Budgets forecast to breach (finops_list_budgets).',
                '',
                'Frame increases against what the business got for them rather than as failures — a cost rise that tracks growth is a healthy signal, and a review that cannot tell the two apart trains teams to under-invest.',
              ].join('\n'),
            },
          },
        ],
      }),
    )
  },
  {
    serverInfo: { name: 'finops-dashboard', version: '0.1.0' },
    instructions:
      'Provider-agnostic cloud cost data shaped to the FOCUS 1.2 specification. Default to EffectiveCost for anything involving attribution to a team or service; use BilledCost only when reconciling with an invoice. Always check finops_list_connections before presenting figures as authoritative — the server may be running on synthetic seed data.',
  },
)

export { handler as GET, handler as POST }
