import { describe, expect, it } from 'vitest'
import { checkExposure } from './exposure'

/**
 * The failure this guards against is silent: a Hobby-plan production deployment
 * with live AWS data and no gate behaves identically to a correct one. The only
 * difference is who else can read the bill.
 */
describe('checkExposure', () => {
  it('warns on an ungated production deployment', () => {
    expect(checkExposure({ VERCEL_ENV: 'production' })).not.toBeNull()
  })

  it('stays quiet once the built-in gate is configured', () => {
    expect(
      checkExposure({
        VERCEL_ENV: 'production',
        FINOPS_BASIC_AUTH_USER: 'finops',
        FINOPS_BASIC_AUTH_PASSWORD: 'secret',
      }),
    ).toBeNull()
  })

  it('treats a half-configured gate as no gate', () => {
    // A username with no password authenticates nobody and blocks nobody.
    expect(
      checkExposure({ VERCEL_ENV: 'production', FINOPS_BASIC_AUTH_USER: 'finops' }),
    ).not.toBeNull()
  })

  it('does not nag during local development or previews', () => {
    expect(checkExposure({})).toBeNull()
    expect(checkExposure({ VERCEL_ENV: 'preview' })).toBeNull()
    expect(checkExposure({ VERCEL_ENV: 'development' })).toBeNull()
  })
})
