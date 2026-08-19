import { describe, expect, it } from 'vitest'
import { readOidcConfig } from './config'

const SECRET = 'a'.repeat(32)

const complete = (over: Record<string, string | undefined> = {}) => ({
  FINOPS_OIDC_ISSUER: 'https://idp.example.com',
  FINOPS_OIDC_CLIENT_ID: 'finops',
  FINOPS_OIDC_CLIENT_SECRET: 'shh',
  FINOPS_SESSION_SECRET: SECRET,
  ...over,
})

describe('readOidcConfig', () => {
  it('is absent when nothing is set, so Basic auth and the seeded demo still work', () => {
    expect(readOidcConfig({}).status).toBe('absent')
  })

  it('accepts a complete configuration', () => {
    const result = readOidcConfig(complete())
    expect(result.status).toBe('configured')
  })

  /**
   * The state an operator will actually reach. Four variables get pasted, one is
   * forgotten, and the failure has to be loud — treating it as "no OIDC" means a
   * deployment that publishes the bill because of a typo.
   */
  it('refuses a half-configured gate rather than falling through to no gate', () => {
    const result = readOidcConfig(complete({ FINOPS_OIDC_CLIENT_SECRET: undefined }))

    expect(result.status).toBe('invalid')
    if (result.status !== 'invalid') return
    expect(result.reason).toContain('FINOPS_OIDC_CLIENT_SECRET')
  })

  it('treats an empty string as unset, because that is what an unfilled variable is', () => {
    const result = readOidcConfig(complete({ FINOPS_SESSION_SECRET: '   ' }))
    expect(result.status).toBe('invalid')
  })

  /** An http issuer exposes the ID token and every session minted from it. */
  it('refuses a non-https issuer', () => {
    const result = readOidcConfig(complete({ FINOPS_OIDC_ISSUER: 'http://idp.example.com' }))

    expect(result.status).toBe('invalid')
    if (result.status !== 'invalid') return
    expect(result.reason).toContain('https')
  })

  it('refuses a session secret too short to key HS256', () => {
    const result = readOidcConfig(complete({ FINOPS_SESSION_SECRET: 'short' }))
    expect(result.status).toBe('invalid')
  })

  /**
   * The reason is rendered into an HTTP response by the middleware, and one of
   * the variables it discusses is a signing key.
   */
  it('never puts a secret value in the reason', () => {
    const result = readOidcConfig(complete({ FINOPS_SESSION_SECRET: 'short' }))

    if (result.status !== 'invalid') throw new Error('expected invalid')
    expect(result.reason).not.toContain('short')
    expect(result.reason).toContain('FINOPS_SESSION_SECRET')
  })

  it('normalises a trailing slash so discovery and the iss claim cannot disagree', () => {
    const result = readOidcConfig(complete({ FINOPS_OIDC_ISSUER: 'https://idp.example.com/' }))

    if (result.status !== 'configured') throw new Error('expected configured')
    expect(result.config.issuer).toBe('https://idp.example.com')
  })

  it('has no admins at all when the admin group list is unset', () => {
    const result = readOidcConfig(complete())

    if (result.status !== 'configured') throw new Error('expected configured')
    expect(result.config.adminGroups).toEqual([])
  })

  it('splits and trims the admin group list', () => {
    const result = readOidcConfig(complete({ FINOPS_OIDC_ADMIN_GROUPS: ' finops-admin , platform ' }))

    if (result.status !== 'configured') throw new Error('expected configured')
    expect(result.config.adminGroups).toEqual(['finops-admin', 'platform'])
  })

  it('lowercases email domains and tolerates a leading @', () => {
    const result = readOidcConfig(
      complete({ FINOPS_OIDC_ALLOWED_EMAIL_DOMAINS: '@Example.COM, other.example' }),
    )

    if (result.status !== 'configured') throw new Error('expected configured')
    expect(result.config.allowedEmailDomains).toEqual(['example.com', 'other.example'])
  })

  it('defaults the groups claim to the most common spelling', () => {
    const result = readOidcConfig(complete())

    if (result.status !== 'configured') throw new Error('expected configured')
    expect(result.config.groupsClaim).toBe('groups')
  })

  it('refuses a nonsensical session lifetime rather than defaulting one', () => {
    expect(readOidcConfig(complete({ FINOPS_SESSION_TTL_HOURS: '0' })).status).toBe('invalid')
    expect(readOidcConfig(complete({ FINOPS_SESSION_TTL_HOURS: 'eight' })).status).toBe('invalid')
  })
})
