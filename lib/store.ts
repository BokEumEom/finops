import 'server-only'
import { LibsqlCostStore } from '@finops/store'
import type { CostStore } from '@finops/store'

/**
 * One store per server process.
 *
 * A Vercel function instance handles many requests, so opening a connection per
 * request would pay the open cost repeatedly for no benefit — the seeded
 * database is read-only and has no per-request state to isolate.
 */
let instance: CostStore | null = null

export function getStore(): CostStore {
  instance ??= LibsqlCostStore.open()
  return instance
}
