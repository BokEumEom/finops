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
    // No opacity fade while pending. The refresh re-renders the whole page, so
    // dimming one nav control communicates nothing and reads as the screen
    // going dark — which is exactly the complaint it was meant to pre-empt.
    <div style={{ padding: '14px 10px 0' }} aria-busy={isPending}>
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
            style={{ padding: '4px 9px', fontSize: 11.5 }}
          >
            {LOCALES[id].label}
          </button>
        ))}
      </div>
    </div>
  )
}
