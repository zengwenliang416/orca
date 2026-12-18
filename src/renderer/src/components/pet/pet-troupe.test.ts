import { describe, expect, it } from 'vitest'
import {
  PET_PERCH_HOP_AIR,
  PET_PERCH_MEET_MS,
  PET_PERCH_TURN_MS,
  PET_PERCH_WALK_SPEED_PX_PER_S,
  petPerchGait,
  petPerchShownFacing,
  type PetPerchGait
} from './pet-perch-walk'
import {
  PET_TROUPE_GAP_PX,
  advancePetTroupe,
  petTroupeHasRoom,
  petTroupeMoving,
  type PetTroupeEdge,
  type PetTroupeMember,
  type PetTroupeSpec
} from './pet-troupe'
import { placePetTroupe } from './pet-troupe-placement'

const EDGE: PetTroupeEdge = { left: 100, width: 400 }
const STEP_MS = 16
const neverStop = () => 0.99
const stroll: PetPerchGait = {
  speedPxPerS: PET_PERCH_WALK_SPEED_PX_PER_S,
  hopMs: 400,
  restMs: 400,
  stopChance: 0.5
}

function spec(key: string, overrides: Partial<PetTroupeSpec> = {}): PetTroupeSpec {
  return { key, width: 40, reach: 0, gait: stroll, busy: 0, hops: false, ...overrides }
}

function member(
  key: string,
  x: number,
  facing: 'left' | 'right',
  overrides: Partial<PetTroupeMember> = {}
): PetTroupeMember {
  return {
    ...spec(key),
    x,
    facing,
    pause: null,
    pauseLeftMs: 0,
    stop: null,
    strideMs: 0,
    ...overrides
  }
}

function simulate(
  start: PetTroupeMember[],
  ms: number,
  { random = neverStop, edge = EDGE }: { random?: () => number; edge?: PetTroupeEdge } = {}
) {
  const frames: PetTroupeMember[][] = []
  let current = start
  for (let elapsed = 0; elapsed < ms; elapsed += STEP_MS) {
    current = advancePetTroupe(current, STEP_MS, edge, random)
    frames.push(current)
  }
  return frames
}

const track = (frames: PetTroupeMember[][], key: string) =>
  frames.map((f) => f.find((m) => m.key === key)!)

function phases(walk: PetTroupeMember[]): string[] {
  const labels = walk.map((m) => `${m.pause ?? 'walk'}:${m.facing}`)
  return labels.filter((label, i) => label !== labels[i - 1])
}

describe('one pet on the edge', () => {
  const max = EDGE.left + EDGE.width - 40

  it('walks at the gait speed facing the way it goes', () => {
    const frames = track(simulate([member('a', 150, 'right')], 1000), 'a')
    expect(frames.every((m) => m.facing === 'right' && petTroupeMoving(m))).toBe(true)
    expect(frames.at(-1)!.x - 150).toBeCloseTo(PET_PERCH_WALK_SPEED_PX_PER_S, -1)
  })

  it('slows into an end, rests, turns in place, settles, then walks back the other way', () => {
    const frames = track(simulate([member('a', max - 30, 'right')], 4000), 'a')
    expect(phases(frames).slice(0, 5)).toEqual([
      'walk:right',
      'rest:right',
      'turn:left',
      'settle:left',
      'walk:left'
    ])
    const turning = frames.filter((m) => m.pause === 'turn')
    expect(turning.every((m) => m.x === max)).toBe(true)
    expect(turning.length * STEP_MS).toBeGreaterThanOrEqual(PET_PERCH_TURN_MS - STEP_MS)
    expect(frames.filter((m) => m.pause === 'rest').length * STEP_MS).toBeGreaterThanOrEqual(
      stroll.restMs - STEP_MS
    )
    const steps = frames.slice(1).map((m, i) => Math.abs(m.x - frames[i].x))
    const lastStep = steps[frames.findIndex((m) => m.pause === 'rest') - 1]
    expect(lastStep).toBeLessThan(steps[0])
    for (let i = 1; i < frames.length; i++) {
      if (petTroupeMoving(frames[i]) && petTroupeMoving(frames[i - 1])) {
        expect(frames[i].facing).toBe(frames[i - 1].facing)
      }
    }
  })

  it('may stop midway to look around, facing back for a moment, then walks on the same way', () => {
    const values = [0.1, 0.5, 0.1]
    let i = 0
    const stopsToLook = () => values[i++ % values.length]
    const start = member('a', EDGE.left, 'right', { pause: 'settle', pauseLeftMs: 1 })
    const frames = track(simulate([start], 12_000, { random: stopsToLook }), 'a')
    const looking = frames.filter((m) => m.pause === 'look')
    expect(looking.length).toBeGreaterThan(0)
    const shown = looking.map(petPerchShownFacing)
    expect(shown).toContain('left')
    expect(shown[0]).toBe('right')
    expect(shown.at(-1)).toBe('right')
    const after = frames[frames.indexOf(looking.at(-1)!) + 1]
    expect(after.facing).toBe('right')
    expect(petTroupeMoving(after)).toBe(true)
  })

  it('never stops midway while running', () => {
    const runner = member('a', 150, 'right', { gait: petPerchGait('running') })
    const frames = track(simulate([runner], 20_000, { random: () => 0 }), 'a')
    expect(
      frames.some((m) => m.pause === 'look' || m.pause === 'stretch' || m.pause === 'sit')
    ).toBe(false)
  })

  it('hops along, landing in place between hops', () => {
    const hopper = member('a', 150, 'right', { hops: true })
    const frames = track(simulate([hopper], 3000), 'a')
    const landedMoves = frames.filter((m, i) => {
      const previous = i === 0 ? hopper : frames[i - 1]
      const landed = previous.strideMs % stroll.hopMs >= stroll.hopMs * PET_PERCH_HOP_AIR
      return landed && m.x !== previous.x
    })
    expect(landedMoves).toEqual([])
    const glide = track(simulate([member('a', 150, 'right')], 3000), 'a').at(-1)!.x
    expect(Math.abs(frames.at(-1)!.x - glide)).toBeLessThan(
      (stroll.speedPxPerS * stroll.hopMs) / 1000
    )
  })
})

