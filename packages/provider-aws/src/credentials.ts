import { STSClient, AssumeRoleCommand } from '@aws-sdk/client-sts'
import { awsCredentialsProvider } from '@vercel/oidc-aws-credentials-provider'
import type { AwsCredentialIdentity, AwsCredentialIdentityProvider } from '@aws-sdk/types'
import { ProviderError, detectHost, type HostInfo } from '@finops/core'

/**
 * Getting AWS credentials without ever holding one.
 *
 * There are two hops, and the *first* one depends on where this is deployed:
 *
 *   Vercel:      OIDC token   --AssumeRoleWithWebIdentity--> hub role
 *   ECS/EKS/EC2: task role    --AssumeRole-----------------> hub role
 *   Local:       AWS_PROFILE  --AssumeRole-----------------> hub role
 *
 *   then, for multi-account:
 *   hub role     --AssumeRole + ExternalId--> member account role
 *
 * The host-dependence is the point. This used to take the Vercel path whenever a
 * hub role was configured, so a container that set `FINOPS_AWS_HUB_ROLE_ARN` —
 * the natural thing to do for multi-account — failed looking for a Vercel token
 * it was never going to have. Nothing about the error said so.
 *
 * No long-lived credential is stored on any path.
 */

export interface CredentialContext {
  /** Role the deployment's own identity is trusted to assume. Optional. */
  readonly hubRoleArn?: string
  readonly region: string
  /** Override for tests. Detected from the environment otherwise. */
  readonly host?: HostInfo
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
 * How this deployment reaches its hub role.
 *
 * Exposed so the Connections screen can state the credential path in words the
 * operator can check against their own infrastructure, rather than asserting
 * "OIDC federation" on a host that has no such thing.
 */
export type HubStrategy =
  /** No hub role: the ambient credential chain is the identity. */
  | { readonly kind: 'ambient' }
  /** Trade the per-invocation OIDC token for the hub role. */
  | { readonly kind: 'oidc'; readonly roleArn: string }
  /** Assume the hub role using whatever identity the host already has. */
  | { readonly kind: 'assume'; readonly roleArn: string }

export function resolveHubStrategy(context: CredentialContext): HubStrategy {
  if (!context.hubRoleArn) return { kind: 'ambient' }

  const host = context.host ?? detectHost()
  return host.federatesWithOidc
    ? { kind: 'oidc', roleArn: context.hubRoleArn }
    : { kind: 'assume', roleArn: context.hubRoleArn }
}

/**
 * The identity this deployment runs as.
 *
 * Returns a provider function the SDK calls when it needs fresh credentials, not
 * a value to hold. `undefined` means "use the SDK default chain", which is the
 * correct answer on every host that already has a role attached.
 */
export function resolveHostCredentials(
  context: CredentialContext,
): AwsCredentialIdentityProvider | undefined {
  const strategy = resolveHubStrategy(context)

  switch (strategy.kind) {
    case 'ambient':
      return undefined

    case 'oidc':
      return awsCredentialsProvider({ roleArn: strategy.roleArn })

    case 'assume':
      // Ambient identity → hub role. The SDK calls this lazily and re-calls it
      // after expiry, so the cache below is what stops one STS call per request.
      return () => assumeRole({ hop: 'hub', roleArn: strategy.roleArn, region: context.region })
  }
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
  const hostCredentials = resolveHostCredentials(context)

  return assumeRole({
    hop: 'member',
    roleArn,
    region: context.region,
    ...(externalId ? { externalId } : {}),
    ...(hostCredentials ? { credentials: hostCredentials } : {}),
  })
}

interface AssumeRoleRequest {
  /** Which hop this is. Only affects the advice given when it fails. */
  readonly hop: 'hub' | 'member'
  readonly roleArn: string
  readonly region: string
  readonly externalId?: string
  /** Identity to assume *from*. Omitted means the SDK default chain. */
  readonly credentials?: AwsCredentialIdentityProvider
}

/**
 * One cached `sts:AssumeRole` hop, shared by both the hub and member hops.
 *
 * Both hops have identical caching requirements and identical failure
 * translation; keeping one implementation is what stops the hub hop from
 * quietly acquiring a per-request STS call the member hop does not have.
 */
async function assumeRole(request: AssumeRoleRequest): Promise<AwsCredentialIdentity> {
  const key = `${request.roleArn}|${request.externalId ?? ''}`
  const cached = cache.get(key)
  if (cached && cached.expiresAt - REFRESH_MARGIN_MS > Date.now()) {
    return cached.credentials
  }

  const sts = new STSClient({
    region: request.region,
    ...(request.credentials ? { credentials: request.credentials } : {}),
  })

  try {
    const response = await sts.send(
      new AssumeRoleCommand({
        RoleArn: request.roleArn,
        RoleSessionName: 'finops-dashboard',
        DurationSeconds: SESSION_SECONDS,
        ...(request.externalId ? { ExternalId: request.externalId } : {}),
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
    throw toProviderError(error, request.roleArn, request.hop === 'member')
  }
}

/**
 * Translate an AWS failure into something the caller can act on.
 *
 * The raw errors are unhelpful in the specific case that matters most: an
 * ExternalId mismatch and a missing trust policy both surface as AccessDenied,
 * so the message says which to check. The hub hop gets different advice, because
 * its trust policy names a platform identity rather than another role.
 */
export function toProviderError(
  error: unknown,
  roleArn?: string,
  isMemberHop = true,
): ProviderError {
  // Already classified — pass it through. Re-wrapping turned a `budget_exceeded`
  // refusal into a generic `upstream` failure, which reads as "AWS is broken"
  // instead of "this deployment declined to spend more money".
  if (error instanceof ProviderError) return error

  const name = (error as { name?: string })?.name ?? ''
  const message = (error as { message?: string })?.message ?? String(error)

  if (name === 'AccessDenied' || name === 'AccessDeniedException') {
    if (!roleArn) return new ProviderError('forbidden', `Access denied: ${message}`, { cause: error })

    return new ProviderError(
      'forbidden',
      isMemberHop
        ? 'Access denied assuming the member role. Check that the role trusts this ' +
          'deployment’s hub role and that the ExternalId matches exactly — a mismatch ' +
          'and a missing trust policy both surface as AccessDenied.'
        : 'Access denied assuming the hub role. Check that its trust policy names this ' +
          'deployment’s identity: the Vercel OIDC provider on Vercel, or the task, pod, ' +
          'or instance role principal when self-hosted.',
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
