import { STATUS_COLORS, type StatusLevel } from '@/lib/colors'

const STATUS_LABELS: Record<StatusLevel, string> = {
  good: 'On track',
  warning: 'Watch',
  serious: 'At risk',
  critical: 'Over',
}

/**
 * A single ratio with severity.
 *
 * The status colour never carries the meaning alone — a text label ships beside
 * it every time, because two of the four status steps sit below 3:1 on the light
 * surface by design.
 */
export function Meter({
  ratio,
  status,
  label,
  statusLabel,
}: {
  ratio: number
  status: StatusLevel
  label?: string
  statusLabel?: string
}) {
  const clamped = Math.max(0, Math.min(1, ratio))

  return (
    <div>
      <div
        className="meter-track"
        style={{ background: `color-mix(in oklab, ${STATUS_COLORS[status]} 16%, var(--surface))` }}
        role="meter" aria-valuenow={Math.round(ratio * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? 'Utilization'}>
        <div className="meter-fill" style={{ width: `${clamped * 100}%`, background: STATUS_COLORS[status] }} />
      </div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          marginTop: 7,
          fontSize: 11.5,
          color: 'var(--ink-2)',
        }}
      >
        <span
          className="badge-dot"
          style={{ background: STATUS_COLORS[status], borderRadius: '50%', width: 6, height: 6, display: 'inline-block' }}
          aria-hidden
        />
        {statusLabel ?? STATUS_LABELS[status]}
      </div>
    </div>
  )
}
