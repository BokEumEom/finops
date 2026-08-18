/**
 * Estimate how wide a string renders, without measuring it.
 *
 * SVG text cannot be measured before it is in the document, and laying out a
 * chart twice to find out is worse than an approximation that is right to within
 * a character. This is only ever used to decide whether two labels would
 * collide, where being a few pixels pessimistic costs nothing.
 *
 * Hangul syllables are full-width — a Korean label is nearly twice the width of
 * a Latin one at the same size, which is exactly the case a Latin-only estimate
 * gets wrong and the case this codebase hits every day.
 */
const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/
const NARROW = /[.,'’ ·:]/

export function estimateTextWidth(text: string, fontSize: number): number {
  let width = 0
  for (const character of String(text)) {
    width += HANGUL.test(character)
      ? fontSize
      : NARROW.test(character)
        ? fontSize * 0.3
        : fontSize * 0.56
  }
  return width
}

/**
 * Draw one label every `n` slots, where `n` is the fewest that avoids collision.
 *
 * Returning a stride rather than dropping labels arbitrarily keeps the spacing
 * even, so the reader can tell the labels are sampled rather than missing.
 */
export function labelStride(labels: readonly string[], slotWidth: number, fontSize: number): number {
  if (labels.length === 0 || slotWidth <= 0) return 1
  const widest = Math.max(...labels.map((label) => estimateTextWidth(label, fontSize)))
  return Math.max(1, Math.ceil((widest + LABEL_GAP) / slotWidth))
}

/** Breathing room between two adjacent labels, in px. */
const LABEL_GAP = 10

/**
 * Which slots get a label, counted from the *right*.
 *
 * Counting from the left and then force-drawing the last one — which is what
 * this did, and what the reference report does — puts two labels in adjacent
 * slots whenever the count is not a multiple of the stride. "$197 $175" ran
 * together at the end of every 30-day view.
 *
 * From the right, the last slot is always on the grid, so it is labelled
 * without an exception and nothing collides. The first slot may go unlabelled,
 * which is the cheaper loss: the newest bucket is the one being read.
 */
export function labelsAt(count: number, stride: number): (index: number) => boolean {
  const step = Math.max(1, stride)
  return (index) => (count - 1 - index) % step === 0
}
