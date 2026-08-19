/**
 * Build the bundled seed database.
 *
 * Runs before `next build` and before `next dev`, writing `data/finops.db`.
 * The file is read-only at runtime: Vercel functions have no persistent
 * filesystem, so a database written during a request would vanish with the
 * invocation. Shipping it inside the build artifact is what makes the
 * screens-first phase deployable at all.
 */
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createSchema,
  createStoreClient,
  insertAnomalies,
  insertBudgets,
  insertCharges,
  insertCommitments,
  insertMeta,
  truncate,
} from '@finops/store'
import { generateDataset } from './generate'
import { toMetricsCsv } from './metrics'
import { buildOrgMappingCsv } from './org-mapping'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const DB_PATH = resolve(REPO_ROOT, 'data/finops.db')

/**
 * Business volume ships as a CSV, not as a table in the seed database.
 *
 * It is read by the same code path an operator's own file goes through, so the
 * demo exercises the real ingestion rather than a special case that only works
 * for seeded data. If the parser breaks, the demo breaks — which is the point.
 */
const METRICS_PATH = resolve(REPO_ROOT, 'data/metrics.csv')

/** The demo org chart, read by the same loader an operator's own file goes through. */
const MAPPING_PATH = resolve(REPO_ROOT, 'data/org-mapping.csv')

async function main(): Promise<void> {
  const startedAt = performance.now()

  await mkdir(dirname(DB_PATH), { recursive: true })
  // Rebuild from scratch: an incrementally-appended seed file would drift from
  // the generator and quietly break the determinism the tests rely on.
  await rm(DB_PATH, { force: true })
  await rm(`${DB_PATH}-journal`, { force: true })

  console.info('Generating synthetic FOCUS dataset…')
  const dataset = generateDataset()

  const client = createStoreClient({ url: `file:${DB_PATH}` })
  try {
    await createSchema(client)
    await truncate(client)

    await insertCharges(client, dataset.rows)
    await insertBudgets(client, dataset.budgets)
    await insertAnomalies(client, dataset.anomalies)
    await insertCommitments(client, dataset.commitments)
    await insertMeta(client, {
      isSeed: 'true',
      seed: String(dataset.meta.seed),
      startDate: dataset.meta.startDate,
      endDate: dataset.meta.endDate,
      generatedFor: dataset.meta.generatedFor,
    })

    // The file ships inside the deployment bundle, so its size is a cold-start
    // cost on every function. ANALYZE gives the planner stats it cannot collect
    // at runtime against a read-only database.
    await client.execute('ANALYZE')
    await client.execute('VACUUM')
  } finally {
    client.close()
  }

  await writeFile(METRICS_PATH, toMetricsCsv(dataset.metrics), 'utf8')
  await writeFile(MAPPING_PATH, buildOrgMappingCsv(), 'utf8')

  const elapsed = ((performance.now() - startedAt) / 1000).toFixed(1)
  console.info(
    `Wrote ${dataset.rows.length.toLocaleString()} charges, ` +
      `${dataset.budgets.length} budgets, ${dataset.anomalies.length} anomalies, ` +
      `${dataset.commitments.length} commitments ` +
      `to ${DB_PATH} in ${elapsed}s (${dataset.meta.startDate} → ${dataset.meta.endDate})`,
  )
  console.info(`Wrote ${dataset.metrics.length.toLocaleString()} business-metric rows to ${METRICS_PATH}`)
  console.info(`Wrote the demo org mapping to ${MAPPING_PATH}`)
}

main().catch((error: unknown) => {
  console.error('Seed build failed:', error)
  process.exit(1)
})
