import { Card, PageHead } from '@/components/ui/Card'
import { StatTile } from '@/components/ui/StatTile'
import { STATUS_COLORS } from '@/lib/colors'
import { formatCurrency } from '@/lib/format'
import { resolveSource } from '@/lib/source'

export const dynamic = 'force-dynamic'

/**
 * Connection status, checked live.
 *
 * The health probe is the cheapest Cost Explorer call there is (one billable
 * request) and it is worth the cent: a permission problem that only shows up as
 * an empty chart on the Overview costs far more to diagnose.
 */
export default async function ConnectionsPage() {
  const resolved = resolveSource()

  if (resolved.isSeed) {
    return <SeedState reason={resolved.fallbackReason} />
  }

  const health = (await resolved.checkAll?.()) ?? []
  const healthy = health.filter((h) => h.health.ok).length
  const { host } = resolved

  // Describe the path actually in use. Stating "OIDC federation" everywhere was
  // wrong on every host but Vercel, on the one screen people open when
  // credentials are not working.
  const hops = [
    host.credentialSource,
    ...(resolved.usesHubRole ? ['hub role'] : []),
    ...(resolved.connections.some((c) => c.roleArn) ? ['member role + ExternalId'] : []),
  ]

  return (
    <>
      <PageHead
        title="Connections"
        description="Cloud accounts this dashboard reads from, and what each one is permitted to do."
      />

      <div className="grid grid-4" style={{ margin: '20px 0 16px' }}>
        <StatTile label="Accounts connected" value={`${healthy} / ${health.length}`} />
        <StatTile
          label="Running on"
          value={host.label}
          foot={<span>{hops.join(' → ')}</span>}
        />
        <StatTile
          label="API spend this instance"
          value={formatCurrency(resolved.budget?.spentUsd ?? 0, 'USD')}
          foot={
            <span>
              {resolved.budget?.requestCount ?? 0} billable requests · ceiling{' '}
              {formatCurrency(resolved.budget?.ceilingUsd ?? 0, 'USD')}
            </span>
          }
        />
        <StatTile
          label="Resource-level history"
          value="14 days"
          foot={<span>Cost Explorer limit</span>}
        />
      </div>

      <div className="grid" style={{ gap: 12, marginBottom: 16 }}>
        {health.map(({ connection, health: result }) => (
          <Card key={connection.id}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 20,
                alignItems: 'flex-start',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ minWidth: 0, flex: '1 1 420px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 5 }}>
                  <span className="badge">
                    <span
                      className="badge-dot"
                      style={{ background: result.ok ? STATUS_COLORS.good : STATUS_COLORS.critical }}
                      aria-hidden
                    />
                    {result.ok ? 'Connected' : 'Unavailable'}
                  </span>
                  <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                    {connection.roleArn ? 'cross-account role' : 'host identity'}
                  </span>
                </div>
                <h2 className="card-title" style={{ fontSize: 14.5 }}>
                  {connection.displayName}
                </h2>
                <p style={{ margin: '5px 0 0', color: 'var(--ink-2)', fontSize: 13.5 }}>
                  {result.message}
                </p>
                {result.missingPermissions?.length ? (
                  <p style={{ margin: '9px 0 0', fontSize: 12, color: 'var(--ink-muted)' }}>
                    Check these actions:{' '}
                    {result.missingPermissions.map((permission) => (
                      <code key={permission} style={{ marginRight: 8 }}>
                        {permission}
                      </code>
                    ))}
                  </p>
                ) : null}
              </div>
            </div>
          </Card>
        ))}
      </div>

      <Card title="What this deployment can do" subtitle="Bounded by design, not by backlog.">
        <ul
          style={{
            margin: 0,
            paddingLeft: 18,
            display: 'grid',
            gap: 9,
            fontSize: 13.5,
            color: 'var(--ink-2)',
          }}
        >
          <li>
            Read Cost Explorer, Budgets, and Cost Anomaly Detection. Nothing else, and nothing
            writable — the published IAM policy contains only <code>Get*</code>,{' '}
            <code>List*</code>, <code>Describe*</code> and <code>View*</code> actions, and CI
            fails the build if that stops being true.
          </li>
          <li>
            Hold no credential. This deployment&rsquo;s identity comes from{' '}
            {host.credentialSource}, and each member account is reached by a short-lived STS
            session guarded with an <code>ExternalId</code>. There is no{' '}
            <code>AWS_ACCESS_KEY_ID</code> variable on any host.
          </li>
          <li>
            Refuse to overspend. Cost Explorer bills per paginated request, so results are cached
            and a per-instance ceiling stops a wide query from paging indefinitely.
          </li>
        </ul>
      </Card>
    </>
  )
}

function SeedState({ reason }: { reason?: string }) {
  return (
    <>
      <PageHead title="Connections" description="Cloud accounts this dashboard reads from." />

      <div style={{ marginTop: 22 }}>
        <div className="empty">
          <h3>No cloud account is connected</h3>
          <p>
            Running on the generated FOCUS 1.2 dataset. {reason} Seed mode is not a placeholder
            that goes away — it stays the contributor and demo path, so the project can be
            developed and reviewed without anyone needing an AWS account.
          </p>
        </div>
      </div>

      <div className="grid grid-2" style={{ marginTop: 16 }}>
        <Card title="Connecting AWS" subtitle="Two environment variables and a role.">
          <ol
            style={{
              margin: 0,
              paddingLeft: 18,
              display: 'grid',
              gap: 9,
              fontSize: 13.5,
              color: 'var(--ink-2)',
            }}
          >
            <li>
              Deploy <code>deploy/cloudformation/finops-readonly-role.yaml</code> (or the
              Terraform module) into each account you want to read.
            </li>
            <li>
              On Vercel, set <code>FINOPS_AWS_HUB_ROLE_ARN</code> to the role your OIDC token is
              trusted to assume. Self-hosted on AWS, leave it unset — the task, pod, or instance
              role already is the identity.
            </li>
            <li>
              Set <code>FINOPS_AWS_ACCOUNTS</code> to a JSON array of{' '}
              <code>{'{ id, name, roleArn, externalId }'}</code>. An entry with a{' '}
              <code>roleArn</code> and no <code>externalId</code> is rejected at startup rather
              than silently accepted.
            </li>
          </ol>
        </Card>

        <Card title="What it will never do" subtitle="Permanent non-goals.">
          <ul
            style={{
              margin: 0,
              paddingLeft: 18,
              display: 'grid',
              gap: 9,
              fontSize: 13.5,
              color: 'var(--ink-2)',
            }}
          >
            <li>Request a write permission of any kind.</li>
            <li>Modify a cloud resource. Recommendations are surfaced; acting stays with you.</li>
            <li>Purchase or modify a commitment.</li>
          </ul>
        </Card>
      </div>
    </>
  )
}
