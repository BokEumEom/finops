import { describe, expect, it } from 'vitest'
import { checkExposure, readAuthMode } from './exposure'

/**
 * The failure this guards against is silent: a production deployment with live
 * AWS data and no gate behaves identically to a correct one. The only difference
 * is who else can read the bill.
 *
 * The earlier version of this check keyed on `VERCEL_ENV`, so every case below
 * that is not Vercel returned "no problem" — on the two hosting targets where
 * the port is most likely to be open.
 */
describe('checkExposure', () => {
  const gate = { FINOPS_BASIC_AUTH_USER: 'finops', FINOPS_BASIC_AUTH_PASSWORD: 'secret' }

  it('warns on an ungated production deployment, on every host', () => {
    for (const env of [
      { VERCEL: '1', VERCEL_ENV: 'production' },
      { FINOPS_CONTAINER: 'true', NODE_ENV: 'production' },
      { AWS_CONTAINER_CREDENTIALS_RELATIVE_URI: '/v2/x', NODE_ENV: 'production' },
      { KUBERNETES_SERVICE_HOST: '10.0.0.1', NODE_ENV: 'production' },
      { NODE_ENV: 'production' },
    ]) {
      expect(checkExposure({ env }), JSON.stringify(env)).not.toBeNull()
    }
  })

  it('reports the host so the UI can give advice that matches the infrastructure', () => {
    expect(checkExposure({ env: { VERCEL: '1', VERCEL_ENV: 'production' } })?.platform).toBe('vercel')
    expect(
      checkExposure({
        env: { AWS_CONTAINER_CREDENTIALS_RELATIVE_URI: '/v2/x', NODE_ENV: 'production' },
      })?.platform,
    ).toBe('aws')
    expect(
      checkExposure({ env: { FINOPS_CONTAINER: 'true', NODE_ENV: 'production' } })?.platform,
    ).toBe('container')
  })

  it('stays quiet once the built-in gate is configured', () => {
    expect(checkExposure({ env: { VERCEL_ENV: 'production', ...gate } })).toBeNull()
    expect(checkExposure({ env: { NODE_ENV: 'production', FINOPS_CONTAINER: 'true', ...gate } })).toBeNull()
  })

  it('accepts an operator asserting that something in front authenticates', () => {
    expect(
      checkExposure({ env: { NODE_ENV: 'production', FINOPS_AUTH_MODE: 'external' } }),
    ).toBeNull()
  })

  it('accepts a deliberately public demo', () => {
    expect(checkExposure({ env: { NODE_ENV: 'production', FINOPS_AUTH_MODE: 'public' } })).toBeNull()
  })

  it('does not warn about synthetic data', () => {
    // Seed mode is the demo path and is meant to be publishable. There is no
    // bill to disclose, so a banner here would only train people to ignore it.
    expect(checkExposure({ env: { NODE_ENV: 'production' }, isSeed: true })).toBeNull()
  })

  it('treats a half-configured gate as no gate', () => {
    // A username with no password authenticates nobody and blocks nobody.
    expect(
      checkExposure({ env: { NODE_ENV: 'production', FINOPS_BASIC_AUTH_USER: 'finops' } }),
    ).not.toBeNull()
  })

  it('does not nag during local development or previews', () => {
    expect(checkExposure({ env: {} })).toBeNull()
    expect(checkExposure({ env: { NODE_ENV: 'development' } })).toBeNull()
    expect(checkExposure({ env: { VERCEL: '1', VERCEL_ENV: 'preview' } })).toBeNull()
  })
})

describe('readAuthMode', () => {
  it('lets the real gate override a contradicting declaration', () => {
    // The middleware reads the Basic auth variables and nothing else. If the
    // declaration disagreed with them, the declaration would be the lie.
    expect(
      readAuthMode({
        FINOPS_BASIC_AUTH_USER: 'u',
        FINOPS_BASIC_AUTH_PASSWORD: 'p',
        FINOPS_AUTH_MODE: 'public',
      }),
    ).toBe('builtin')
  })

  it('ignores an unrecognised mode rather than trusting it', () => {
    expect(readAuthMode({ FINOPS_AUTH_MODE: 'sso' })).toBe('none')
  })

  const oidcEnv = {
    FINOPS_OIDC_ISSUER: 'https://idp.example.com',
    FINOPS_OIDC_CLIENT_ID: 'finops',
    FINOPS_OIDC_CLIENT_SECRET: 'shh',
    FINOPS_SESSION_SECRET: 'a'.repeat(32),
  }

  it('reports single sign-on when OIDC is configured', () => {
    expect(readAuthMode(oidcEnv)).toBe('oidc')
  })

  /**
   * Both configured is the supported shape, not a conflict: Basic is the machine
   * path for MCP and the digest scheduler, and SSO is how people get in. The
   * mode should name the one that protects the deployment.
   */
  it('prefers OIDC when Basic auth is also set, matching the middleware order', () => {
    expect(
      readAuthMode({ ...oidcEnv, FINOPS_BASIC_AUTH_USER: 'u', FINOPS_BASIC_AUTH_PASSWORD: 'p' }),
    ).toBe('oidc')
  })

  /**
   * A half-configured gate serves nothing, so it is not an exposure — but
   * reporting it as `builtin` would describe a broken deployment as a protected
   * one, and the operator would have no idea why every page returns 503.
   */
  it('reports a half-configured gate as misconfigured, not as protection', () => {
    const mode = readAuthMode({
      ...oidcEnv,
      FINOPS_OIDC_CLIENT_SECRET: undefined,
      FINOPS_BASIC_AUTH_USER: 'u',
      FINOPS_BASIC_AUTH_PASSWORD: 'p',
    })

    expect(mode).toBe('misconfigured')
  })
})

describe('checkExposure with OIDC', () => {
  it('does not warn when single sign-on is protecting a live deployment', () => {
    const warning = checkExposure({
      env: {
        NODE_ENV: 'production',
        FINOPS_OIDC_ISSUER: 'https://idp.example.com',
        FINOPS_OIDC_CLIENT_ID: 'finops',
        FINOPS_OIDC_CLIENT_SECRET: 'shh',
        FINOPS_SESSION_SECRET: 'a'.repeat(32),
      },
    })

    expect(warning).toBeNull()
  })
})
