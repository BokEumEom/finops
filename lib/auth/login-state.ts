import { jwtVerify, SignJWT } from 'jose'

/**
 * What `/login` has to remember until `/callback` runs.
 *
 * The CSRF `state`, the replay-binding `nonce`, the PKCE verifier, and where the
 * user was heading before they were interrupted. Conventionally this is a server
 * session; here it is a second signed cookie, for the same reason the session
 * itself is one — no store, and no affinity between the container that started
 * the sign-in and the one that finishes it.
 *
 * Short-lived on purpose. Ten minutes is generous for typing a password and
 * approving a second factor, and it bounds how long a captured cookie is worth
 * anything. It is deleted the moment the callback consumes it.
 */

export const LOGIN_STATE_COOKIE = 'finops_login'
export const LOGIN_STATE_TTL_SECONDS = 10 * 60

const SELF = 'finops-dashboard/login'
const encoder = new TextEncoder()

export interface LoginState {
  readonly state: string
  readonly nonce: string
  readonly verifier: string
  /** Path within this app, never an absolute URL. See `safeReturnTo`. */
  readonly returnTo: string
}

export async function mintLoginState(value: LoginState, secret: string): Promise<string> {
  return new SignJWT({ ...value })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(SELF)
    .setAudience(SELF)
    .setIssuedAt()
    .setExpirationTime(`${LOGIN_STATE_TTL_SECONDS}s`)
    .sign(encoder.encode(secret))
}

export async function verifyLoginState(
  token: string | undefined,
  secret: string,
): Promise<LoginState | null> {
  if (!token) return null

  try {
    const { payload } = await jwtVerify(token, encoder.encode(secret), {
      issuer: SELF,
      audience: SELF,
      algorithms: ['HS256'],
    })

    const { state, nonce, verifier, returnTo } = payload as Record<string, unknown>
    if (
      typeof state !== 'string' ||
      typeof nonce !== 'string' ||
      typeof verifier !== 'string' ||
      typeof returnTo !== 'string'
    ) {
      return null
    }

    return { state, nonce, verifier, returnTo }
  } catch {
    return null
  }
}

/**
 * Reduce a caller-supplied destination to a path on this site.
 *
 * `/login?next=` is attacker-controlled, and echoing it into a redirect is the
 * open-redirect that turns a trustworthy domain into a phishing hop. Only a
 * single-slash absolute path survives: `//evil.example` is protocol-relative and
 * is rejected along with anything carrying a scheme.
 */
export function safeReturnTo(value: string | null | undefined, fallback = '/'): string {
  if (!value) return fallback
  if (!value.startsWith('/')) return fallback
  if (value.startsWith('//')) return fallback
  if (value.includes('\\')) return fallback
  return value
}
