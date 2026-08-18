import type { SourceMeta } from '@finops/core'
import { checkExposure } from '@/lib/exposure'

/**
 * Say plainly that the numbers are invented.
 *
 * A cost dashboard that looks authoritative while showing synthetic data is a
 * liability — somebody will screenshot it into a budget review. The banner stays
 * until a real provider connection replaces the seed.
 */
/**
 * A public deployment serving live billing data is the one misconfiguration that
 * looks completely normal from the inside. Say it on the screen.
 */
export function ExposureNotice({ meta }: { meta: SourceMeta }) {
  const warning = checkExposure({ isSeed: meta.isSeed })
  if (!warning) return null

  return (
    <div
      className="notice"
      style={{ marginBottom: 16, borderLeftColor: 'var(--critical)' }}
      role="alert"
    >
      <span aria-hidden style={{ lineHeight: 1.4 }}>
        ◆
      </span>
      <p style={{ margin: 0 }}>
        <strong>{warning.title}</strong> {warning.detail}
      </p>
    </div>
  )
}

export function SeedNotice({ meta }: { meta: SourceMeta }) {
  if (!meta.isSeed) return null

  return (
    <div className="notice" style={{ marginBottom: 16 }}>
      <span aria-hidden style={{ lineHeight: 1.4 }}>
        ◆
      </span>
      <p style={{ margin: 0 }}>
        <strong>Synthetic data.</strong> Every figure here comes from a generated FOCUS 1.2
        dataset covering {meta.startDate} to {meta.endDate} ({meta.rowCount.toLocaleString()}{' '}
        charge records) — no cloud account is connected. Connect AWS to replace it.
      </p>
    </div>
  )
}
