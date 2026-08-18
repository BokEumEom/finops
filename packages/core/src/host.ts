/**
 * Where this process is running, and what that implies.
 *
 * This exists because the deployment target changes real behaviour, not just
 * documentation. A Vercel function can mint a per-invocation OIDC token and
 * exchange it for AWS credentials; a container on ECS cannot, but it already
 * *has* an AWS identity from its task role. Treating every host as Vercel meant
 * a self-hosted deployment that configured a hub role failed with an error about
 * a token it was never going to have.
 *
 * Deliberately provider-neutral: `packages/core` may not know AWS exists. It
 * reports the shape of the host, and each adapter decides what to do about it.
 */

export type HostPlatform =
  /** A Vercel function. Ephemeral, OIDC-federated, no persistent filesystem. */
  | 'vercel'
  /** Running on AWS with an ambient role identity — ECS, EKS, App Runner, EC2, Lambda. */
  | 'aws'
  /** A container with no ambient cloud identity — Docker on a laptop, or on-prem. */
  | 'container'
  /** A developer machine. */
  | 'local'

export interface HostInfo {
  readonly platform: HostPlatform
  /** Short label for the Connections screen. */
  readonly label: string
  /** How the process obtains cloud credentials, in words an operator can verify. */
  readonly credentialSource: string
  /**
   * True only where a per-request OIDC token is available to trade for cloud
   * credentials. Everywhere else the ambient credential chain is the identity.
   */
  readonly federatesWithOidc: boolean
  /**
   * True when this process is serving traffic rather than being developed
   * against. Drives the "is this exposed?" check, which must not depend on any
   * one hosting provider's environment variables.
   */
  readonly isServingProduction: boolean
}

/**
 * Detect the host from the environment.
 *
 * Every signal here is set by the platform itself, never by this project — the
 * one exception is `FINOPS_CONTAINER`, which the bundled Dockerfile sets because
 * a plain container has nothing else to identify it by.
 */
export function detectHost(env: Record<string, string | undefined> = process.env): HostInfo {
  const nodeProduction = env['NODE_ENV'] === 'production'

  if (env['VERCEL'] === '1' || env['VERCEL_ENV']) {
    return {
      platform: 'vercel',
      label: `Vercel (${env['VERCEL_ENV'] ?? 'unknown'})`,
      credentialSource: 'Vercel OIDC token exchanged per invocation',
      federatesWithOidc: true,
      isServingProduction: env['VERCEL_ENV'] === 'production',
    }
  }

  // ECS, App Runner, and CodeBuild expose credentials over a link-local endpoint;
  // the SDK's default chain finds them without configuration.
  if (env['AWS_CONTAINER_CREDENTIALS_RELATIVE_URI'] || env['AWS_CONTAINER_CREDENTIALS_FULL_URI']) {
    return {
      platform: 'aws',
      label: 'AWS container (ECS / App Runner)',
      credentialSource: 'task role, via the container credentials endpoint',
      federatesWithOidc: false,
      isServingProduction: nodeProduction,
    }
  }

  // EKS IRSA and EKS Pod Identity both project a token file into the pod.
  if (env['AWS_WEB_IDENTITY_TOKEN_FILE']) {
    return {
      platform: 'aws',
      label: 'AWS Kubernetes (EKS)',
      credentialSource: 'service-account role, via a projected web identity token',
      federatesWithOidc: false,
      isServingProduction: nodeProduction,
    }
  }

  if (env['AWS_LAMBDA_FUNCTION_NAME'] || env['AWS_EXECUTION_ENV']) {
    return {
      platform: 'aws',
      label: 'AWS Lambda',
      credentialSource: 'execution role',
      federatesWithOidc: false,
      isServingProduction: nodeProduction,
    }
  }

  if (env['KUBERNETES_SERVICE_HOST']) {
    return {
      platform: 'container',
      label: 'Kubernetes',
      credentialSource: 'the AWS SDK default chain',
      federatesWithOidc: false,
      isServingProduction: nodeProduction,
    }
  }

  if (env['FINOPS_CONTAINER'] === 'true') {
    return {
      platform: 'container',
      label: 'Container',
      credentialSource: 'the AWS SDK default chain (mounted profile or environment)',
      federatesWithOidc: false,
      isServingProduction: nodeProduction,
    }
  }

  return {
    platform: 'local',
    label: 'Local',
    credentialSource: 'the AWS SDK default chain (AWS_PROFILE, ~/.aws)',
    federatesWithOidc: false,
    isServingProduction: nodeProduction,
  }
}
