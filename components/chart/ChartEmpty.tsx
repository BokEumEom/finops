/**
 * The placeholder a chart draws when it has nothing to draw.
 *
 * Reserves the chart's exact height so an empty period does not collapse the
 * page and make the surrounding cards jump when a filter changes.
 */
export function ChartEmpty({ height, message }: { height: number; message: string }) {
  return (
    <div
      style={{
        height,
        display: 'grid',
        placeItems: 'center',
        color: 'var(--ink-muted)',
        fontSize: 13,
        border: '1px dashed var(--border)',
        borderRadius: 'var(--radius-sm)',
      }}
    >
      {message}
    </div>
  )
}
