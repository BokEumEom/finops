import { describe, expect, it } from 'vitest'
import { estimateTextWidth, labelStride, labelsAt } from './chart-text'

describe('estimateTextWidth', () => {
  it('counts Hangul as full-width', () => {
    // A Latin-only estimate is the failure case this exists for: "2026년 7월"
    // is nearly twice the width of "Jul 2026" at the same size, and treating
    // them alike is what let month labels run together.
    expect(estimateTextWidth('2026년 7월', 11)).toBeGreaterThan(
      estimateTextWidth('Jul 2026', 11),
    )
  })

  it('scales with font size', () => {
    expect(estimateTextWidth('$7,500', 22)).toBeCloseTo(estimateTextWidth('$7,500', 11) * 2)
  })
})

describe('labelStride', () => {
  it('draws every label when they fit', () => {
    expect(labelStride(['$7,500', '$5,000'], 200, 11.5)).toBe(1)
  })

  it('skips enough to stop a collision', () => {
    // Six-figure labels in a 20px slot cannot all be drawn. Returning a stride
    // rather than dropping arbitrary labels keeps the spacing even, so a reader
    // can see the labels are sampled rather than missing.
    expect(labelStride(['$100,000'], 20, 11.5)).toBeGreaterThan(1)
  })

  it('never returns zero for an empty or degenerate axis', () => {
    // A zero stride makes `i % stride` throw off a NaN and blanks the axis.
    expect(labelStride([], 100, 11)).toBe(1)
    expect(labelStride(['$1'], 0, 11)).toBe(1)
  })
})

describe('labelsAt', () => {
  it('always labels the last slot', () => {
    const show = labelsAt(30, 2)
    expect(show(29)).toBe(true)
  })

  it('never puts two labels in adjacent slots', () => {
    // Counting from the left and force-drawing the last one collided whenever
    // the count was not a multiple of the stride: "$197 $175" ran together at
    // the end of every 30-day view.
    for (const [count, stride] of [
      [30, 2],
      [19, 3],
      [7, 4],
    ] as const) {
      const show = labelsAt(count, stride)
      const drawn = Array.from({ length: count }, (_, i) => i).filter(show)
      const gaps = drawn.slice(1).map((value, i) => value - (drawn[i] as number))
      expect(gaps.every((gap) => gap >= stride), `count=${count} stride=${stride}`).toBe(true)
    }
  })

  it('labels everything at stride one', () => {
    expect([0, 1, 2, 3].filter(labelsAt(4, 1))).toEqual([0, 1, 2, 3])
  })
})
