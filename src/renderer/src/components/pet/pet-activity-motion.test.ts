import { expect, it } from 'vitest'
import { PET_TURN_MIN_WIDTH, petTurnKeyframes } from './pet-activity-motion'
import { PET_PERCH_TURN_MS } from './pet-perch-walk'

function scales(frames: Keyframe[]): { x: number; y: number; offset: number }[] {
  return frames.map((frame) => {
    const transform = String(frame.transform)
    return {
      x: Number(/scaleX\(([-\d.]+)\)/.exec(transform)?.[1]),
      y: Number(/scaleY\(([-\d.]+)\)/.exec(transform)?.[1]),
      offset: Number(frame.offset)
    }
  })
}

it('turns in about a third of a second, never narrower than the floor, dipping slightly at the middle', () => {
  expect(PET_PERCH_TURN_MS).toBeGreaterThanOrEqual(280)
  expect(PET_PERCH_TURN_MS).toBeLessThanOrEqual(350)
  for (const toMirrored of [true, false]) {
    const steps = scales(petTurnKeyframes(toMirrored))
    expect(steps[0].x).toBe(toMirrored ? 1 : -1)
    expect(steps.at(-1)!.x).toBe(toMirrored ? -1 : 1)
    expect(Math.min(...steps.map((s) => Math.abs(s.x)))).toBeGreaterThanOrEqual(PET_TURN_MIN_WIDTH)
    // One sign change, between two narrow frames close together in time.
    const flip = steps.findIndex((s, i) => i > 0 && Math.sign(s.x) !== Math.sign(steps[i - 1].x))
    expect(steps.slice(flip).every((s) => Math.sign(s.x) === Math.sign(steps.at(-1)!.x))).toBe(true)
    expect(steps[flip].offset - steps[flip - 1].offset).toBeLessThanOrEqual(0.1 + 1e-9)
    const dip = Math.min(...steps.map((s) => s.y))
    expect(dip).toBeGreaterThanOrEqual(0.95)
    expect(dip).toBeLessThanOrEqual(0.97)
  }
})
