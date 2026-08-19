import { NextResponse, type NextRequest } from 'next/server'
import { readOidcConfig } from '@/lib/auth/config'
import { LOGIN_STATE_COOKIE, verifyLoginState } from '@/lib/auth/login-state'
import { discover, exchangeCode, OidcError, principalFrom } from '@/lib/auth/oidc'
import { redirectUri } from '@/lib/auth/origin'
import {
  cookieAttributes,
  isSecureRequest,
  mintSession,
  SESSION_COOKIE,
} from '@/lib/auth/session'

export const dynamic = 'force-dynamic'

const HOUR_SECONDS = 60 * 60

/**
 * Finish a sign-in.
 *
 * Four things are checked before a session is minted, and each one closes a
 * specific attack rather than being ceremony:
 *
 * - **`state` matches the cookie** — otherwise an attacker can have a victim's
 *   browser complete *their* sign-in, and the victim then reads the attacker's
 *   cloud bill while believing it is their own.
 * - **the PKCE verifier is presented** — a code intercepted at the redirect is
 *   useless without it.
 * - **the ID token's signature and issuer verify** against the issuer's JWKS,
 *   done inside `exchangeCode`.
 * - **`nonce` matches the cookie** — this is what stops an ID token obtained
 *   elsewhere, for the same client, being replayed into this session.
 *
 * Every failure clears the handshake cookie, so a retry starts from a clean
 * state rather than failing again on stale material.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const oidc = readOidcConfig()

  if (oidc.status === 'absent') return new NextResponse('Not found.', { status: 404 })
  if (oidc.status === 'invalid') {
    return new NextResponse(`Authentication is misconfigured.\n\n${oidc.reason}\n`, { status: 503 })
  }

  const config = oidc.config
  const params = request.nextUrl.searchParams
  const secure = isSecureRequest(request.url, request.headers.get('x-forwarded-proto'))

  // The IdP refused before we got a code: consent declined, app not assigned to
  // this user, client disabled. Its own error code is the useful part.
  const idpError = params.get('error')
  if (idpError) {
    return failed(`The identity provider refused the sign-in: ${idpError}.`, secure, 403)
  }

  const loginState = await verifyLoginState(
    request.cookies.get(LOGIN_STATE_COOKIE)?.value,
    config.sessionSecret,
  )
  if (!loginState) {
    return failed(
      'This sign-in link has expired or was not started here. Return to the dashboard and sign in again.',
      secure,
      400,
    )
  }

  if (params.get('state') !== loginState.state) {
    return failed('The sign-in could not be verified as one you started.', secure, 400)
  }

  const code = params.get('code')
  if (!code) {
    return failed('The identity provider returned no authorization code.', secure, 400)
  }

  let claims: Awaited<ReturnType<typeof exchangeCode>>
  try {
    const endpoints = await discover(config.issuer)
    claims = await exchangeCode(endpoints, config, redirectUri(request), code, loginState.verifier)
  } catch (error) {
    console.error('OIDC callback failed:', error)
    const detail =
      error instanceof OidcError ? error.message : 'The identity provider could not be reached.'
    return failed(detail, secure, 502)
  }

  if (claims.nonce !== loginState.nonce) {
    return failed('The identity token does not belong to this sign-in.', secure, 400)
  }

  const resolved = principalFrom(claims, config)
  if (!resolved.ok) return failed(resolved.reason, secure, 403)

  const session = await mintSession(resolved.principal, config.sessionSecret, config.sessionTtlHours)

  const response = NextResponse.redirect(new URL(loginState.returnTo, request.url))
  response.headers.set('Cache-Control', 'no-store')
  response.cookies.set(
    SESSION_COOKIE,
    session,
    cookieAttributes(secure, config.sessionTtlHours * HOUR_SECONDS),
  )
  // Single use. Leaving it would let the same code be presented twice.
  response.cookies.delete(LOGIN_STATE_COOKIE)

  return response
}

function failed(reason: string, secure: boolean, status: number): NextResponse {
  const response = new NextResponse(`Sign-in failed.\n\n${reason}\n`, {
    status,
    headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' },
  })
  response.cookies.set(LOGIN_STATE_COOKIE, '', cookieAttributes(secure, 0))
  return response
}
