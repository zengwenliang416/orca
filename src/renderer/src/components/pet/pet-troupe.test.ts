import { describe, expect, it } from 'vitest'
import {
  PET_PERCH_ACTION_KINDS,
  PET_PERCH_HOP_AIR,
  PET_PERCH_MEET_MS,
  PET_PERCH_TURN_MS,
  petPerchGait,
  petPerchHopMs,
  petPerchShownFacing,
  type PetPerchGait
} from './pet-perch-walk'
import {
  PET_TROUPE_EASE_MS,
  PET_TROUPE_GAP_PX,
  advancePetTroupe,
  petTroupeHasRoom,
  petTroupeObstacleSpecs,
  petTroupeMoving,
  type PetTroupeEdge,
  type PetTroupeMember,
  type PetTroupeSpec
} from './pet-troupe'
import { placePetTroupe } from './pet-troupe-placement'

const EDGE: PetTroupeEdge = { left: 100, width: 400 }
const WIDE: PetTroupeEdge = { left: 0, width: 4000 }
const STEP_MS = 16
const idle = petPerchGait('idle')!
const thinking = petPerchGait('thinking')!
const running = petPerchGait('running')!

function seeded(seed = 7): () => number {
  let state = seed
  return () => {
    state = (state * 16807) % 2147483647
    return state / 2147483647
  }
}

function spec(key: string, overrides: Partial<PetTroupeSpec> = {}): PetTroupeSpec {
  return { key, width: 40, reach: 0, gait: idle, busy: 0, hops: false, ...overrides }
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
    leg: { leftPx: 1000, speedPxPerS: 25 },
    cycleEndsAtMs: null,
    strideMs: 0,
    ageMs: 0,
    calmMs: 0,
    nextActionAtMs: Infinity,
    restLeftMs: 0,
    ...overrides
  }
}

