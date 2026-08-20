/**
 * Does the bill move when traffic does?
 *
 * The question every "we're cloud native" claim rests on and almost nobody
 * measures. A platform whose cost is flat while traffic triples is not
 * efficient — it is over-provisioned, and the efficiency will look excellent
 * right up until traffic falls and the bill does not follow. A platform whose
 * cost rises faster than traffic has an architecture problem that unit cost
 * alone reports as a number without a cause.
 *
 * Cost is regressed against volume across the periods on screen:
 *
 *   cost = fixedCost + marginalCost × volume
 *
 * `fixedCost` is the bill with nobody using the product — the always-on floor,
 * and usually the most actionable number here. `elasticity` is the percentage
 * cost moves per percentage volume moves, taken at the mean, so 1.0 is "cost
 * tracks traffic" and 0 is "cost ignores it".
 *
 * **`fit` is not decoration.** A regression through noise returns a confident
 * slope and an intercept to four decimal places, and every FinOps number is
 * believed by default. Below the floor this reports `unrelated` and names no
 * posture at all, because "these two quantities did not move together in this
 * window" is a finding and a fabricated elasticity is not.
 *
 * **What this does not answer.** Whether the fleet scales *down at night* is a
 * question about hours, and this measures periods — days, usually. A workload
 * that runs flat around the clock and one that doubles at noon look identical
 * here if their daily totals track daily traffic. Hourly cost is kept by Cost
 * Explorer for fourteen days and this adapter declares daily and monthly, so
 * that half stays unbuilt rather than being estimated from data that cannot
 * contain the answer.
 */

export interface ElasticityPoint {
  readonly period: string
  readonly cost: number
  readonly volume: number
}

export type ElasticityPosture =
  /** Cost moves with traffic, roughly one for one. */
  | 'elastic'
  /** Cost responds, but a large part of the bill does not. */
  | 'partly-elastic'
  /** Cost barely moves. Capacity is provisioned for a peak, or for nothing. */
  | 'fixed'
  /** Cost grows faster than traffic. Efficiency falls as the product succeeds. */
  | 'superlinear'
  /** Volume does not explain the cost movement in this window. */
  | 'unrelated'

export interface Elasticity {
  /** How many periods the fit is based on. */
  readonly periods: number
  /** Cost per period that does not move with volume. */
  readonly fixedCost: number
  /** What one more unit costs, at the margin. */
  readonly marginalCost: number
  /** Percentage change in cost per percentage change in volume, at the mean. */
  readonly elasticity: number
  /** R². How much of the cost movement volume accounts for, 0..1. */
  readonly fit: number
  /** `fixedCost` as a share of average spend, 0..1. */
  readonly fixedShare: number
  readonly posture: ElasticityPosture
}

/**
 * Fewer than this and a slope is a line through noise.
 *
 * Eight is not a statistical threshold so much as a refusal: a 7-day range and a
 * 6-month one at monthly grain both produce a number that looks exactly as
 * authoritative as a 90-point fit, and nothing on the screen would say which is
 * which.
 */
export const MIN_ELASTICITY_PERIODS = 8

/** Below this, volume explains too little of the movement to name a posture. */
export const MIN_ELASTICITY_FIT = 0.3

/** Within ±15% of 1.0 counts as tracking; past 1.15, cost is outrunning traffic. */
const ELASTIC_BAND = 0.15

/** Below this the bill is essentially not responding. */
const FIXED_CEILING = 0.35

function posture(elasticity: number, fit: number): ElasticityPosture {
  // Checked before anything else. A confident-looking slope with no explanatory
  // power is the failure mode of this entire technique.
  if (fit < MIN_ELASTICITY_FIT) return 'unrelated'
  if (elasticity > 1 + ELASTIC_BAND) return 'superlinear'
  if (elasticity >= 1 - ELASTIC_BAND) return 'elastic'
  if (elasticity >= FIXED_CEILING) return 'partly-elastic'
  return 'fixed'
}

/**
 * Ordinary least squares, and the three cases where it must decline to answer.
 *
 * Too few periods, a volume that never varied, and an average cost of zero. Each
 * would otherwise produce a number — `NaN`, a division by zero, or a slope fitted
 * to a single point — and a number is what a reader will act on.
 */
export function measureElasticity(points: readonly ElasticityPoint[]): Elasticity | undefined {
  const usable = points.filter(
    (point) => Number.isFinite(point.cost) && Number.isFinite(point.volume) && point.volume >= 0,
  )
  if (usable.length < MIN_ELASTICITY_PERIODS) return undefined

  const n = usable.length
  const meanVolume = usable.reduce((sum, p) => sum + p.volume, 0) / n
  const meanCost = usable.reduce((sum, p) => sum + p.cost, 0) / n
  if (meanCost <= 0) return undefined

  let covariance = 0
  let volumeVariance = 0
  let costVariance = 0
  for (const point of usable) {
    const dv = point.volume - meanVolume
    const dc = point.cost - meanCost
    covariance += dv * dc
    volumeVariance += dv * dv
    costVariance += dc * dc
  }

  // Volume that never moved cannot explain cost that did. There is no slope to
  // find, and reporting `fixed` would credit an elasticity measurement that was
  // never made.
  if (volumeVariance <= 0) return undefined

  const marginalCost = covariance / volumeVariance
  const fixedCost = meanCost - marginalCost * meanVolume
  const elasticity = (marginalCost * meanVolume) / meanCost

  // R² is 0/0 when cost never moved. The constant model predicts every point
  // exactly, so the residuals are zero and the fit is total — which is the
  // honest reading of "the bill did not change whatever traffic did".
  const fit = costVariance <= 0 ? 1 : Math.min(1, Math.max(0, (covariance * covariance) / (volumeVariance * costVariance)))

  return {
    periods: n,
    fixedCost,
    marginalCost,
    elasticity,
    fit,
    // A negative intercept means the line only fits above some volume, not that
    // the estate refunds money at rest. Clamped, and it is the `superlinear`
    // posture that carries the real finding in that case.
    fixedShare: Math.min(1, Math.max(0, fixedCost / meanCost)),
    posture: posture(elasticity, fit),
  }
}
