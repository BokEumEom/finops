import { ProviderError } from '@finops/core'

/**
 * The one HTTP call this provider makes, and how it gets a token to make it.
 *
 * No Azure SDK. `@azure/identity` and `@azure/arm-costmanagement` together are
 * larger than everything else this project ships, for two endpoints — a token
 * exchange and a POST — and this codebase already has a note in §9 about a
 * 65 MB dependency that reached every function and was read by nothing.
 *
 * The client is an interface so the adapter can be tested without a tenant.
 * That is not only convenient: there is no Azure account behind this build, so
 * a stub is the *only* way any of it is exercised, and pretending otherwise by
 * burying `fetch` inside the adapter would make the untested part invisible.
 */

export interface AzureQueryResponse {
  readonly properties?: {
    readonly columns?: readonly { readonly name?: string; readonly type?: string }[]
    readonly rows?: readonly (readonly unknown[])[]
    /** Continuation URL. Present when the result did not fit in one response. */
    readonly nextLink?: string
  }
}

export interface AzureCostClient {
  /**
   * `POST {scope}/providers/Microsoft.CostManagement/query`.
   *
   * `next` is the `nextLink` from a previous response; when given, the scope and
   * body are ignored by the service and the link is followed as-is.
   */
  query(scope: string, body: unknown, next?: string): Promise<AzureQueryResponse>
}

export interface AzureCredentials {
  readonly tenantId: string
  readonly clientId: string
  readonly clientSecret: string
}

/** Pinned rather than floating: a version bump can rename a response column. */
const API_VERSION = '2024-08-01'

const MANAGEMENT_HOST = 'https://management.azure.com'

const TOKEN_SCOPE = 'https://management.azure.com/.default'

/** A token lives an hour; refreshing a minute early avoids racing the expiry. */
const TOKEN_SKEW_MS = 60_000

export class AzureManagementClient implements AzureCostClient {
  private token?: { value: string; expiresAt: number }

  constructor(
    private readonly credentials: AzureCredentials,
    private readonly now: () => number = Date.now,
  ) {}

  async query(scope: string, body: unknown, next?: string): Promise<AzureQueryResponse> {
    const url = next ?? `${MANAGEMENT_HOST}${scope}/providers/Microsoft.CostManagement/query?api-version=${API_VERSION}`

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${await this.accessToken()}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    })

    if (!response.ok) {
      // The body carries Azure's own explanation, which is usually the actual
      // answer ("the caller is not authorized to perform action
      // Microsoft.CostManagement/query/action"). Losing it in favour of a status
      // code turns a fixable misconfiguration into a mystery.
      throw new ProviderError(
        response.status === 401 || response.status === 403 ? 'forbidden' : 'upstream',
        `Cost Management refused the query with ${response.status}. ${await safeText(response)}`,
      )
    }

    return (await response.json()) as AzureQueryResponse
  }

  /**
   * Client credentials, cached until just before it expires.
   *
   * A secret, unlike the AWS path, and that difference is the honest one to
   * state: AWS federates and stores nothing, while this holds a client secret in
   * the environment. Workload identity federation removes that and is the right
   * next step — it is not built, and saying so beats implying parity.
   */
  private async accessToken(): Promise<string> {
    const cached = this.token
    if (cached && cached.expiresAt - TOKEN_SKEW_MS > this.now()) return cached.value

    const response = await fetch(
      `https://login.microsoftonline.com/${encodeURIComponent(this.credentials.tenantId)}/oauth2/v2.0/token`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: this.credentials.clientId,
          client_secret: this.credentials.clientSecret,
          scope: TOKEN_SCOPE,
        }),
      },
    )

    if (!response.ok) {
      // Deliberately not echoing the body: a failed token exchange can quote
      // back what was sent, and what was sent includes the client secret.
      throw new ProviderError(
        'forbidden',
        `Azure refused the client-credentials exchange with ${response.status}. Check FINOPS_AZURE_TENANT_ID, _CLIENT_ID and _CLIENT_SECRET.`,
      )
    }

    const payload = (await response.json()) as { access_token?: string; expires_in?: number }
    if (!payload.access_token) {
      throw new ProviderError('upstream', 'Azure returned no access token for a successful exchange.')
    }

    this.token = {
      value: payload.access_token,
      expiresAt: this.now() + (payload.expires_in ?? 3600) * 1000,
    }
    return this.token.value
  }
}

async function safeText(response: Response): Promise<string> {
  try {
    return (await response.text()).slice(0, 500)
  } catch {
    return ''
  }
}
