import type {
  Anomaly,
  Budget,
  CostSource,
  CoverageReport,
  DimensionValue,
  SourceMeta,
  TagCoverage,
  TagGroupRow,
  UncoveredResource,
} from '@finops/core'

/**
 * The store speaks the same `CostSource` contract a live cloud provider does.
 *
 * That is what lets a page swap seeded data for a real AWS account without
 * knowing it happened — and what stops a "seed-only" convenience creeping into
 * the interface that the AWS path would then have to fake.
 */
export type CostStore = CostSource

export type {
  Anomaly,
  Budget,
  CostSource,
  CoverageReport,
  DimensionValue,
  SourceMeta,
  TagCoverage,
  TagGroupRow,
  UncoveredResource,
}

/** Alias kept for readability at seed call sites. */
export type DatasetMeta = SourceMeta