function simulate(
  start: PetTroupeMember[],
  ms: number,
  { random = seeded(), edge = EDGE }: { random?: () => number; edge?: PetTroupeEdge } = {}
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

const ACTION_PAUSES = new Set<string>(PET_PERCH_ACTION_KINDS)
const acting = (m: PetTroupeMember) => m.pause !== null && ACTION_PAUSES.has(m.pause)

function phases(walk: PetTroupeMember[]): string[] {
  const labels = walk.map((m) => `${petTroupeMoving(m) ? 'walk' : m.pause}:${m.facing}`)
  return labels.filter((label, i) => label !== labels[i - 1])
}

/** One pet's walks (distance and duration) and stops (duration) over a simulation, without the cut-off ends. */
function rhythm(walk: PetTroupeMember[]) {
  const walks: { px: number; ms: number }[] = []
  const stops: number[] = []
  let runStart = 0
  for (let i = 1; i <= walk.length; i++) {
    if (i < walk.length && petTroupeMoving(walk[i]) === petTroupeMoving(walk[runStart])) {
      continue
    }
    const ms = (i - runStart) * STEP_MS
    if (petTroupeMoving(walk[runStart])) {
      walks.push({ px: Math.abs(walk[i - 1].x - walk[runStart].x), ms })
    } else {
      stops.push(ms)
    }
    runStart = i
  }
  return { walks: walks.slice(1, -1), stops: stops.slice(1, -1) }
}

function calmPet(gait: PetPerchGait): PetTroupeMember {
  return member('a', 2000, 'right', { gait, pause: 'rest', pauseLeftMs: 100, leg: null })
}

describe('the rhythm of one pet', () => {
  it('idles mostly still: 50–120 px strolls at 22–28 px/s, at least 4 s between, every 10–20 s', () => {
    const walk = track(simulate([calmPet(idle)], 10 * 60_000, { edge: WIDE }), 'a')
    const { walks, stops } = rhythm(walk)
    expect(walks.length).toBeGreaterThan(20)
    for (const w of walks) {
      expect(w.px).toBeGreaterThanOrEqual(50 - 1)
      expect(w.px).toBeLessThanOrEqual(120 + 1)
      // The average speed, slowed a little into the stop.
      expect(w.px / (w.ms / 1000)).toBeLessThanOrEqual(28 + 1)
      expect(w.px / (w.ms / 1000)).toBeGreaterThanOrEqual(22 * 0.8)
    }
    for (const stop of stops) {
      expect(stop).toBeGreaterThanOrEqual(4000)
      expect(stop).toBeLessThanOrEqual(20_000)
    }
    const still = walk.filter((m) => !petTroupeMoving(m)).length / walk.length
    expect(still).toBeGreaterThanOrEqual(0.75)
    expect(still).toBeLessThanOrEqual(0.9)
  })

  it('naps through some rests once idle for 30 s, never before', () => {
    const walk = track(simulate([calmPet(idle)], 5 * 60_000, { edge: WIDE }), 'a')
    const naps = walk.filter((m) => m.pause === 'nap')
    expect(naps.length).toBeGreaterThan(0)
    expect(Math.min(...naps.map((m) => m.calmMs))).toBeGreaterThanOrEqual(30_000)
  })

  it('takes a couple of slow steps while thinking, then 3–5 s still', () => {
    const walk = track(simulate([calmPet(thinking)], 5 * 60_000, { edge: WIDE }), 'a')
    const { walks, stops } = rhythm(walk)
    expect(walks.length).toBeGreaterThan(20)
    for (const w of walks) {
      expect(w.px).toBeGreaterThanOrEqual(15 - 1)
      expect(w.px).toBeLessThanOrEqual(40 + 1)
      expect(w.px / (w.ms / 1000)).toBeLessThanOrEqual(22 + 1)
    }
    for (const stop of stops) {
      expect(stop).toBeGreaterThanOrEqual(3000)
      expect(stop).toBeLessThanOrEqual(5000 + PET_PERCH_TURN_MS + 200)
    }
  })

  it('trots for 1–2 s at 45–80 px/s while acting, with 0.6–2 s breathers and no random actions', () => {
    const walk = track(simulate([calmPet(running)], 3 * 60_000, { edge: WIDE }), 'a')
    const { walks, stops } = rhythm(walk)
    expect(walks.length).toBeGreaterThan(20)
    for (const w of walks) {
      expect(w.ms).toBeGreaterThanOrEqual(1000 - 2 * STEP_MS)
      expect(w.ms).toBeLessThanOrEqual(2000 * 1.6)
      expect(w.px / (w.ms / 1000)).toBeLessThanOrEqual(80 + 1)
      expect(w.px / (w.ms / 1000)).toBeGreaterThanOrEqual(45 * 0.6)
    }
    for (const stop of stops) {
      expect(stop).toBeGreaterThanOrEqual(600)
      expect(stop).toBeLessThanOrEqual(2000 + PET_PERCH_TURN_MS + 200)
    }
    expect(walk.some(acting)).toBe(false)
  })

  it('turns at an end: rest, turn in place, settle, then walk the other way', () => {
    const max = EDGE.left + EDGE.width - 40
    const start = member('a', max - 30, 'right', { leg: { leftPx: 200, speedPxPerS: 25 } })
    const walk = track(simulate([start], 30_000), 'a')
    const order = phases(walk)
    const turnAt = order.indexOf('turn:left')
    expect(order.slice(turnAt - 1, turnAt + 3)).toEqual([
      'rest:right',
      'turn:left',
      'settle:left',
      'walk:left'
    ])
    expect(walk.filter((m) => m.pause === 'turn').every((m) => m.x === max)).toBe(true)
    for (let i = 1; i < walk.length; i++) {
      if (petTroupeMoving(walk[i]) && petTroupeMoving(walk[i - 1])) {
        expect(walk[i].facing).toBe(walk[i - 1].facing)
      }
    }
  })

  it('eases out over the last quarter second into an end and eases in when it sets off again', () => {
    const max = EDGE.left + EDGE.width - 40
    const start = member('a', max - 60, 'right', { leg: { leftPx: 200, speedPxPerS: 25 } })
    const walk = track(simulate([start], 20_000), 'a')
    const speeds = walk.slice(1).map((m, i) => Math.abs(m.x - walk[i].x) / STEP_MS)
    const restAt = walk.findIndex((m) => m.pause === 'rest')
    const easeSteps = Math.round(PET_TROUPE_EASE_MS / STEP_MS)
    const into = speeds.slice(restAt - easeSteps, restAt - 1)
    for (let i = 1; i < into.length; i++) {
      expect(into[i]).toBeLessThanOrEqual(into[i - 1] + 1e-9)
    }
    expect(into.at(-1)!).toBeLessThan(into[0] * 0.6)
    const setOff = walk.findIndex((m, i) => i > restAt && petTroupeMoving(m))
    const out = speeds.slice(setOff, setOff + easeSteps - 1)
    for (let i = 1; i < out.length; i++) {
      expect(out[i]).toBeGreaterThanOrEqual(out[i - 1] - 1e-9)
    }
    expect(out[0]).toBeLessThan(out.at(-1)! * 0.6)
  })

  it('hops along, landing in place between hops', () => {
    const hopper = member('a', 150, 'right', { hops: true })
    const walk = track(simulate([hopper], 3000), 'a')
    const hopMs = petPerchHopMs(25)
    const landedMoves = walk.filter((m, i) => {
      const previous = i === 0 ? hopper : walk[i - 1]
      return previous.strideMs % hopMs >= hopMs * PET_PERCH_HOP_AIR && m.x !== previous.x
    })
    expect(landedMoves).toEqual([])
  })
})

describe('random actions', () => {
  it('come 12–30 s apart for each pet, one pet at a time, and a look faces back for a moment', () => {
    const random = seeded(11)
    const start = placePetTroupe(
      new Map(),
      [spec('a'), spec('b', { gait: thinking }), spec('c')],
      WIDE,
      random
    )
    const frames = simulate(start, 10 * 60_000, { random, edge: WIDE })
    expect(frames.every((f) => f.filter(acting).length <= 1)).toBe(true)
    for (const key of ['a', 'b', 'c']) {
      const walk = track(frames, key)
      const starts = walk.flatMap((m, i) =>
        acting(m) && (i === 0 || !acting(walk[i - 1])) ? [i * STEP_MS] : []
      )
      expect(starts.length).toBeGreaterThan(3)
      for (let i = 1; i < starts.length; i++) {
        expect(starts[i] - starts[i - 1]).toBeGreaterThanOrEqual(12_000)
      }
    }
    const looks = frames.flat().filter((m) => m.pause === 'look')
    expect(new Set(looks.map((m) => petPerchShownFacing(m) === m.facing))).toEqual(
      new Set([true, false])
    )
  })
})

describe('pets meeting on the edge', () => {
  it('stop short of each other, and after about half a second the less busy one turns to make way', () => {
    const calm = member('calm', 200, 'right')
    const busy = member('busy', 320, 'left', { busy: 2 })
    const frames = simulate([calm, busy], 5000)
    for (const [a, b] of frames) {
      expect(b.x - (a.x + a.width)).toBeGreaterThanOrEqual(PET_TROUPE_GAP_PX - 1e-9)
    }
    const calmWalk = track(frames, 'calm')
    const busyWalk = track(frames, 'busy')
    const metAt = calmWalk.findIndex((m) => m.pause === 'meet')
    expect(metAt).toBeGreaterThan(0)
    const turnedAt = calmWalk.findIndex((m) => m.pause === 'turn')
    expect((turnedAt - metAt) * STEP_MS).toBeGreaterThanOrEqual(PET_PERCH_MEET_MS - STEP_MS)
    expect(calmWalk[turnedAt].facing).toBe('left')
    expect(busyWalk.slice(0, turnedAt + 1).some((m) => m.pause === 'turn')).toBe(false)
  })

  it('turns back rather than trailing a slower pet walking the same way', () => {
    const fast = member('fast', 150, 'right', { leg: { leftPx: 1000, speedPxPerS: 70 }, busy: 2 })
    const slow = member('slow', 230, 'right', { leg: { leftPx: 1000, speedPxPerS: 14 }, busy: 1 })
    const walk = track(simulate([fast, slow], 4000), 'fast')
    expect(walk.some((m) => m.pause === 'meet')).toBe(true)
    expect(walk.some((m) => m.pause === 'turn' && m.facing === 'left')).toBe(true)
  })

  it('walks away from a pet that stands in its way instead of passing through it', () => {
    const walker = member('walker', 200, 'right')
    const stander = member('stander', 300, 'left', { gait: null, leg: null })
    const walk = track(simulate([walker, stander], 6000), 'walker')
    expect(walk.every((m) => m.x + m.width + PET_TROUPE_GAP_PX <= 300 + 1e-9)).toBe(true)
    expect(walk.some((m) => m.pause === 'turn' && m.facing === 'left')).toBe(true)
  })

  it('keeps every footprint, badges included, apart and on the edge over a long wander', () => {
    const random = seeded(3)
    const specs = [
      spec('a', { reach: 12 }),
      spec('b', { busy: 1, gait: thinking, reach: 6 }),
      spec('c', { busy: 2, gait: running, hops: true })
    ]
    const start = placePetTroupe(new Map(), specs, EDGE, random)
    for (const frame of simulate(start, 3 * 60_000, { random })) {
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
    expect(second.find((m) => m.key === 'b')!.x).toBeGreaterThan(300)
  })

  it('staggers how newcomers set off and when they first act', () => {
    const troupe = placePetTroupe(new Map(), [spec('a'), spec('b'), spec('c')], EDGE, seeded(5))
    expect(new Set(troupe.map((m) => Math.round(m.pauseLeftMs))).size).toBe(3)
    expect(new Set(troupe.map((m) => Math.round(m.nextActionAtMs))).size).toBe(3)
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

describe('things floating over the edge', () => {
  const pill = { left: 260, right: 360 }
  const footprintOverlapsPill = (m: PetTroupeMember) =>
    m.x - m.reach < pill.right + PET_TROUPE_GAP_PX - 1e-6 &&
    m.x + m.width + m.reach > pill.left - PET_TROUPE_GAP_PX + 1e-6

  it('are never walked into or stood on, and a pet reaching one turns back', () => {
    const random = seeded(9)
    const specs = [
      spec('a'),
      spec('b', { gait: running, busy: 2 }),
      ...petTroupeObstacleSpecs([pill])
    ]
    const start = placePetTroupe(new Map(), specs, EDGE, random)
    expect(start.find((m) => m.key === 'obstacle:0')!.x).toBe(pill.left)
    const frames = simulate(start, 3 * 60_000, { random })
    for (const frame of frames) {
      for (const m of frame.filter((p) => p.fixedX === undefined)) {
        expect(footprintOverlapsPill(m)).toBe(false)
      }
      expect(frame.find((m) => m.key === 'obstacle:0')!.x).toBe(pill.left)
    }
    const runner = track(frames, 'b')
    const atPill = (m: PetTroupeMember) =>
      Math.abs(m.x + m.width + PET_TROUPE_GAP_PX - pill.left) < 1 ||
      Math.abs(m.x - PET_TROUPE_GAP_PX - pill.right) < 1
    const metPill = runner.findIndex((m) => m.pause === 'meet' && atPill(m))
    expect(metPill).toBeGreaterThan(0)
    expect(runner.slice(metPill).some((m) => m.pause === 'turn')).toBe(true)
  })

  it('moves a pet standing where a pill appears to the nearer side', () => {
    const standing = member('a', 290, 'right')
    const placed = placePetTroupe(
      new Map([['a', standing]]),
      [spec('a'), ...petTroupeObstacleSpecs([pill])],
      EDGE,
      seeded()
    )
    const a = placed.find((m) => m.key === 'a')!
    expect(footprintOverlapsPill(a)).toBe(false)
    expect(a.x).toBe(pill.left - PET_TROUPE_GAP_PX - a.width)
  })

  it('leaves a pet hemmed into a gap narrower than one more body doing its activity in place', () => {
    const tight = [
      { left: 100, right: 150 },
      { left: 220, right: 500 }
    ]
    const hemmed = member('a', 165, 'right')
    const frames = simulate(
      placePetTroupe(
        new Map([['a', hemmed]]),
        [spec('a'), ...petTroupeObstacleSpecs(tight)],
        EDGE,
        seeded()
      ),
      5000,
      { edge: WIDE }
    )
    const walk = track(frames, 'a')
    expect(new Set(walk.map((m) => m.x)).size).toBe(1)
    expect(walk.some(petTroupeMoving)).toBe(false)
    expect(walk.at(-1)!.pause).toBeNull()
  })
})
