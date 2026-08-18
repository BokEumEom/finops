import type { SeriesDef } from './types'

/**
 * A legend is present whenever there are two or more series — colour alone never
 * carries identity. A single series gets none: the card title already names it,
 * and a one-swatch box is just restated chrome.
 */
export function Legend({ series }: { series: readonly SeriesDef[] }) {
  if (series.length < 2) return null

  return (
    <ul className="legend" style={{ listStyle: 'none', margin: 0, padding: '14px 0 0' }}>
      {series.map((s) => (
        <li key={s.key} className="legend-item">
          <span className="swatch" style={{ background: s.color }} aria-hidden />
          {s.key}
        </li>
      ))}
    </ul>
  )
}
