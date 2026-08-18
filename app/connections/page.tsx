import { Card, PageHead } from '@/components/ui/Card'
import type { Dictionary } from '@/lib/i18n/dictionaries/en'
import { StatTile } from '@/components/ui/StatTile'
import { STATUS_COLORS } from '@/lib/colors'
import { createFormatters } from '@/lib/format'
import { getTranslation } from '@/lib/i18n/server'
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
  const { locale, t } = await getTranslation()
  const fmt = createFormatters(locale)

  if (resolved.isSeed) {
    return <SeedState reason={resolved.fallbackReason} t={t} />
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
        title={t.connections.title}
        description={t.connections.description}
      />

      <div className="grid grid-4" style={{ margin: '20px 0 16px' }}>
        <StatTile
          label={t.connections.accountsConnected}
          value={`${fmt.count(healthy)} / ${fmt.count(health.length)}`}
        />
        <StatTile
          label={t.connections.runningOn}
          value={host.label}
          foot={<span>{hops.join(' → ')}</span>}
        />
        <StatTile
          label={t.connections.apiSpend}
          value={fmt.currency(resolved.budget?.spentUsd ?? 0)}
          foot={
            <span>
              {t.connections.apiSpendFoot(
                resolved.budget?.requestCount ?? 0,
                fmt.currency(resolved.budget?.ceilingUsd ?? 0),
              )}
            </span>
          }
        />
        <StatTile
          label={t.connections.resourceHistory}
          value={t.connections.resourceHistoryValue}
          foot={<span>{t.connections.resourceHistoryFoot}</span>}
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
                    {result.ok ? t.connections.connected : t.connections.unavailable}
                  </span>
                  <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                    {connection.roleArn
                      ? t.connections.crossAccountRole
                      : t.connections.hostIdentity}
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
                    {t.connections.checkActions}{' '}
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

      <Card title={t.connections.capabilitiesTitle} subtitle={t.connections.capabilitiesSub}>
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
          <li>{t.connections.capabilityRead}</li>
          <li>{t.connections.capabilityCredentials(host.credentialSource)}</li>
          <li>{t.connections.capabilityBudget}</li>
        </ul>
      </Card>
    </>
  )
}

function SeedState({ reason, t }: { reason?: string; t: Dictionary }) {
  return (
    <>
      <PageHead title={t.connections.title} description={t.connections.description} />

      <div style={{ marginTop: 22 }}>
        <div className="empty">
          <h3>{t.connections.emptyTitle}</h3>
          <p>{t.connections.emptyBody(reason ?? '')}</p>
        </div>
      </div>

      <div className="grid grid-2" style={{ marginTop: 16 }}>
        <Card title={t.connections.setupTitle} subtitle={t.connections.setupSub}>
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
            <li>{t.connections.setupStep1}</li>
            <li>{t.connections.setupStep2}</li>
            <li>{t.connections.setupStep3}</li>
          </ol>
        </Card>

        <Card title={t.connections.neverTitle} subtitle={t.connections.neverSub}>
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
            <li>{t.connections.never1}</li>
            <li>{t.connections.never2}</li>
            <li>{t.connections.never3}</li>
          </ul>
        </Card>
      </div>
    </>
  )
}
