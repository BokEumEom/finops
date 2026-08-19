import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose'
import type { OidcConfig } from './config'
import type { Principal, Role } from './principal'

/**
 * The authorization-code flow with PKCE, written out rather than delegated.
 *
 * `openid-client` would do this and is certified. It is not here because the
 * risky parts of the flow — ID token signature verification against the issuer's
 * JWKS, and nonce binding — are what `jose` already does, and `jose` is the one
 * library that runs unchanged on both the edge runtime (middleware verifies the
 * session) and Node (this file). One crypto library across both runtimes was
 * worth more than the hundred lines it saved.
 *
 * PKCE is used even though this is a confidential client with a secret. It costs
 * one hash and closes code interception at the redirect, which is the attack a
 * client secret does not address.
 */

export interface OidcEndpoints {
  readonly issuer: string
  readonly authorizationEndpoint: string
  readonly tokenEndpoint: string
  readonly jwksUri: string
  readonly endSessionEndpoint?: string
  readonly tokenAuthMethods: readonly string[]
}

export class OidcError extends Error {
  constructor(message: string, override readonly cause?: unknown) {
    super(message)
    this.name = 'OidcError'
  }
}

/**
 * Discovery, cached for an hour.
 *
 * Without a cache every sign-in makes an extra round trip to the IdP before the
 * user sees a login page. An hour is short enough that a key rotation or an
 * endpoint move is picked up the same working session; the JWKS itself is cached
 * separately by `jose`, which refetches on an unknown key id rather than on a
 * timer — so a rotated signing key is handled immediately regardless of this.
 */
const DISCOVERY_TTL_MS = 60 * 60 * 1000
const discoveryCache = new Map<string, { readonly at: number; readonly endpoints: OidcEndpoints }>()

export async function discover(issuer: string, now: () => number = Date.now): Promise<OidcEndpoints> {
  const cached = discoveryCache.get(issuer)
  if (cached && now() - cached.at < DISCOVERY_TTL_MS) return cached.endpoints

  const url = `${issuer}/.well-known/openid-configuration`

  let response: Response
  try {
    response = await fetch(url, { headers: { accept: 'application/json' } })
  } catch (error) {
    throw new OidcError(
      `Could not reach the OIDC issuer at ${url}. Check FINOPS_OIDC_ISSUER and that this deployment has outbound network access.`,
      error,
    )
  }

  if (!response.ok) {
    throw new OidcError(
      `The OIDC issuer returned ${response.status} for ${url}. FINOPS_OIDC_ISSUER should be the issuer base, without the /.well-known suffix.`,
    )
  }

  let document: Record<string, unknown>
  try {
    document = (await response.json()) as Record<string, unknown>
  } catch (error) {
    throw new OidcError(`The OIDC discovery document at ${url} is not valid JSON.`, error)
  }

  const endpoints: OidcEndpoints = {
    issuer: requireString(document, 'issuer', url),
    authorizationEndpoint: requireString(document, 'authorization_endpoint', url),
    tokenEndpoint: requireString(document, 'token_endpoint', url),
    jwksUri: requireString(document, 'jwks_uri', url),
    ...(typeof document['end_session_endpoint'] === 'string'
      ? { endSessionEndpoint: document['end_session_endpoint'] }
      : {}),
    tokenAuthMethods: Array.isArray(document['token_endpoint_auth_methods_supported'])
      ? (document['token_endpoint_auth_methods_supported'] as string[]).filter(
          (m): m is string => typeof m === 'string',
        )
      : [],
  }

  // The issuer in the document must match the one we asked, or the `iss` check
  // on the ID token below is validating against a value the attacker supplied.
  if (endpoints.issuer.replace(/\/+$/, '') !== issuer) {
    throw new OidcError(
      `The discovery document declares issuer "${endpoints.issuer}", which does not match FINOPS_OIDC_ISSUER "${issuer}".`,
    )
  }

  discoveryCache.set(issuer, { at: now(), endpoints })
  return endpoints
}

function requireString(document: Record<string, unknown>, field: string, url: string): string {
  const value = document[field]
  if (typeof value !== 'string' || value.length === 0) {
    throw new OidcError(`The OIDC discovery document at ${url} has no "${field}".`)
  }
  return value
}

/* ---------------------------------------------------------------------------
   Handshake material
--------------------------------------------------------------------------- */

export interface Handshake {
  readonly state: string
  readonly nonce: string
  readonly verifier: string
  readonly challenge: string
}

export async function createHandshake(): Promise<Handshake> {
  const verifier = randomToken(32)
  return {
    state: randomToken(16),
    nonce: randomToken(16),
    verifier,
    challenge: await s256(verifier),
  }
}

function randomToken(bytes: number): string {
  const buffer = new Uint8Array(bytes)
  crypto.getRandomValues(buffer)
  return base64url(buffer)
}

async function s256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return base64url(new Uint8Array(digest))
}

function base64url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/* ---------------------------------------------------------------------------
   Authorization request
--------------------------------------------------------------------------- */

export function authorizeUrl(
  endpoints: OidcEndpoints,
  config: OidcConfig,
  redirectUri: string,
  handshake: Handshake,
): string {
  const url = new URL(endpoints.authorizationEndpoint)
  const params = url.searchParams

  params.set('response_type', 'code')
  params.set('client_id', config.clientId)
  params.set('redirect_uri', redirectUri)
  // `openid` for the ID token, `email`/`profile` for a name to show in the UI.
  // No offline_access: this deployment never refreshes, it re-authenticates.
  params.set('scope', 'openid email profile')
  params.set('state', handshake.state)
  params.set('nonce', handshake.nonce)
  params.set('code_challenge', handshake.challenge)
  params.set('code_challenge_method', 'S256')

  return url.toString()
}

