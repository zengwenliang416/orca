import { describe, expect, it } from 'vitest'
import {
  PET_PERCH_HOP_AIR,
  PET_PERCH_TURN_MS,
  PET_PERCH_WALK_SPEED_PX_PER_S,
  advancePetPerchWalk,
  petPerchGait,
  petPerchInitialWalk,
  petPerchMoving,
  petPerchShownFacing,
  type PetPerchGait,
  type PetPerchWalk
} from './pet-perch-walk'

const TRACK = 280
const neverStop = () => 0.99
const stroll: PetPerchGait = {
  speedPxPerS: PET_PERCH_WALK_SPEED_PX_PER_S,
  hopMs: 400,
  restMs: 400,
  stopChance: 0.5
}

function run(
  walk: PetPerchWalk,
  ms: number,
  {
    gait = stroll,
    random = neverStop,
    hops = false
  }: { gait?: PetPerchGait; random?: () => number; hops?: boolean } = {}
) {
  const stepMs = 16
  const seen: PetPerchWalk[] = []
  let current = walk
  for (let elapsed = 0; elapsed < ms; elapsed += stepMs) {
    current = advancePetPerchWalk(current, stepMs, TRACK, gait, random, hops)
    seen.push(current)
  }
  return { last: current, seen }
}

describe('advancePetPerchWalk', () => {
  it('walks to the far end facing the way it goes, at the gait speed', () => {
    const start = petPerchInitialWalk(0)
    expect(start).toMatchObject({ t: 0, facing: 'right', pause: 'rest' })
    const { last, seen } = run(start, 600 + 1000)
    expect(last.facing).toBe('right')
    expect(petPerchMoving(last)).toBe(true)
    const firstMove = seen.findIndex(petPerchMoving)
    const movedMs = (seen.length - firstMove) * 16
    expect(last.t * TRACK).toBeCloseTo((PET_PERCH_WALK_SPEED_PX_PER_S * movedMs) / 1000, -1)
  })

  it('stops at an end, turns round in place, then walks back facing the other way', () => {
    const atRightEnd: PetPerchWalk = {
      t: 0.99,
      facing: 'right',
      target: 1,
      pause: null,
      pauseLeftMs: 0,
      stop: null,
      strideMs: 0
    }
    const { seen } = run(atRightEnd, 4000)
    const phases = seen.map((w) => `${w.pause ?? 'walk'}:${w.facing}`)
    const order = phases.filter((p, i) => p !== phases[i - 1])
    expect(order.slice(0, 5)).toEqual([
      'walk:right',
      'rest:right',
      'turn:left',
      'settle:left',
      'walk:left'
    ])
    const turning = seen.filter((w) => w.pause === 'turn')
    expect(turning.every((w) => w.t === 1)).toBe(true)
    expect(turning.length * 16).toBeGreaterThanOrEqual(PET_PERCH_TURN_MS - 16)
    const resting = seen.filter((w) => w.pause === 'rest')
    expect(resting.length * 16).toBeGreaterThanOrEqual(stroll.restMs - 16)
    // Never reverses straight from walking: every walk toward the left starts after a turn.
    for (let i = 1; i < seen.length; i++) {
      if (petPerchMoving(seen[i]) && petPerchMoving(seen[i - 1])) {
        expect(seen[i].facing).toBe(seen[i - 1].facing)
      }
    }
  })

  it('neighbours start at facing ends and head toward each other', () => {
    expect(petPerchInitialWalk(0)).toMatchObject({ t: 0, facing: 'right' })
    expect(petPerchInitialWalk(1)).toMatchObject({ t: 1, facing: 'left' })
    const { last } = run(petPerchInitialWalk(1), 1200)
    expect(last.facing).toBe('left')
    expect(last.t).toBeLessThan(1)
  })

  it('may stop midway to look around, facing back for a moment, then walks on the same way', () => {
    const stopsToLook = (() => {
      const values = [0.1, 0.5, 0.1]
      let i = 0
      return () => values[i++ % values.length]
    })()
    const { seen } = run(petPerchInitialWalk(0), 8000, { random: stopsToLook })
    const looking = seen.filter((w) => w.pause === 'look')
    expect(looking.length).toBeGreaterThan(0)
    expect(looking[0].t).toBeGreaterThan(0.3)
    expect(looking[0].t).toBeLessThan(0.7)
    const shown = looking.map(petPerchShownFacing)
    expect(shown).toContain('left')
    expect(shown[0]).toBe('right')
    expect(shown.at(-1)).toBe('right')
    const after = seen[seen.indexOf(looking.at(-1)!) + 1]
    expect(after.facing).toBe('right')
    expect(petPerchMoving(after)).toBe(true)
  })

  it('never stops midway while running', () => {
    const { seen } = run(petPerchInitialWalk(0), 20_000, {
      gait: petPerchGait('running')!,
      random: () => 0
    })
    expect(seen.some((w) => w.pause === 'look' || w.pause === 'stretch' || w.pause === 'sit')).toBe(
      false
    )
  })

  it('hops along, landing in place between hops, at the same average speed', () => {
    const start: PetPerchWalk = { ...petPerchInitialWalk(0), pause: null, target: 1 }
    const { seen } = run(start, 4000, { hops: true })
    const moves = seen.map((w, i) => (i === 0 ? w.t - start.t : w.t - seen[i - 1].t))
    const landed = seen.filter(
      (w, i) => w.strideMs % stroll.hopMs >= stroll.hopMs * PET_PERCH_HOP_AIR + 16 && moves[i] === 0
    )
    expect(landed.length).toBeGreaterThan(10)
    expect(
      seen.filter(
        (w, i) =>
          w.strideMs % stroll.hopMs >= stroll.hopMs * PET_PERCH_HOP_AIR + 16 && moves[i] !== 0
      )
    ).toEqual([])
    const glide = run(start, 4000).last.t
    expect(Math.abs(seen.at(-1)!.t - glide) * TRACK).toBeLessThan(
      (stroll.speedPxPerS * stroll.hopMs) / 1000
    )
  })

  it('slows down into an end', () => {
    const near: PetPerchWalk = {
      ...petPerchInitialWalk(0),
      pause: null,
      target: 1,
      t: 1 - 10 / TRACK
    }
    const far: PetPerchWalk = { ...near, t: 0.2 }
    const stepNear = advancePetPerchWalk(near, 16, TRACK, stroll, neverStop, false).t - near.t
    const stepFar = advancePetPerchWalk(far, 16, TRACK, stroll, neverStop, false).t - far.t
    expect(stepNear).toBeLessThan(stepFar * 0.6)
  })

  it('does not move on a stretch with no room', () => {
    const walk = petPerchInitialWalk(0)
    expect(advancePetPerchWalk(walk, 1000, 0, stroll, neverStop, true)).toBe(walk)
  })
})

describe('petPerchGait', () => {
  it('runs faster than it strolls and strolls faster than it thinks', () => {
    const speed = (a: 'idle' | 'thinking' | 'running') => petPerchGait(a)?.speedPxPerS ?? 0
    expect(speed('running')).toBeGreaterThan(speed('idle'))
    expect(speed('idle')).toBeGreaterThan(speed('thinking'))
    expect(petPerchGait('waiting')).toBeNull()
  })
})
