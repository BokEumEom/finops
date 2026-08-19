import { jwtVerify, SignJWT } from 'jose'
import { isRole, type Principal } from './principal'

/**
 * The session, as a signed cookie rather than a row.
 *
 * ADR-0003 says a database arrives when writes matter. A session is the classic
 * reason to reach for one, and it is avoidable here: everything a request needs
 * to know about the user — subject, role, expiry — fits in a signed token the
 * server can verify without asking anything. So the project keeps its "no
 * database" property, and gains one it would have lost anyway: a deployment can
 * scale to several containers with no shared session store.
 *
 * The cost is honest and worth stating. **A stateless session cannot be revoked
 * before it expires.** Removing someone at the IdP stops them getting a *new*
 * session; it does not invalidate the one in their browser. That is why the
 * default TTL is a working day rather than a month. Revocation is what a session
 * store buys, and the day this needs it, `FINOPS_SESSION_TTL_HOURS` is the dial
 * to turn down first.
 *
 * `jose` rather than `crypto`: this module is imported by `middleware.ts`, which
 * runs on the edge runtime where Node's crypto module does not exist. The same
 * code then runs unchanged in the Node route handlers.
 */

export const SESSION_COOKIE = 'finops_session'

/**
 * A self-issued token is still a token. Naming ourselves as both issuer and
 * audience means a JWT minted by something else that happens to share the secret
 * — a sibling service reusing the same env var — is rejected here.
 */
const SELF = 'finops-dashboard'

const encoder = new TextEncoder()

function key(secret: string): Uint8Array {
  return encoder.encode(secret)
}

export async function mintSession(
  principal: Principal,
  secret: string,
  ttlHours: number,
): Promise<string> {
  return new SignJWT({
    role: principal.role,
    ...(principal.email ? { email: principal.email } : {}),
    ...(principal.name ? { name: principal.name } : {}),
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(principal.subject)
    .setIssuer(SELF)
    .setAudience(SELF)
    .setIssuedAt()
    .setExpirationTime(`${ttlHours}h`)
    .sign(key(secret))
}

/**
 * Verify and decode, or return null.
 *
 * Null rather than throwing, and one null for every failure: expired, tampered,
 * wrong secret, and malformed are all "not signed in" to a caller, and giving
 * them separate branches invites one of those branches to be handled leniently.
 */
export async function verifySession(
  token: string | undefined,
  secret: string,
): Promise<Principal | null> {
  if (!token) return null

  try {
    const { payload } = await jwtVerify(token, key(secret), {
      issuer: SELF,
      audience: SELF,
      algorithms: ['HS256'],
    })

    // A token with no subject, or a role this build does not recognise, is a
    // token from a different version of this software. Refuse rather than
    // guess — guessing would mean defaulting a role, and there is no safe
    // default when the two roles differ in what they may change.
    if (typeof payload.sub !== 'string' || payload.sub.length === 0) return null
    if (!isRole(payload['role'])) return null

    return {
      subject: payload.sub,
      role: payload['role'],
      ...(typeof payload['email'] === 'string' ? { email: payload['email'] } : {}),
      ...(typeof payload['name'] === 'string' ? { name: payload['name'] } : {}),
    }
  } catch {
    return null
  }
}

export interface CookieAttributes {
  readonly httpOnly: true
  readonly sameSite: 'lax'
  readonly secure: boolean
  readonly path: '/'
  readonly maxAge: number
}

/**
 * Cookie attributes for a session.
 *
 * `sameSite: 'lax'` rather than `'strict'`: the IdP returns the browser to
 * `/api/auth/callback` as a top-level navigation from another origin, and a
 * strict cookie is withheld on exactly that request — so the post-login redirect
 * would land on a page that cannot see the session it just created.
 *
 * `secure` follows the request scheme rather than being hardcoded, because
 * `http://localhost:3000` is a supported way to run this and a Secure cookie is
 * silently dropped there. Every non-local deployment is https.
 */
export function cookieAttributes(secure: boolean, maxAgeSeconds: number): CookieAttributes {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: maxAgeSeconds,
  }
}

/** True when the browser reached us over https, including behind a proxy. */
export function isSecureRequest(url: string, forwardedProto: string | null): boolean {
  if (forwardedProto) return forwardedProto.split(',')[0]?.trim() === 'https'
  return url.startsWith('https://')
}
