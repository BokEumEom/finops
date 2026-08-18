import { Card, PageHead } from '@/components/ui/Card'
import { getStore } from '@/lib/store'

/**
 * An honest empty state.
 *
 * No disabled "Connect AWS" button that does nothing when clicked — a control
 * that lies about what the software can do costs more trust than an empty page
 * costs patience.
 */
export default async function ConnectionsPage() {
  const meta = await getStore().getMeta()

  return (
    <>
      <PageHead
        title="Connections"
        description="Cloud accounts this dashboard reads from."
      />

      <div style={{ marginTop: 22 }}>
        <div className="empty">
          <h3>No cloud account is connected</h3>
          <p>
            Everything you are looking at comes from a generated FOCUS 1.2 dataset —{' '}
            {meta.rowCount.toLocaleString()} charge records spanning {meta.startDate} to{' '}
            {meta.endDate}. Seed mode is not a placeholder that goes away: it stays the
            contributor and demo path, so the project can be developed and reviewed without
            anyone needing an AWS account.
          </p>
        </div>
      </div>

      <div className="grid grid-2" style={{ marginTop: 16 }}>
        <Card
          title="What connecting AWS will do"
          subtitle="Milestone 2 — the live plane."
        >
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
              Exchange this deployment's Vercel OIDC token for short-lived AWS credentials via{' '}
              <code>sts:AssumeRoleWithWebIdentity</code>. No access key is ever stored.
            </li>
            <li>
              Assume a read-only role in each member account, guarded by a per-installation{' '}
              <code>ExternalId</code>.
            </li>
            <li>
              Read Cost Explorer with <code>NetAmortizedCost</code>, which maps to FOCUS{' '}
              <code>EffectiveCost</code> — the metric every screen here already defaults to.
            </li>
            <li>Fall back to seed mode automatically if no connection is configured.</li>
          </ol>
        </Card>

        <Card title="What it will never do" subtitle="Bounded by design, not by backlog.">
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
              Request a single write permission. The published IAM policy contains only{' '}
              <code>Get*</code>, <code>List*</code>, <code>Describe*</code> and{' '}
              <code>View*</code> actions, and CI fails the build if that stops being true.
            </li>
            <li>
              Modify a cloud resource. Recommendations are surfaced; acting on them stays with
              you.
            </li>
            <li>
              Purchase or modify a commitment. Rate optimization is analysed here, never
              executed.
            </li>
          </ul>
        </Card>
      </div>

      <div style={{ marginTop: 16 }}>
        <Card
          title="Adding a second provider"
          subtitle="Why Azure is an adapter rather than a rewrite."
        >
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-2)', maxWidth: '78ch' }}>
            Every screen in this dashboard reads FOCUS rows and nothing else — it has no idea
            whether a row came from an AWS linked account or an Azure subscription, because both
            arrive as <code>SubAccountId</code>. A provider is one package implementing one
            interface, and it is finished when it passes the shared conformance suite. The gate on
            that claim is deliberate: the Azure adapter must merge with zero changes to this UI. If
            the UI needs editing, the abstraction is wrong and the fix belongs in the core, not in a
            special case.
          </p>
        </Card>
      </div>
    </>
  )
}
