import { STSClient, AssumeRoleCommand } from '@aws-sdk/client-sts'
import { awsCredentialsProvider } from '@vercel/oidc-aws-credentials-provider'
import type { AwsCredentialIdentity, AwsCredentialIdentityProvider } from '@aws-sdk/types'
import { ProviderError } from '@finops/core'

/**
 * Getting AWS credentials without ever holding one.
 *
 * Two hops:
 *
 *   Vercel OIDC token  --AssumeRoleWithWebIdentity-->  hub role
 *   hub role           --AssumeRole + ExternalId   -->  member account role
 *
 * Nothing is stored, so there is no key to leak, rotate, or find in a git
 * history. Locally the SDK's default chain takes the place of the first hop, so
 * a contributor with `AWS_PROFILE` set works unchanged.
 */

export interface CredentialContext {
  /** Role reached by exchanging the Vercel OIDC token. Absent locally. */
  readonly hubRoleArn?: string
  readonly region: string
}

/** Chained sessions cap at one hour, so cache just short of that. */
const SESSION_SECONDS = 3600
const REFRESH_MARGIN_MS = 5 * 60 * 1000

interface CachedCredentials {
  readonly credentials: AwsCredentialIdentity
  readonly expiresAt: number
}

const cache = new Map<string, CachedCredentials>()

/**
 * The identity this deployment runs as.
 *
 * On Vercel that is the OIDC federation path. `@vercel/oidc-aws-credentials-provider`
 * reads the per-invocation token and exchanges it, so the returned provider is a
 * function the SDK calls when it needs fresh credentials — not a value to hold.
 */
export function resolveHostCredentials(
  context: CredentialContext,
): AwsCredentialIdentityProvider | undefined {
  if (!context.hubRoleArn) {
    // No hub role configured: fall through to the SDK default chain, which picks
    // up AWS_PROFILE locally and a task/instance role elsewhere.
    return undefined
  }

  return awsCredentialsProvider({ roleArn: context.hubRoleArn })
}

/**
 * Assume a read-only role in a member account.
 *
 * `externalId` is not optional in practice. Without it, any principal that can
 * reach the trust policy's issuer can assume the role — the confused-deputy
 * problem — and the failure is silent because everything appears to work.
 */
export async function assumeMemberRole(
  context: CredentialContext,
  roleArn: string,
  externalId: string | undefined,
): Promise<AwsCredentialIdentity> {
  const key = `${roleArn}|${externalId ?? ''}`
  const cached = cache.get(key)
  if (cached && cached.expiresAt - REFRESH_MARGIN_MS > Date.now()) {
    return cached.credentials
  }

  const hostCredentials = resolveHostCredentials(context)
  const sts = new STSClient({
    region: context.region,
    ...(hostCredentials ? { credentials: hostCredentials } : {}),
  })

  try {
    const response = await sts.send(
      new AssumeRoleCommand({
        RoleArn: roleArn,
        RoleSessionName: 'finops-dashboard',
        DurationSeconds: SESSION_SECONDS,
        ...(externalId ? { ExternalId: externalId } : {}),
      }),
    )

    const raw = response.Credentials
    if (!raw?.AccessKeyId || !raw.SecretAccessKey || !raw.SessionToken) {
      throw new ProviderError('upstream', 'STS returned an incomplete credential set.')
    }

    const credentials: AwsCredentialIdentity = {
      accessKeyId: raw.AccessKeyId,
      secretAccessKey: raw.SecretAccessKey,
      sessionToken: raw.SessionToken,
      ...(raw.Expiration ? { expiration: raw.Expiration } : {}),
    }

    cache.set(key, {
      credentials,
      expiresAt: raw.Expiration?.getTime() ?? Date.now() + SESSION_SECONDS * 1000,
    })

    return credentials
  } catch (error) {
    throw toProviderError(error, roleArn)
  }
}

/**
 * Translate an AWS failure into something the caller can act on.
 *
 * The raw errors are unhelpful in the specific case that matters most: an
 * ExternalId mismatch and a missing trust policy both surface as AccessDenied,
 * so the message says which to check.
 */
export function toProviderError(error: unknown, roleArn?: string): ProviderError {
  const name = (error as { name?: string })?.name ?? ''
  const message = (error as { message?: string })?.message ?? String(error)

  if (name === 'AccessDenied' || name === 'AccessDeniedException') {
    return new ProviderError(
      'forbidden',
      roleArn
        ? 'Access denied assuming the member role. Check that the role trusts this ' +
          'deployment’s hub role and that the ExternalId matches exactly — a mismatch ' +
          'and a missing trust policy both surface as AccessDenied.'
        : `Access denied: ${message}`,
      { cause: error },
    )
  }

  if (name === 'ExpiredToken' || name === 'ExpiredTokenException' || name === 'InvalidIdentityToken') {
    return new ProviderError('unauthenticated', 'The federated identity token expired or was rejected.', {
      cause: error,
    })
  }

  if (name === 'ThrottlingException' || name === 'LimitExceededException' || name === 'TooManyRequestsException') {
    return new ProviderError('throttled', 'AWS is throttling this request. Retry with backoff.', {
      cause: error,
    })
  }

  if (name === 'DataUnavailableException') {
    return new ProviderError('unsupported', 'AWS has no data for the requested period.', { cause: error })
  }

  return new ProviderError('upstream', message, { cause: error })
}

/** Clears the session cache. Exported for tests; nothing in the app should call it. */
export function __resetCredentialCache(): void {
  cache.clear()
}
