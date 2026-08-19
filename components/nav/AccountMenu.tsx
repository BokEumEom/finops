'use client'

import { useLocale } from '@/lib/i18n/client'
import { displayName, type Principal } from '@/lib/auth/principal'

/**
 * Who you are signed in as, and how to stop being.
 *
 * Renders nothing when OIDC is not configured, rather than a disabled control:
 * the seeded demo and `bun run dev` have no sign-in, and an inert "Sign out"
 * sitting in the sidebar would be the only part of the interface that does not
 * do what it says.
 *
 * The role is shown even though there is currently one screen it changes,
 * because the alternative is that an operator discovers their role only by being
 * refused something. A label that is usually uninteresting is cheaper than that.
 */
export function AccountMenu({
  principal,
  enabled,
}: {
  readonly principal: Principal | null
  readonly enabled: boolean
}) {
  const { t } = useLocale()

  if (!enabled) return null

  if (!principal) {
    return (
      <div className="account">
        <a className="account-signin" href="/api/auth/login">
          {t.nav.signIn}
        </a>
      </div>
    )
  }

  return (
    <div className="account">
      <p className="account-name" title={principal.email ?? principal.subject}>
        {displayName(principal)}
      </p>
      <div className="account-row">
        <span className="badge">
          {principal.role === 'admin' ? t.nav.roleAdmin : t.nav.roleViewer}
        </span>
        {/*
          A form POST, not a link. A GET logout fires from any <img> pointing at
          it, and being signed out by a page you visited is a denial of service
          nobody can diagnose.
        */}
        <form method="post" action="/api/auth/logout">
          <button type="submit" className="account-signout">
            {t.nav.signOut}
          </button>
        </form>
      </div>
    </div>
  )
}
