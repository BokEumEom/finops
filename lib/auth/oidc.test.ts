import { createHash } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { OidcConfig } from './config'
import { createHandshake, discover, exchangeCode, OidcError, principalFrom } from './oidc'

const config = (over: Partial<OidcConfig> = {}): OidcConfig => ({
  issuer: 'https://idp.example.com',
  clientId: 'finops',
  clientSecret: 'shh',
  sessionSecret: 'a'.repeat(32),
  sessionTtlHours: 8,
  groupsClaim: 'groups',
  adminGroups: [],
  allowedEmailDomains: [],
  ...over,
})

const claims = (over: JWTPayload = {}): JWTPayload => ({
  sub: 'user-1',
  email: 'ada@example.com',
  name: 'Ada Lovelace',
  ...over,
})

describe('createHandshake', () => {
  it('derives the challenge as S256 of the verifier, which is what the IdP recomputes', async () => {
    const handshake = await createHandshake()

    const expected = createHash('sha256').update(handshake.verifier).digest('base64url')
    expect(handshake.challenge).toBe(expected)
  })

  it('produces fresh state and nonce each time', async () => {
    const [a, b] = await Promise.all([createHandshake(), createHandshake()])

    expect(a.state).not.toBe(b.state)
    expect(a.nonce).not.toBe(b.nonce)
    expect(a.verifier).not.toBe(b.verifier)
  })

  it('emits base64url, so nothing needs escaping in a query string', async () => {
    const { state, nonce, challenge } = await createHandshake()

    for (const value of [state, nonce, challenge]) {
      expect(value).toMatch(/^[A-Za-z0-9_-]+$/)
    }
  })
})

describe('principalFrom', () => {
  it('maps verified claims onto a viewer by default', () => {
    const result = principalFrom(claims(), config())

    expect(result).toEqual({
      ok: true,
      principal: { subject: 'user-1', email: 'ada@example.com', name: 'Ada Lovelace', role: 'viewer' },
    })
  })

  /**
   * The opposite default would turn a misspelled `FINOPS_OIDC_GROUPS_CLAIM` into
   * an estate where everyone can repoint the dashboard.
   */
  it('is a viewer when the groups claim is missing entirely', () => {
    const result = principalFrom(claims(), config({ adminGroups: ['finops-admin'] }))

    expect(result.ok && result.principal.role).toBe('viewer')
  })

  it('grants admin on membership of a named group', () => {
    const result = principalFrom(
      claims({ groups: ['engineering', 'finops-admin'] }),
      config({ adminGroups: ['finops-admin'] }),
    )

    expect(result.ok && result.principal.role).toBe('admin')
  })

  it('accepts a single group sent as a bare string, which some issuers do', () => {
    const result = principalFrom(
      claims({ groups: 'finops-admin' }),
      config({ adminGroups: ['finops-admin'] }),
    )

    expect(result.ok && result.principal.role).toBe('admin')
  })

  it('reads whichever claim the IdP actually uses', () => {
    const result = principalFrom(
      claims({ 'cognito:groups': ['finops-admin'] }),
      config({ groupsClaim: 'cognito:groups', adminGroups: ['finops-admin'] }),
    )

    expect(result.ok && result.principal.role).toBe('admin')
  })

  it('cannot grant admin when no admin group is configured', () => {
    const result = principalFrom(claims({ groups: ['finops-admin'] }), config())

    expect(result.ok && result.principal.role).toBe('viewer')
  })

  it('refuses a token with no subject, since nothing could be attributed to it', () => {
    const result = principalFrom(claims({ sub: undefined }), config())

    expect(result.ok).toBe(false)
  })

  /**
   * The multi-tenant issuer mistake: Google and Entra will authenticate somebody
   * else's user against an app that forgot to restrict itself.
   */
  it('refuses an email outside the allowed domains', () => {
    const result = principalFrom(
      claims({ email: 'mallory@evil.example' }),
      config({ allowedEmailDomains: ['example.com'] }),
    )

    expect(result.ok).toBe(false)
  })

  it('refuses a token with no email at all when a domain list is set', () => {
    const result = principalFrom(
      claims({ email: undefined }),
      config({ allowedEmailDomains: ['example.com'] }),
    )

    expect(result.ok).toBe(false)
  })

  it('compares the domain case-insensitively', () => {
    const result = principalFrom(
      claims({ email: 'Ada@Example.COM' }),
      config({ allowedEmailDomains: ['example.com'] }),
    )

    expect(result.ok).toBe(true)
  })
})

