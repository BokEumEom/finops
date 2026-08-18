import { z } from 'zod'
import { COST_COLUMNS, DIMENSION_COLUMNS } from './columns'
import type { CostColumn, DimensionColumn } from './columns'

/** Time bucket for a result series. */
export const GRAINS = ['daily', 'monthly'] as const
export type Grain = (typeof GRAINS)[number]

export const dimensionColumnSchema = z.enum(DIMENSION_COLUMNS)
export const costColumnSchema = z.enum(COST_COLUMNS)
export const grainSchema = z.enum(GRAINS)

/** Inclusive start, exclusive end — half-open, so adjacent ranges never double-count. */
export const dateRangeSchema = z
  .object({
    start: z.iso.date(),
    end: z.iso.date(),
  })
  .refine((r) => r.start < r.end, { message: '`start` must be before `end`' })

export type DateRange = z.infer<typeof dateRangeSchema>

export const filterSchema = z.object({
  column: dimensionColumnSchema,
  operator: z.enum(['in', 'notIn']),
  values: z.array(z.string()).min(1),
})

export type Filter = z.infer<typeof filterSchema>

/**
 * A provider-neutral cost question.
 *
 * Every adapter, the query planner, and the MCP tools all accept exactly this
 * shape. It is the reason adding Azure does not touch the UI.
 */
export const focusQuerySchema = z.object({
  range: dateRangeSchema,
  metric: costColumnSchema,
  grain: grainSchema,
  /** Group-by columns, applied in order. Empty means a single total. */
  groupBy: z.array(dimensionColumnSchema).max(3).default([]),
  filters: z.array(filterSchema).default([]),
  /** Keep the top N groups by cost and roll the remainder into "Other". */
  limit: z.number().int().min(1).max(1000).optional(),
})

export type FocusQuery = z.infer<typeof focusQuerySchema>

/** One row of a result: a time bucket, its group key, and the amount. */
export interface FocusResultRow {
  readonly period: string
  readonly groups: Readonly<Record<string, string>>
  readonly cost: number
}

export interface FocusResultSet {
  readonly rows: readonly FocusResultRow[]
  readonly metric: CostColumn
  readonly grain: Grain
  readonly groupBy: readonly DimensionColumn[]
  readonly currency: string
  /** Which plane answered, so the UI can label freshness honestly. */
  readonly source: 'store' | 'live'
  /** When the underlying data was last refreshed. */
  readonly asOf: string
}
