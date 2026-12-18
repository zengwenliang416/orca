import { expect, it } from 'vitest'
import { transparentBottomRows, transparentTopRows } from './pet-foot-inset'

it('counts the transparent rows under the lowest drawn pixel', () => {
  const width = 3
  const height = 5
  const rgba = new Uint8ClampedArray(width * height * 4)
  rgba[(1 * width + 2) * 4 + 3] = 255
  expect(transparentBottomRows(rgba, width, height)).toBe(3)
  rgba[(4 * width + 0) * 4 + 3] = 4
  expect(transparentBottomRows(rgba, width, height)).toBe(3)
  rgba[(4 * width + 0) * 4 + 3] = 200
  expect(transparentBottomRows(rgba, width, height)).toBe(0)
  expect(transparentBottomRows(new Uint8ClampedArray(width * height * 4), width, height)).toBe(
    height
  )
})

it('counts the transparent rows above the highest drawn pixel', () => {
  const width = 3
  const height = 5
  const rgba = new Uint8ClampedArray(width * height * 4)
  expect(transparentTopRows(rgba, width, height)).toBe(height)
  rgba[(3 * width + 1) * 4 + 3] = 255
  expect(transparentTopRows(rgba, width, height)).toBe(3)
  rgba[(2 * width + 0) * 4 + 3] = 4
  expect(transparentTopRows(rgba, width, height)).toBe(3)
  rgba[(1 * width + 2) * 4 + 3] = 200
  expect(transparentTopRows(rgba, width, height)).toBe(1)
})
