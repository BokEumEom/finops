import { COST_METRICS } from '@finops/focus'
import { SHARED_COST_STRATEGIES, allocate, type SharedCostStrategy } from '@finops/core'
import { BarList } from '@/components/chart/BarList'
import { Card, PageHead } from '@/components/ui/Card'
import { FilterBar } from '@/components/ui/FilterBar'
import { StatTile } from '@/components/ui/StatTile'
import { buildColorScale } from '@/lib/colors'
import { formatCurrency, formatPercent } from '@/lib/format'
import { getPageContext, type SearchParams } from '@/lib/page-data'
import { getSource } from '@/lib/source'

const TAG_OPTIONS = [
  { value: 'team', label: 'Team' },
  { value: 'service', label: 'Service' },
  { value: 'env', label: 'Environment' },
] as const

function isStrategy(value: string | undefined): value is SharedCostStrategy {
  return SHARED_COST_STRATEGIES.some((s) => s.id === value)
}

/** Cost data is never baked into the build. See app/anomalies/page.tsx. */
export const dynamic = 'force-dynamic'

export default async function AllocationPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>
}) {
  const params = await searchParams
  const context = await getPageContext(params)
  const { range, metric, currency } = context

  const tagKeyParam = typeof params['tag'] === 'string' ? params['tag'] : undefined
  const tagKey = TAG_OPTIONS.some((t) => t.value === tagKeyParam) ? tagKeyParam! : 'team'

  const strategyParam = typeof params['split'] === 'string' ? params['split'] : undefined
  const strategy: SharedCostStrategy = isStrategy(strategyParam) ? strategyParam : 'unallocated'

  const rows = await getSource().queryCostsByTag(range, metric, tagKey, 'monthly')
  const result = allocate(
    rows.map((r) => ({ key: r.groupValue, cost: r.cost })),
    strategy,
  )

  const colorFor = buildColorScale(result.lines.map((l) => l.key))
  const activeStrategy = SHARED_COST_STRATEGIES.find((s) => s.id === strategy)!
  const unallocatedShare = result.total > 0 ? result.unallocated / result.total : 0

  return (
    <>
      <PageHead
        title="Allocation"
        description="Showback grouped directly on the tag value. Untagged cost is shown, never quietly spread — the gap is the tagging backlog, and hiding it removes the only reason anyone would close it."
      />

      <FilterBar
        extra={[
          { param: 'tag', label: 'Allocate by', value: tagKey, options: [...TAG_OPTIONS] },
          {
            param: 'split',
            label: 'Shared cost',
            value: strategy,
            options: SHARED_COST_STRATEGIES.map((s) => ({ value: s.id, label: s.label })),
          },
        ]}
      />

      <div className="grid grid-4" style={{ marginBottom: 16 }}>
        <StatTile
          label={`Total ${COST_METRICS[metric].label.toLowerCase()}`}
          value={formatCurrency(result.total, currency)}
          foot={<span>{range.start} to {range.end}</span>}
        />
        <StatTile
          label="Attributed"
          value={formatCurrency(result.total - result.unallocated, currency)}
          foot={<span>{formatPercent(1 - unallocatedShare)} of the total</span>}
        />
        <StatTile
          label="Unallocated"
          value={formatCurrency(result.unallocated, currency)}
          foot={
            <span>
              {strategy === 'unallocated'
                ? `${formatPercent(unallocatedShare)} carries no ${tagKey} tag`
                : `spread across ${result.lines.length} owners`}
            </span>
          }
        />
        <StatTile
          label="Owners"
          value={String(result.lines.length)}
          foot={<span>distinct {tagKey} values</span>}
        />
      </div>

      <div className="notice" style={{ marginBottom: 16 }}>
        <span aria-hidden style={{ lineHeight: 1.4 }}>
          ◆
        </span>
        <p style={{ margin: 0 }}>
          <strong>{activeStrategy.label}.</strong> {activeStrategy.description} Whatever the
          strategy, attributed plus unallocated always equals{' '}
          {formatCurrency(result.total, currency)} — the numbers reconcile to the invoice by
          construction.
        </p>
      </div>

      {/* Naming a known limitation on the screen it affects, rather than only in
          a plan document nobody reads before trusting a number. */}
      <div
        className="notice"
        style={{ marginBottom: 16, borderLeftColor: 'var(--warning)' }}
      >
        <span aria-hidden style={{ lineHeight: 1.4 }}>
          ◆
        </span>
        <p style={{ margin: 0 }}>
          <strong>Grouping is on the raw {tagKey} tag.</strong> If a {tagKey} is renamed,
          historical figures here move with it — a reorg silently rewrites the past. Keeping
          organizational structure in a separate, effective-dated mapping is what fixes that,
          and it is not built yet (M7).
        </p>
      </div>

      <div className="grid grid-2">
        <Card
          title={`Cost by ${tagKey}`}
          subtitle={`${COST_METRICS[metric].label}, ${range.start} to ${range.end}.`}
        >
          <BarList
            currency={currency}
            showShare={false}
            items={result.lines.map((line) => ({
              key: line.key,
              label: line.key,
              value: line.totalCost,
              color: colorFor(line.key),
              // Share of the true total, so it agrees with the table beside it —
              // a percentage computed over only the charted rows would not.
              note: formatPercent(line.share, 0),
            }))}
            emptyMessage={`No charge in this period carries a ${tagKey} tag.`}
          />
        </Card>

        <Card title="Breakdown" subtitle="Direct attribution versus assigned shared cost.">
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Owner</th>
                  <th scope="col" style={{ textAlign: 'right' }}>Direct</th>
                  <th scope="col" style={{ textAlign: 'right' }}>Shared</th>
                  <th scope="col" style={{ textAlign: 'right' }}>Total</th>
                  <th scope="col" style={{ textAlign: 'right' }}>Share</th>
                </tr>
              </thead>
              <tbody>
                {result.lines.map((line) => (
                  <tr key={line.key}>
                    <td className="name">
                      <span className="swatch" style={{ background: colorFor(line.key) }} aria-hidden />
                      {line.key}
                    </td>
                    <td className="num">{formatCurrency(line.directCost, currency)}</td>
                    <td className="num" style={{ color: line.sharedCost > 0 ? undefined : 'var(--ink-muted)' }}>
                      {line.sharedCost > 0 ? formatCurrency(line.sharedCost, currency) : '—'}
                    </td>
                    <td className="num" style={{ fontWeight: 600 }}>
                      {formatCurrency(line.totalCost, currency)}
                    </td>
                    <td className="num">{formatPercent(line.share)}</td>
                  </tr>
                ))}
                {result.unallocated > 0 ? (
                  <tr>
                    <td className="name" style={{ color: 'var(--ink-2)' }}>
                      <span
                        className="swatch"
                        style={{ background: 'var(--series-other)' }}
                        aria-hidden
                      />
                      Unallocated
                    </td>
                    <td className="num">{formatCurrency(result.unallocated, currency)}</td>
                    <td className="num" style={{ color: 'var(--ink-muted)' }}>—</td>
                    <td className="num" style={{ fontWeight: 600 }}>
                      {formatCurrency(result.unallocated, currency)}
                    </td>
                    <td className="num">{formatPercent(unallocatedShare)}</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  )
}
