import { z } from 'zod'

/**
 * OIDC configuration, read from the environment.
 *
 * Follows `lib/aws-config.ts` in returning a reason rather than throwing — but
 * with one difference that matters more here than there. AWS has a *supported*
 * unconfigured state: no credentials means seed mode, which is a normal way to
 * run this. Authentication has no such state. A half-configured gate is not a
 * gate, and the failure is silent in exactly the wrong direction: everything
 * keeps working, and the bill is public.
 *
 * So this distinguishes three cases rather than two. `absent` means nobody asked
 * for OIDC, and the caller may fall through to Basic auth or to no gate at all.
 * `invalid` means somebody did ask and got it wrong — a typo in the issuer
 * variable, a missing client secret — and the middleware **denies every request**
 * rather than treating it as `absent`. Fail closed is the whole point: the state
 * an operator will actually reach is "I set four of the five variables", and the
 * dashboard must not answer that by publishing the bill.
 */

/** HS256 needs 256 bits of key. Shorter secrets weaken the session signature. */
const MIN_SESSION_SECRET_LENGTH = 32

const DEFAULT_SESSION_TTL_HOURS = 8
const DEFAULT_GROUPS_CLAIM = 'groups'

export interface OidcConfig {
  /** Discovery base. `.well-known/openid-configuration` is resolved from it. */
  readonly issuer: string
  readonly clientId: string
  readonly clientSecret: string
  readonly sessionSecret: string
  readonly sessionTtlHours: number
  /** Claim carrying group membership. Varies by IdP: `groups`, `roles`, `cognito:groups`. */
  readonly groupsClaim: string
  /** Membership in any of these grants `admin`. Empty means nobody is an admin. */
  readonly adminGroups: readonly string[]
  /**
   * Optional second gate on email domain.
   *
   * The primary control is app assignment at the IdP, and this does not replace
   * it — a multi-tenant issuer will happily authenticate someone else's user.
   * It exists because that mistake is common and cheap to catch here.
   */
  readonly allowedEmailDomains: readonly string[]
}

export type OidcConfigResult =
  | { readonly status: 'configured'; readonly config: OidcConfig }
  | { readonly status: 'absent' }
  | { readonly status: 'invalid'; readonly reason: string }

const REQUIRED = [
  'FINOPS_OIDC_ISSUER',
  'FINOPS_OIDC_CLIENT_ID',
  'FINOPS_OIDC_CLIENT_SECRET',
  'FINOPS_SESSION_SECRET',
] as const

/**
 * Keyed by environment variable name, not by the field it becomes.
 *
 * `z.prettifyError` reports the path it was given, and that message is rendered
 * into a 503 an operator reads. "must be at least 32 characters, at
 * sessionSecret" asks them to work out which of five variables that is;
 * "FINOPS_SESSION_SECRET" is the thing they can go and fix.
 */
const schema = z.object({
  FINOPS_OIDC_ISSUER: z
    .string()
    .url('must be a URL')
    // An issuer reached over http means the ID token, and every session minted
    // from it, is available to anything on the path.
    .refine((v) => v.startsWith('https://'), 'must use https'),
  FINOPS_OIDC_CLIENT_ID: z.string().min(1),
  FINOPS_OIDC_CLIENT_SECRET: z.string().min(1),
  FINOPS_SESSION_SECRET: z
    .string()
    .min(MIN_SESSION_SECRET_LENGTH, `must be at least ${MIN_SESSION_SECRET_LENGTH} characters`),
})

export function readOidcConfig(
  env: Record<string, string | undefined> = process.env,
): OidcConfigResult {
  const present = REQUIRED.filter((name) => (env[name]?.trim() ?? '') !== '')

  if (present.length === 0) return { status: 'absent' }

  if (present.length < REQUIRED.length) {
    const missing = REQUIRED.filter((name) => !present.includes(name))
    return {
      status: 'invalid',
      reason:
        `OIDC is partly configured: ${present.join(', ')} set, ${missing.join(', ')} missing. ` +
        'Every request is being denied rather than served without a gate. Set the ' +
        'remaining variables, or unset all of them to fall back to Basic auth.',
    }
  }

  const parsed = schema.safeParse({
    FINOPS_OIDC_ISSUER: env['FINOPS_OIDC_ISSUER']?.trim(),
    FINOPS_OIDC_CLIENT_ID: env['FINOPS_OIDC_CLIENT_ID']?.trim(),
    FINOPS_OIDC_CLIENT_SECRET: env['FINOPS_OIDC_CLIENT_SECRET'],
    FINOPS_SESSION_SECRET: env['FINOPS_SESSION_SECRET'],
  })

  if (!parsed.success) {
    // Names the variable and the rule it broke, never the value: this reason
    // reaches an HTTP response, and `FINOPS_SESSION_SECRET` is a signing key.
    return { status: 'invalid', reason: `OIDC configuration is malformed. ${z.prettifyError(parsed.error)}` }
  }

  const ttl = Number(env['FINOPS_SESSION_TTL_HOURS'] ?? DEFAULT_SESSION_TTL_HOURS)
  if (!Number.isFinite(ttl) || ttl <= 0) {
    return {
      status: 'invalid',
      reason: `FINOPS_SESSION_TTL_HOURS must be a positive number of hours; got "${env['FINOPS_SESSION_TTL_HOURS']}".`,
    }
  }

  return {
    status: 'configured',
    config: {
      // Trailing slash removed so discovery and the `iss` claim comparison
      // cannot disagree over one character.
      issuer: parsed.data.FINOPS_OIDC_ISSUER.replace(/\/+$/, ''),
      clientId: parsed.data.FINOPS_OIDC_CLIENT_ID,
      clientSecret: parsed.data.FINOPS_OIDC_CLIENT_SECRET,
      sessionSecret: parsed.data.FINOPS_SESSION_SECRET,
      sessionTtlHours: ttl,
      groupsClaim: env['FINOPS_OIDC_GROUPS_CLAIM']?.trim() || DEFAULT_GROUPS_CLAIM,
      adminGroups: commaList(env['FINOPS_OIDC_ADMIN_GROUPS']),
      allowedEmailDomains: commaList(env['FINOPS_OIDC_ALLOWED_EMAIL_DOMAINS']).map((d) =>
        d.toLowerCase().replace(/^@/, ''),
      ),
    },
  }
}

function commaList(value: string | undefined): readonly string[] {
  if (!value) return []
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
}
