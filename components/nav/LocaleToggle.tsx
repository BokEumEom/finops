'use client'

import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { useLocale } from '@/lib/i18n/client'
import {
  LOCALES,
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE,
  LOCALE_IDS,
  type Locale,
} from '@/lib/i18n/locales'

/**
 * Switch language.
 *
 * Writes the cookie and refreshes rather than reloading: every page is
 * server-rendered, so `router.refresh()` re-runs them with the new locale and
 * keeps the URL — including the filters, which are the expensive part of the
 * state to lose.
 *
 * `SameSite=Lax` because this is a preference, not a credential, and `Lax` still
 * survives following a shared link. No `Secure` flag: it would silently fail on
 * a plain-HTTP self-hosted deployment, which is a supported way to run this.
 */
export function LocaleToggle() {
  const { locale, t } = useLocale()
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  function choose(next: Locale) {
    if (next === locale) return
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${LOCALE_COOKIE_MAX_AGE}; samesite=lax`
    startTransition(() => router.refresh())
  }

  return (
    <div style={{ padding: '14px 10px 0', opacity: isPending ? 0.62 : 1 }}>
      <p className="nav-group-label" style={{ padding: '0 0 7px' }}>
        {t.locale.label}
      </p>
      <div className="segmented" role="group" aria-label={t.locale.label}>
        {LOCALE_IDS.map((id) => (
          <button
            key={id}
            type="button"
            lang={LOCALES[id].bcp47}
            aria-pressed={locale === id}
            aria-label={t.locale.switchTo(LOCALES[id].label)}
            onClick={() => choose(id)}
            style={{ flex: 1, padding: '4px 6px', fontSize: 11.5 }}
          >
            {LOCALES[id].label}
          </button>
        ))}
      </div>
    </div>
  )
}
