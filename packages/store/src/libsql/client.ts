import { createClient, type Client, type Value } from '@libsql/client'

export interface StoreConfig {
  /** `file:./data/finops.db` locally and in the bundled build; `libsql://…` on Turso. */
  readonly url: string
  readonly authToken?: string
}

/**
 * Resolve where the database lives.
 *
 * The whole point of standardising on libSQL is that moving from a bundled
 * read-only SQLite file to a hosted, writable database is this function
 * returning a different URL — no query, schema, or driver changes.
 */
export function resolveStoreConfig(): StoreConfig {
  const url = process.env['FINOPS_DATABASE_URL'] ?? 'file:./data/finops.db'
  const authToken = process.env['FINOPS_DATABASE_AUTH_TOKEN']
  return authToken ? { url, authToken } : { url }
}

export function createStoreClient(config: StoreConfig = resolveStoreConfig()): Client {
  try {
    return createClient(config.authToken ? { url: config.url, authToken: config.authToken } : { url: config.url })
  } catch (error) {
    console.error('Failed to open the cost database:', error)
    throw new Error(
      `Could not open the cost database at "${config.url}". ` +
        'For local development run `bun run seed` to build it. ' +
        'In production set FINOPS_DATABASE_URL (and FINOPS_DATABASE_AUTH_TOKEN for Turso).',
      { cause: error },
    )
  }
}

export function num(value: Value | undefined): number {
  if (typeof value === 'number') return value
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'string') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : 0
  }
  return 0
}

export function str(value: Value | undefined): string {
  if (typeof value === 'string') return value
  if (value === null || value === undefined) return ''
  if (value instanceof ArrayBuffer) return ''
  return String(value)
}
