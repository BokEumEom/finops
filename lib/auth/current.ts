import 'server-only'
import { cookies } from 'next/headers'
import { cache } from 'react'
import { readOidcConfig } from './config'
import type { Principal } from './principal'
import { SESSION_COOKIE, verifySession } from './session'

/**
 * Who is making this request, for a Server Component.
 *
 * The middleware has already verified the same cookie and refused the request if
 * it was bad, so this looks like duplicated work. It is deliberate. The
 * alternative — middleware decodes the session and forwards the result in a
 * request header — means every page trusts a header, and a header is exactly
 * what an attacker sends. Getting that wrong is silent and total: one request
 * with `x-finops-role: admin` and there is no gate left. Verifying the signature
 * again costs one HS256 check and removes the class of bug entirely.
 *
 * `React.cache` scopes it to a request, so a page and its components share one
 * verification — the same reason `getSourceMeta` is wrapped in `lib/source.ts`.
 *
 * Null has two meanings and callers should not distinguish them: OIDC is not
 * configured, or nobody is signed in. Both mean "no identity to attribute this
 * to", and a screen that needs one should say so rather than infer why.
 */
export const currentPrincipal = cache(async (): Promise<Principal | null> => {
  const oidc = readOidcConfig()
  if (oidc.status !== 'configured') return null

  const store = await cookies()
  return verifySession(store.get(SESSION_COOKIE)?.value, oidc.config.sessionSecret)
})

/** True when sign-in is available, so the UI knows whether to offer it. */
export function authEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return readOidcConfig(env).status === 'configured'
}
