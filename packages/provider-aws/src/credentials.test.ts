import { describe, expect, it } from 'vitest'
import { ProviderError, detectHost, type HostInfo } from '@finops/core'
import { resolveHubStrategy, toProviderError } from './credentials'

/**
 * The bug these cover shipped and was invisible: a configured hub role always
 * took the Vercel OIDC path, so a container on ECS — which has a perfectly good
 * task-role identity — failed looking for a token that host never issues. Every
 * test here passed at the time, because none of them ran off Vercel.
 */

const REGION = 'us-east-1'
const HUB = 'arn:aws:iam::111111111111:role/FinOpsDashboardHub'

function host(env: Record<string, string | undefined>): HostInfo {
  return detectHost(env)
}

describe('detectHost', () => {
  it('recognises Vercel and only Vercel as OIDC-federated', () => {
    expect(host({ VERCEL: '1', VERCEL_ENV: 'production' }).federatesWithOidc).toBe(true)

    for (const env of [
      { AWS_CONTAINER_CREDENTIALS_RELATIVE_URI: '/v2/credentials/abc' },
      { AWS_WEB_IDENTITY_TOKEN_FILE: '/var/run/secrets/token' },
      { AWS_LAMBDA_FUNCTION_NAME: 'finops' },
      { KUBERNETES_SERVICE_HOST: '10.0.0.1' },
      { FINOPS_CONTAINER: 'true' },
      {},
    ]) {
      expect(host(env).federatesWithOidc).toBe(false)
    }
  })

  it('reports an AWS platform wherever a role is already attached', () => {
    expect(host({ AWS_CONTAINER_CREDENTIALS_RELATIVE_URI: '/v2/x' }).platform).toBe('aws')
    expect(host({ AWS_WEB_IDENTITY_TOKEN_FILE: '/tmp/token' }).platform).toBe('aws')
    expect(host({ AWS_LAMBDA_FUNCTION_NAME: 'f' }).platform).toBe('aws')
  })

  it('separates a plain container from a developer machine', () => {
    expect(host({ FINOPS_CONTAINER: 'true' }).platform).toBe('container')
    expect(host({}).platform).toBe('local')
  })

  it('treats production as a property of the process, not of Vercel', () => {
    // The exposure warning depends on this. Keying it to VERCEL_ENV meant a
    // self-hosted deployment serving a live bill was never warned about.
    expect(host({ FINOPS_CONTAINER: 'true', NODE_ENV: 'production' }).isServingProduction).toBe(true)
    expect(host({ VERCEL: '1', VERCEL_ENV: 'preview' }).isServingProduction).toBe(false)
    expect(host({ NODE_ENV: 'development' }).isServingProduction).toBe(false)
  })
})

describe('resolveHubStrategy', () => {
  it('uses the ambient chain when no hub role is configured', () => {
    expect(resolveHubStrategy({ region: REGION, host: host({}) })).toEqual({ kind: 'ambient' })
  })

  it('exchanges the OIDC token on Vercel', () => {
    const strategy = resolveHubStrategy({
      region: REGION,
      hubRoleArn: HUB,
      host: host({ VERCEL: '1', VERCEL_ENV: 'production' }),
    })
    expect(strategy).toEqual({ kind: 'oidc', roleArn: HUB })
  })

  it('assumes the hub role from the task role when self-hosted on AWS', () => {
    const strategy = resolveHubStrategy({
      region: REGION,
      hubRoleArn: HUB,
      host: host({ AWS_CONTAINER_CREDENTIALS_RELATIVE_URI: '/v2/credentials/abc' }),
    })
    expect(strategy).toEqual({ kind: 'assume', roleArn: HUB })
  })

  it('assumes the hub role from the local profile in Docker and on a laptop', () => {
    for (const env of [{ FINOPS_CONTAINER: 'true' }, {}]) {
      expect(resolveHubStrategy({ region: REGION, hubRoleArn: HUB, host: host(env) })).toEqual({
        kind: 'assume',
        roleArn: HUB,
      })
    }
  })
})

describe('toProviderError', () => {
  it('names the ExternalId on a member-hop denial', () => {
    const error = toProviderError({ name: 'AccessDenied' }, HUB, true)
    expect(error.kind).toBe('forbidden')
    expect(error.message).toContain('ExternalId')
  })

  it('names the trust policy, not the ExternalId, on a hub-hop denial', () => {
    // A hub role has no ExternalId. Telling an operator to check one they were
    // never asked to configure sends them looking for a variable that is absent
    // on purpose.
    const error = toProviderError({ name: 'AccessDenied' }, HUB, false)
    expect(error.message).toContain('trust policy')
    expect(error.message).not.toContain('ExternalId')
  })

  it('passes an already-classified error through unchanged', () => {
    // Re-wrapping relabelled a budget refusal as an upstream failure, which
    // reads as "AWS is broken" rather than "this deployment declined to spend".
    const budgetError = new ProviderError('budget_exceeded', 'Refusing to spend more.')

    expect(toProviderError(budgetError)).toBe(budgetError)
    expect(toProviderError(budgetError).kind).toBe('budget_exceeded')
  })

  it('keeps its kinds stable for throttling and expiry', () => {
    expect(toProviderError({ name: 'ThrottlingException' }).kind).toBe('throttled')
    expect(toProviderError({ name: 'ExpiredTokenException' }).kind).toBe('unauthenticated')
    expect(toProviderError(new Error('boom')).kind).toBe('upstream')
  })
})