/* ---------------------------------------------------------------------------
   Code exchange and ID token verification
--------------------------------------------------------------------------- */

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>()

function jwks(uri: string): ReturnType<typeof createRemoteJWKSet> {
  const existing = jwksCache.get(uri)
  if (existing) return existing
  // `jose` caches the key set behind this and refetches on an unrecognised
  // `kid`, so holding one instance per URI is what makes rotation cheap.
  const created = createRemoteJWKSet(new URL(uri))
  jwksCache.set(uri, created)
  return created
}

export async function exchangeCode(
  endpoints: OidcEndpoints,
  config: OidcConfig,
  redirectUri: string,
  code: string,
  verifier: string,
): Promise<JWTPayload> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    code_verifier: verifier,
  })

  const headers: Record<string, string> = {
    'content-type': 'application/x-www-form-urlencoded',
    accept: 'application/json',
  }

  // `client_secret_basic` is the spec default and what most issuers expect. Only
  // fall back to putting the secret in the body when discovery says basic is not
  // offered — a secret in a form field is logged by more things than a header.
  if (
    endpoints.tokenAuthMethods.length > 0 &&
    !endpoints.tokenAuthMethods.includes('client_secret_basic') &&
    endpoints.tokenAuthMethods.includes('client_secret_post')
  ) {
    body.set('client_id', config.clientId)
    body.set('client_secret', config.clientSecret)
  } else {
    headers['authorization'] = `Basic ${btoa(
      `${encodeURIComponent(config.clientId)}:${encodeURIComponent(config.clientSecret)}`,
    )}`
  }

  let response: Response
  try {
    response = await fetch(endpoints.tokenEndpoint, { method: 'POST', headers, body })
  } catch (error) {
    throw new OidcError('Could not reach the OIDC token endpoint.', error)
  }

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>

  if (!response.ok) {
    // The issuer's `error` field is safe to surface and is usually the whole
    // diagnosis (`invalid_client`, `redirect_uri_mismatch`). The description is
    // not included: some issuers echo request content into it.
    const code = typeof payload['error'] === 'string' ? payload['error'] : String(response.status)
    throw new OidcError(`The OIDC token endpoint rejected the exchange: ${code}.`)
  }

  const idToken = payload['id_token']
  if (typeof idToken !== 'string') {
    throw new OidcError(
      'The token response contained no id_token. The client is probably registered without the "openid" scope.',
    )
  }

  try {
    const { payload: claims } = await jwtVerify(idToken, jwks(endpoints.jwksUri), {
      issuer: endpoints.issuer,
      audience: config.clientId,
    })
    return claims
  } catch (error) {
    throw new OidcError('The ID token failed verification.', error)
  }
}

/* ---------------------------------------------------------------------------
   Claims to principal
--------------------------------------------------------------------------- */

export type PrincipalResult =
  | { readonly ok: true; readonly principal: Principal }
  | { readonly ok: false; readonly reason: string }

/**
 * Turn verified claims into a principal, or refuse the sign-in.
 *
 * Two refusals, and both are deliberate rather than defensive. A token with no
 * `sub` cannot be attributed to anybody, which makes every later audit entry
 * worthless. And a token whose email is outside the allowed domains is the
 * multi-tenant-issuer mistake: Google and Entra will happily authenticate a
 * stranger's account against an app that forgot to restrict itself.
 *
 * The role is computed here rather than stored, so removing someone from the
 * admin group takes effect at their next sign-in without a migration.
 */
export function principalFrom(claims: JWTPayload, config: OidcConfig): PrincipalResult {
  const subject = typeof claims.sub === 'string' ? claims.sub : ''
  if (subject.length === 0) {
    return { ok: false, reason: 'The ID token has no subject claim, so the sign-in cannot be attributed to anyone.' }
  }

  const email = typeof claims['email'] === 'string' ? claims['email'] : undefined
  const name = typeof claims['name'] === 'string' ? claims['name'] : undefined

  if (config.allowedEmailDomains.length > 0) {
    const domain = email?.toLowerCase().split('@')[1]
    if (!domain || !config.allowedEmailDomains.includes(domain)) {
      return {
        ok: false,
        reason: 'This account is not in a domain permitted by FINOPS_OIDC_ALLOWED_EMAIL_DOMAINS.',
      }
    }
  }

  return {
    ok: true,
    principal: {
      subject,
      role: roleFor(claims, config),
      ...(email ? { email } : {}),
      ...(name ? { name } : {}),
    },
  }
}

/**
 * Admin by group membership, viewer otherwise.
 *
 * Viewer is the default because the roles differ in what they may *change*, not
 * in what they may read — and because the opposite default turns a missing or
 * misnamed groups claim into an estate full of administrators. With
 * `FINOPS_OIDC_ADMIN_GROUPS` unset there is deliberately no way to become one.
 */
function roleFor(claims: JWTPayload, config: OidcConfig): Role {
  if (config.adminGroups.length === 0) return 'viewer'

  const raw = claims[config.groupsClaim]
  const groups = Array.isArray(raw)
    ? raw.filter((g): g is string => typeof g === 'string')
    : typeof raw === 'string'
      ? // Some issuers send a single group as a bare string rather than an array.
        [raw]
      : []

  return groups.some((group) => config.adminGroups.includes(group)) ? 'admin' : 'viewer'
}