describe('discover', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const document = (issuer: string, over: Record<string, unknown> = {}) => ({
    issuer,
    authorization_endpoint: `${issuer}/authorize`,
    token_endpoint: `${issuer}/token`,
    jwks_uri: `${issuer}/jwks`,
    ...over,
  })

  const stub = (status: number, body: unknown) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(body), { status })),
    )

  it('reads the endpoints from the well-known document', async () => {
    const issuer = 'https://a.example.com'
    stub(200, document(issuer))

    const endpoints = await discover(issuer)

    expect(endpoints.tokenEndpoint).toBe(`${issuer}/token`)
    expect(endpoints.jwksUri).toBe(`${issuer}/jwks`)
  })

  /**
   * If the document may name any issuer, the `iss` check performed on the ID
   * token is validating against a value the document supplied — which is no
   * check at all.
   */
  it('refuses a document whose issuer is not the one we asked for', async () => {
    const issuer = 'https://b.example.com'
    stub(200, document('https://elsewhere.example.com'))

    await expect(discover(issuer)).rejects.toBeInstanceOf(OidcError)
  })

  it('explains a 404, which usually means the issuer already had /.well-known on it', async () => {
    stub(404, {})

    await expect(discover('https://c.example.com')).rejects.toThrow(/404/)
  })

  it('refuses a document missing an endpoint rather than failing later', async () => {
    const issuer = 'https://d.example.com'
    stub(200, { issuer, authorization_endpoint: `${issuer}/authorize` })

    await expect(discover(issuer)).rejects.toThrow(/token_endpoint/)
  })

  it('caches, so a sign-in does not add a round trip to the IdP', async () => {
    const issuer = 'https://e.example.com'
    const fetcher = vi.fn(async () => new Response(JSON.stringify(document(issuer)), { status: 200 }))
    vi.stubGlobal('fetch', fetcher)

    await discover(issuer, () => 0)
    await discover(issuer, () => 1000)

    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('refetches once the cache entry ages out', async () => {
    const issuer = 'https://f.example.com'
    const fetcher = vi.fn(async () => new Response(JSON.stringify(document(issuer)), { status: 200 }))
    vi.stubGlobal('fetch', fetcher)

    await discover(issuer, () => 0)
    await discover(issuer, () => 2 * 60 * 60 * 1000)

    expect(fetcher).toHaveBeenCalledTimes(2)
  })
})

/**
 * The code exchange, against a real signature.
 *
 * These stand up an actual RS256 key pair and serve its public half from a real
 * HTTP server, so `exchangeCode` performs the verification it does in
 * production rather than one softened for a test. That verification is the
 * security core of the flow: everything after it trusts the claims it returns.
 *
 * The server is real rather than a `fetch` stub because `jose` fetches a JWKS
 * through `node:https` on Node, not through global `fetch` — stubbing the global
 * leaves the key retrieval untouched and the test reaches the public internet.
 * The `iss` claim stays `https://…` regardless: it is compared as a string and
 * never dereferenced.
 */
