export interface SeriesDef {
  readonly key: string
  readonly color: string
}

/** One time bucket. `values` is keyed by series key; missing keys are zero. */
export interface StackDatum {
  readonly period: string
  readonly values: Readonly<Record<string, number>>
}

export interface PointDatum {
  readonly period: string
  readonly value: number
}

/** An event worth calling out on a time axis — a detected anomaly, a deploy. */
export interface ChartMarker {
  readonly period: string
  readonly label: string
}

export interface ChartFrame {
  readonly padLeft: number
  readonly padRight: number
  readonly padTop: number
  readonly padBottom: number
  readonly height: number
}

export const DEFAULT_FRAME: ChartFrame = {
  padLeft: 58,
  padRight: 14,
  padTop: 12,
  padBottom: 30,
  height: 260,
}
