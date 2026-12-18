import { expect, it } from 'vitest'
import { petVisibleFit } from './pet-visible-fit'

it('draws pets of very different sizes and padding at the same opaque height, keeping their proportions', () => {
  const target = 60
  const tinyPixelPet = petVisibleFit(
    { width: 320, height: 180 },
    { top: 0.15, bottom: 0.03, left: 0.33, right: 0.31 },
    target
  )
  const bigPortrait = petVisibleFit(
    { width: 252, height: 320 },
    { top: 0.1, bottom: 0.1, left: 0.08, right: 0.08 },
    target
  )
  const mostlyEmpty = petVisibleFit(
    { width: 1000, height: 1000 },
    { top: 0.4, bottom: 0.45, left: 0.45, right: 0.44 },
    target
  )
  for (const fit of [tinyPixelPet, bigPortrait, mostlyEmpty]) {
    expect(fit.box.height).toBeCloseTo(target)
    // The box is the drawn size less the margins hung outside it.
    expect(fit.drawn.height - fit.crop.top - fit.crop.bottom).toBeCloseTo(fit.box.height)
    expect(fit.drawn.width - fit.crop.left - fit.crop.right).toBeCloseTo(fit.box.width)
  }
  expect(bigPortrait.box.width / bigPortrait.box.height).toBeCloseTo((252 * 0.84) / (320 * 0.8))
  expect(mostlyEmpty.box.width / mostlyEmpty.box.height).toBeCloseTo((1000 * 0.11) / (1000 * 0.15))
})

it('holds a very wide drawing to twice the target width', () => {
  const banner = petVisibleFit(
    { width: 900, height: 100 },
    { top: 0, bottom: 0, left: 0, right: 0 },
    60
  )
  expect(banner.box.width).toBeCloseTo(120)
  expect(banner.box.height).toBeLessThan(60)
})
