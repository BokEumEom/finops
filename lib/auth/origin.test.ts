import { describe, expect, it } from 'vitest'
import { publicOrigin, redirectUri } from './origin'

const request = (url: string, headers: Record<string, string> = {}) => new Request(url, { headers })

describe('publicOrigin', () => {
  /**
   * The recommendation, and the reason it exists: `redirect_uri` must match the
   * IdP registration exactly, and deriving it from headers is one proxy hop away
   * from `redirect_uri_mismatch`.
   */
  it('prefers an explicitly configured public URL', () => {
    const origin = publicOrigin(request('http://10.0.0.4:3000/api/auth/login'), {
      FINOPS_PUBLIC_URL: 'https://finops.example.com',
    })

    expect(origin).toBe('https://finops.example.com')
  })

  it('strips a trailing slash so the callback path is not doubled', () => {
    const origin = publicOrigin(request('http://localhost:3000/'), {
      FINOPS_PUBLIC_URL: 'https://finops.example.com/',
    })

    expect(origin).toBe('https://finops.example.com')
  })

  it('reconstructs the browser-facing origin from forwarded headers', () => {
    const origin = publicOrigin(
      request('http://10.0.0.4:3000/api/auth/login', {
        'x-forwarded-host': 'finops.example.com',
        'x-forwarded-proto': 'https',
      }),
      {},
    )

    expect(origin).toBe('https://finops.example.com')
  })

  it('takes the client end of a forwarded chain', () => {
    const origin = publicOrigin(
      request('http://10.0.0.4:3000/', {
        'x-forwarded-host': 'finops.example.com, internal.local',
        'x-forwarded-proto': 'https, http',
      }),
      {},
    )

    expect(origin).toBe('https://finops.example.com')
  })

  it('assumes https for a named host that declares no scheme', () => {
    const origin = publicOrigin(request('http://10.0.0.4:3000/', { host: 'finops.example.com' }), {})

    expect(origin).toBe('https://finops.example.com')
  })

  it('keeps localhost on http, which is how the flow is developed against', () => {
    const origin = publicOrigin(request('http://localhost:3000/', { host: 'localhost:3000' }), {})

    expect(origin).toBe('http://localhost:3000')
  })
})

describe('redirectUri', () => {
  it('is one path, derived in one place, so login and callback cannot disagree', () => {
    const uri = redirectUri(request('http://localhost:3000/api/auth/login'), {
      FINOPS_PUBLIC_URL: 'https://finops.example.com',
    })

    expect(uri).toBe('https://finops.example.com/api/auth/callback')
  })
})
