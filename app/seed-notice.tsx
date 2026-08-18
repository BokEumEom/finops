import type { DatasetMeta } from '@finops/store'

/**
 * Say plainly that the numbers are invented.
 *
 * A cost dashboard that looks authoritative while showing synthetic data is a
 * liability — somebody will screenshot it into a budget review. The banner stays
 * until a real provider connection replaces the seed.
 */
export function SeedNotice({ meta }: { meta: DatasetMeta }) {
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
