import { NextResponse, type NextRequest } from 'next/server'
import { readOidcConfig } from '@/lib/auth/config'
import { LOGIN_STATE_COOKIE } from '@/lib/auth/login-state'
import { cookieAttributes, isSecureRequest, SESSION_COOKIE } from '@/lib/auth/session'

export const dynamic = 'force-dynamic'

/**
 * End the local session.
 *
 * POST rather than GET, because a GET logout is triggered by any image tag
 * pointing at it and signing someone out repeatedly is a cheap denial of
 * service. The account menu submits a form.
 *
 * **This does not end the IdP's session.** RP-initiated logout needs an
 * `id_token_hint`, which would mean storing the ID token past the callback —
 * more retained material for the one thing a shared browser gains from it.
 * Signing out here and back in will usually be silent, and the honest place to
 * say so is the UI, which does.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const oidc = readOidcConfig()
  if (oidc.status === 'absent') return new NextResponse('Not found.', { status: 404 })

  const secure = isSecureRequest(request.url, request.headers.get('x-forwarded-proto'))
  const response = NextResponse.redirect(new URL('/', request.url), { status: 303 })

  response.headers.set('Cache-Control', 'no-store')
  // Overwritten with an expiry rather than only deleted, so a browser that
  // ignores one form of removal still ends up with nothing usable.
  response.cookies.set(SESSION_COOKIE, '', cookieAttributes(secure, 0))
  response.cookies.set(LOGIN_STATE_COOKIE, '', cookieAttributes(secure, 0))

  return response
}