describe('exchangeCode', () => {
  const ISSUER = 'https://signed.example.com'
  const KID = 'test-key'

  let server: Server
  let jwksUri: string
  let privateKey: CryptoKey
  let strangerKey: CryptoKey

  beforeAll(async () => {
    const pair = await generateKeyPair('RS256')
    privateKey = pair.privateKey as CryptoKey
    strangerKey = (await generateKeyPair('RS256')).privateKey as CryptoKey

    const jwk = { ...(await exportJWK(pair.publicKey)), kid: KID, alg: 'RS256', use: 'sig' }
    const body = JSON.stringify({ keys: [jwk] })

    server = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(body)
    })

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    jwksUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}/jwks`
  })

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const endpoints = () => ({
    issuer: ISSUER,
    authorizationEndpoint: `${ISSUER}/authorize`,
    tokenEndpoint: `${ISSUER}/token`,
    jwksUri,
    tokenAuthMethods: ['client_secret_basic'],
  })

  async function idToken(over: { claims?: JWTPayload; key?: CryptoKey; audience?: string } = {}) {
    return new SignJWT({ nonce: 'n-1', email: 'ada@example.com', ...over.claims })
      .setProtectedHeader({ alg: 'RS256', kid: KID })
      .setSubject('user-1')
      .setIssuer(ISSUER)
      .setAudience(over.audience ?? 'finops')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(over.key ?? privateKey)
  }

  /** Only the token endpoint is stubbed; the JWKS is served for real, above. */
  function tokenEndpointReturns(body: unknown, status = 200) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(body), { status })),
    )
  }

  function lastRequest(): RequestInit {
    const call = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.at(-1)
    return call?.[1] as RequestInit
  }

  it('returns the verified claims for a correctly signed ID token', async () => {
    tokenEndpointReturns({ id_token: await idToken() })

    const claims = await exchangeCode(endpoints(), config(), `${ISSUER}/cb`, 'code-1', 'verifier-1')

    expect(claims.sub).toBe('user-1')
    expect(claims['nonce']).toBe('n-1')
  })

  it('sends the PKCE verifier, which is what makes an intercepted code useless', async () => {
    tokenEndpointReturns({ id_token: await idToken() })

    await exchangeCode(endpoints(), config(), `${ISSUER}/cb`, 'code-1', 'verifier-1')

    const body = lastRequest().body as URLSearchParams
    expect(body.get('code_verifier')).toBe('verifier-1')
    expect(body.get('grant_type')).toBe('authorization_code')
    expect(body.get('redirect_uri')).toBe(`${ISSUER}/cb`)
  })

  /** A secret in a header is logged by fewer things than one in a form field. */
  it('authenticates with client_secret_basic when the issuer offers it', async () => {
    tokenEndpointReturns({ id_token: await idToken() })

    await exchangeCode(endpoints(), config(), `${ISSUER}/cb`, 'c', 'v')

    const request = lastRequest()
    expect((request.headers as Record<string, string>)['authorization']).toMatch(/^Basic /)
    expect((request.body as URLSearchParams).get('client_secret')).toBeNull()
  })

  it('falls back to the body only when basic is not among the advertised methods', async () => {
    tokenEndpointReturns({ id_token: await idToken() })

    await exchangeCode(
      { ...endpoints(), tokenAuthMethods: ['client_secret_post'] },
      config(),
      `${ISSUER}/cb`,
      'c',
      'v',
    )

    expect((lastRequest().body as URLSearchParams).get('client_secret')).toBe('shh')
  })

  /**
   * The attack this closes: an ID token minted by anything other than the
   * configured issuer's signing key must not produce a session.
   */
  it('refuses an ID token signed by a key the issuer does not publish', async () => {
    tokenEndpointReturns({ id_token: await idToken({ key: strangerKey }) })

    await expect(
      exchangeCode(endpoints(), config(), `${ISSUER}/cb`, 'c', 'v'),
    ).rejects.toBeInstanceOf(OidcError)
  })

  it('refuses an ID token issued for a different client', async () => {
    tokenEndpointReturns({ id_token: await idToken({ audience: 'someone-else' }) })

    await expect(
      exchangeCode(endpoints(), config(), `${ISSUER}/cb`, 'c', 'v'),
    ).rejects.toBeInstanceOf(OidcError)
  })

  it('surfaces the issuer error code, which is usually the whole diagnosis', async () => {
    tokenEndpointReturns({ error: 'invalid_client' }, 401)

    await expect(exchangeCode(endpoints(), config(), `${ISSUER}/cb`, 'c', 'v')).rejects.toThrow(
      /invalid_client/,
    )
  })

  it('says so when the response carries no id_token at all', async () => {
    tokenEndpointReturns({ access_token: 'at' })

    await expect(exchangeCode(endpoints(), config(), `${ISSUER}/cb`, 'c', 'v')).rejects.toThrow(
      /openid/,
    )
  })
})
