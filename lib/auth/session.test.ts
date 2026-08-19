import { SignJWT } from 'jose'
import { describe, expect, it } from 'vitest'
import type { Principal } from './principal'
import { cookieAttributes, isSecureRequest, mintSession, verifySession } from './session'

const SECRET = 'a'.repeat(32)
const OTHER = 'b'.repeat(32)

const viewer: Principal = { subject: 'user-1', email: 'ada@example.com', name: 'Ada', role: 'viewer' }

describe('mintSession / verifySession', () => {
  it('round-trips a principal', async () => {
    const principal = await verifySession(await mintSession(viewer, SECRET, 8), SECRET)
    expect(principal).toEqual(viewer)
  })

  it('carries the role, which is the only thing authorization reads', async () => {
    const admin = await verifySession(
      await mintSession({ ...viewer, role: 'admin' }, SECRET, 8),
      SECRET,
    )
    expect(admin?.role).toBe('admin')
  })

  it('omits optional claims rather than emitting undefined', async () => {
    const token = await mintSession({ subject: 'svc', role: 'viewer' }, SECRET, 8)
    const principal = await verifySession(token, SECRET)

    expect(principal).toEqual({ subject: 'svc', role: 'viewer' })
    expect(principal).not.toHaveProperty('email')
  })

  it('rejects a token signed with a different secret', async () => {
    const token = await mintSession(viewer, OTHER, 8)
    expect(await verifySession(token, SECRET)).toBeNull()
  })

  it('rejects a tampered payload', async () => {
    const token = await mintSession(viewer, SECRET, 8)
    const [header, , signature] = token.split('.')
    const forged = btoa(JSON.stringify({ sub: 'user-1', role: 'admin' }))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')

    expect(await verifySession(`${header}.${forged}.${signature}`, SECRET)).toBeNull()
  })

  it('rejects an expired token', async () => {
    const expired = await new SignJWT({ role: 'viewer' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('user-1')
      .setIssuer('finops-dashboard')
      .setAudience('finops-dashboard')
      .setIssuedAt(0)
      .setExpirationTime(1)
      .sign(new TextEncoder().encode(SECRET))

    expect(await verifySession(expired, SECRET)).toBeNull()
  })

  /**
   * The reason issuer and audience are set on a token we sign ourselves: a
   * sibling service told to reuse `FINOPS_SESSION_SECRET` would otherwise mint
   * something this accepts.
   */
  it('rejects a validly-signed token issued for something else', async () => {
    const foreign = await new SignJWT({ role: 'admin' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('user-1')
      .setIssuer('some-other-service')
      .setAudience('some-other-service')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(SECRET))

    expect(await verifySession(foreign, SECRET)).toBeNull()
  })

  /**
   * A role this build does not know is a token from a different version. There
   * is no safe default to fall back to, because the roles differ in what they
   * may change.
   */
  it('rejects an unrecognised role rather than defaulting one', async () => {
    const token = await new SignJWT({ role: 'superuser' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('user-1')
      .setIssuer('finops-dashboard')
      .setAudience('finops-dashboard')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(SECRET))

    expect(await verifySession(token, SECRET)).toBeNull()
  })

  it('rejects a token with no subject, which could not be attributed to anyone', async () => {
    const token = await new SignJWT({ role: 'viewer' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer('finops-dashboard')
      .setAudience('finops-dashboard')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(SECRET))

    expect(await verifySession(token, SECRET)).toBeNull()
  })

  it('treats a missing cookie as signed out rather than throwing', async () => {
    expect(await verifySession(undefined, SECRET)).toBeNull()
    expect(await verifySession('not-a-jwt', SECRET)).toBeNull()
  })
})

describe('cookieAttributes', () => {
  it('is HttpOnly and Lax, so the IdP redirect back still carries it', () => {
    const attributes = cookieAttributes(true, 3600)

    expect(attributes.httpOnly).toBe(true)
    // 'strict' would withhold the cookie on the cross-site top-level navigation
    // the IdP performs, and the page after login would look signed out.
    expect(attributes.sameSite).toBe('lax')
    expect(attributes.path).toBe('/')
  })

  it('follows the request scheme, because a Secure cookie is dropped on http://localhost', () => {
    expect(cookieAttributes(false, 3600).secure).toBe(false)
    expect(cookieAttributes(true, 3600).secure).toBe(true)
  })
})

describe('isSecureRequest', () => {
  it('reads the forwarded scheme first, since the internal hop is often http', () => {
    expect(isSecureRequest('http://10.0.0.4:3000/', 'https')).toBe(true)
    expect(isSecureRequest('https://finops.example.com/', 'http')).toBe(false)
  })

  it('takes the client end of a forwarded chain', () => {
    expect(isSecureRequest('http://10.0.0.4:3000/', 'https, http')).toBe(true)
  })

  it('falls back to the request URL when nothing is forwarded', () => {
    expect(isSecureRequest('https://finops.example.com/', null)).toBe(true)
    expect(isSecureRequest('http://localhost:3000/', null)).toBe(false)
  })
})
