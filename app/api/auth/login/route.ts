import { NextResponse, type NextRequest } from 'next/server'
import { readOidcConfig } from '@/lib/auth/config'
import {
  LOGIN_STATE_COOKIE,
  LOGIN_STATE_TTL_SECONDS,
  mintLoginState,
  safeReturnTo,
} from '@/lib/auth/login-state'
import { authorizeUrl, createHandshake, discover, OidcError } from '@/lib/auth/oidc'
import { redirectUri } from '@/lib/auth/origin'
import { cookieAttributes, isSecureRequest } from '@/lib/auth/session'

/** Discovery is a live call to the IdP; nothing here may be prerendered. */
export const dynamic = 'force-dynamic'

/**
 * Begin a sign-in.
 *
 * Returns 404 rather than an error when OIDC is not configured, which is how
 * `/api/digest` treats the same situation: a route that exists only under a
 * configuration should not advertise that configuration's absence.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const oidc = readOidcConfig()

  if (oidc.status === 'absent') return new NextResponse('Not found.', { status: 404 })
  if (oidc.status === 'invalid') {
    return new NextResponse(`Authentication is misconfigured.\n\n${oidc.reason}\n`, { status: 503 })
  }

  const config = oidc.config

  let authorize: string
  let handshake: Awaited<ReturnType<typeof createHandshake>>

  try {
    const endpoints = await discover(config.issuer)
    handshake = await createHandshake()
    authorize = authorizeUrl(endpoints, config, redirectUri(request), handshake)
  } catch (error) {
    // The operator is the audience for this, not the user: every message here
    // names a variable or an endpoint they control. `OidcError` messages are
    // written for that; anything else is reported without its detail.
    console.error('OIDC login could not start:', error)
    const detail = error instanceof OidcError ? error.message : 'The identity provider could not be reached.'
    return new NextResponse(`Sign-in is unavailable.\n\n${detail}\n`, { status: 502 })
  }

  const state = await mintLoginState(
    {
      state: handshake.state,
      nonce: handshake.nonce,
      verifier: handshake.verifier,
      returnTo: safeReturnTo(request.nextUrl.searchParams.get('next')),
    },
    config.sessionSecret,
  )

  const response = NextResponse.redirect(authorize)
  response.headers.set('Cache-Control', 'no-store')
  response.cookies.set(
    LOGIN_STATE_COOKIE,
    state,
    cookieAttributes(
      isSecureRequest(request.url, request.headers.get('x-forwarded-proto')),
      LOGIN_STATE_TTL_SECONDS,
    ),
  )

  return response
}
