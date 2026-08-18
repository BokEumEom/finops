import type { ReactNode } from 'react'

/**
 * A rule between groups of cards — the reference report's `sechead`.
 *
 * A long screen of equally-weighted cards reads as one undifferentiated list,
 * and the commitments page has three distinct questions on it. This says where
 * one ends without adding another box.
 */
export function SectionHead({ title, note }: { title: string; note?: ReactNode }) {
  return (
    <>
      <h2 className="sechead">
        <span className="sechead-bar" aria-hidden />
        {title}
      </h2>
      {note ? <p className="sechead-note">{note}</p> : null}
    </>
  )
}
