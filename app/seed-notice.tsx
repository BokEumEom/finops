import type { SourceMeta } from '@finops/core'
import { checkExposure } from '@/lib/exposure'
import { createFormatters } from '@/lib/format'
import { getTranslation } from '@/lib/i18n/server'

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
export async function ExposureNotice({ meta }: { meta: SourceMeta }) {
  const warning = checkExposure({ isSeed: meta.isSeed })
  if (!warning) return null

  const { t } = await getTranslation()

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
        <strong>{t.notices.exposureTitle}</strong> {t.notices.exposureBody}{' '}
        {t.notices.exposureAdvice[warning.platform]}
      </p>
    </div>
  )
}

export async function SeedNotice({ meta }: { meta: SourceMeta }) {
  if (!meta.isSeed) return null

  const { locale, t } = await getTranslation()
  const fmt = createFormatters(locale, meta.currency)

  return (
    <div className="notice" style={{ marginBottom: 16 }}>
      <span aria-hidden style={{ lineHeight: 1.4 }}>
        ◆
      </span>
      <p style={{ margin: 0 }}>
        <strong>{t.notices.seedTitle}</strong>{' '}
        {t.notices.seedBody(meta.startDate, meta.endDate, fmt.count(meta.rowCount))}
      </p>
    </div>
  )
}