describe('pets meeting on the edge', () => {
  it('stop short of each other, and after about half a second the less busy one turns to make way', () => {
    const idle = member('idle', 200, 'right')
    const busy = member('busy', 320, 'left', { busy: 2 })
    const frames = simulate([idle, busy], 5000)
    for (const frame of frames) {
      const [a, b] = frame
      expect(b.x - (a.x + a.width)).toBeGreaterThanOrEqual(PET_TROUPE_GAP_PX - 1e-9)
    }
    const idleWalk = track(frames, 'idle')
    const busyWalk = track(frames, 'busy')
    const metAt = idleWalk.findIndex((m) => m.pause === 'meet')
    expect(metAt).toBeGreaterThan(0)
    const turnedAt = idleWalk.findIndex((m) => m.pause === 'turn')
    expect((turnedAt - metAt) * STEP_MS).toBeGreaterThanOrEqual(PET_PERCH_MEET_MS - STEP_MS)
    expect(idleWalk[turnedAt].facing).toBe('left')
    expect(busyWalk.some((m) => m.pause === 'turn')).toBe(false)
    expect(busyWalk.at(-1)!.facing).toBe('left')
    expect(busyWalk.at(-1)!.x).toBeLessThan(busyWalk[metAt].x - 10)
  })

  it('turns back rather than trailing a slower pet walking the same way', () => {
    const runner = member('runner', 150, 'right', { gait: petPerchGait('running'), busy: 2 })
    const thinker = member('thinker', 230, 'right', { gait: petPerchGait('thinking'), busy: 1 })
    const walk = track(simulate([runner, thinker], 4000), 'runner')
    expect(walk.some((m) => m.pause === 'meet')).toBe(true)
    expect(walk.some((m) => m.pause === 'turn' && m.facing === 'left')).toBe(true)
  })

  it('walks away from a pet that stands in its way instead of passing through it', () => {
    const walker = member('walker', 200, 'right')
    const stander = member('stander', 300, 'left', { gait: null })
    const frames = simulate([walker, stander], 6000)
    const walk = track(frames, 'walker')
    expect(walk.every((m) => m.x + m.width + PET_TROUPE_GAP_PX <= 300 + 1e-9)).toBe(true)
    expect(walk.some((m) => m.pause === 'turn' && m.facing === 'left')).toBe(true)
  })

  it('keeps every footprint, labels included, apart and on the edge over a long wander', () => {
    let seed = 7
    const random = () => {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }
    const specs = [
      spec('a', { reach: 12 }),
      spec('b', { busy: 1, gait: petPerchGait('thinking'), reach: 6 }),
      spec('c', { busy: 2, gait: petPerchGait('running'), hops: true })
    ]
    const start = placePetTroupe(new Map(), specs, EDGE, random)
    for (const frame of simulate(start, 60_000, { random })) {
      const sorted = [...frame].sort((p, q) => p.x - q.x)
      for (const m of sorted) {
        expect(m.x - m.reach).toBeGreaterThanOrEqual(EDGE.left - 1e-9)
        expect(m.x + m.width + m.reach).toBeLessThanOrEqual(EDGE.left + EDGE.width + 1e-9)
      }
      for (let i = 1; i < sorted.length; i++) {
        const gap =
          sorted[i].x -
          sorted[i].reach -
          (sorted[i - 1].x + sorted[i - 1].width + sorted[i - 1].reach)
        expect(gap).toBeGreaterThanOrEqual(PET_TROUPE_GAP_PX - 1e-6)
      }
    }
  })
})

describe('placing the troupe', () => {
  it('keeps pets where they stand when another arrives, and puts the newcomer in the widest free stretch', () => {
    const first = placePetTroupe(new Map(), [spec('a')], EDGE, () => 0.2)
    const kept = new Map(first.map((m) => [m.key, { ...m, x: 120 }]))
    const second = placePetTroupe(kept, [spec('a'), spec('b')], EDGE, () => 0.2)
    expect(second.find((m) => m.key === 'a')!.x).toBe(120)
    const b = second.find((m) => m.key === 'b')!
    expect(b.x).toBeGreaterThan(300)
  })

  it('staggers how newcomers set off', () => {
    let n = 0
    const random = () => [0.1, 0.2, 0.3, 0.8][n++ % 4]
    const troupe = placePetTroupe(new Map(), [spec('a'), spec('b')], EDGE, random)
    expect(new Set(troupe.map((m) => m.pauseLeftMs)).size).toBe(2)
  })

  it('stands everyone in place, evenly spread, when the edge has no room to walk', () => {
    const narrow = { left: 0, width: 150 }
    const specs = [spec('a'), spec('b'), spec('c')]
    expect(petTroupeHasRoom(specs, narrow)).toBe(false)
    const troupe = placePetTroupe(new Map(), specs, narrow, Math.random)
    expect(troupe.map((m) => m.x)).toEqual([7.5, 55, 102.5])
    const later = advancePetTroupe(troupe, 1000, narrow, Math.random)
    expect(later.map((m) => m.x)).toEqual(troupe.map((m) => m.x))
    expect(later.some(petTroupeMoving)).toBe(false)
  })
})
