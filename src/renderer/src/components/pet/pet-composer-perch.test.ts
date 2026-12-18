import { describe, expect, it } from 'vitest'
import {
  PET_PERCH_PAUSE_MS,
  PET_PERCH_WALK_SPEED_PX_PER_S,
  PET_PERCH_MIN_SIZE,
  advancePetPerchWalk,
  composerStackPerchEdge,
  petPerchFitSize,
  petPerchGait,
  petPerchLane,
  petPerchPosition,
  petPerchTrackWidth,
  petPerchWalkAnimation,
  shouldPetPerchWalk,
  type PetPerchWalkGate
} from './pet-composer-perch'

const rect = { left: 100, top: 500, width: 400 }

describe('petPerchPosition', () => {
  const size = 80
  const sprite = { width: 40, height: 60 }
  // The overlay always right-aligns and vertically centres the sprite, perched or not.
  const spriteBoxAt = (t: number) => {
    const overlay = petPerchPosition(rect, size, sprite, t)
    return {
      left: overlay.x + size - sprite.width,
      top: overlay.y + (size - sprite.height) / 2
    }
  }

  it('stands the sprite on the top edge and keeps it inside the composer width', () => {
    for (const t of [0, 0.5, 1]) {
      expect(spriteBoxAt(t).top + sprite.height).toBe(rect.top)
    }
    expect(spriteBoxAt(0).left).toBe(rect.left)
    expect(spriteBoxAt(1).left + sprite.width).toBe(rect.left + rect.width)
    expect(spriteBoxAt(2)).toEqual(spriteBoxAt(1))
    expect(spriteBoxAt(-1)).toEqual(spriteBoxAt(0))
  })

  it('pins a sprite wider than the composer to its left edge and below the viewport top', () => {
    const narrow = { left: 10, top: 30, width: 30 }
    const overlay = petPerchPosition(narrow, size, sprite, 1)
    expect(overlay.x + size - sprite.width).toBe(10)
    expect(overlay.y + (size - sprite.height) / 2).toBe(0)
  })
})

describe('composerStackPerchEdge', () => {
  const column = { left: 40, top: 600, width: 500, height: 120 }

  it('stands on the composer column when no tray rows show', () => {
    expect(composerStackPerchEdge(column, null, null)).toEqual({ left: 40, top: 600, width: 500 })
    expect(
      composerStackPerchEdge(column, { left: 40, top: 600, width: 500, height: 0 }, null)
    ).toEqual({
      left: 40,
      top: 600,
      width: 500
    })
  })

  it('stands on the tray rows above the composer when they show', () => {
    expect(
      composerStackPerchEdge(column, { left: 40, top: 480, width: 500, height: 120 }, null)
    ).toEqual({
      left: 40,
      top: 480,
      width: 500
    })
  })

  it('has no edge while a scrolled dock hides it, and has it again once the dock shows it', () => {
    const dock = { left: 0, top: 560, width: 600, height: 200 }
    const scrolledPast = { ...column, top: 520 }
    expect(composerStackPerchEdge(scrolledPast, null, dock)).toBeNull()
    expect(composerStackPerchEdge(column, null, dock)).toEqual({ left: 40, top: 600, width: 500 })
  })

  it('has no edge while the composer is not laid out', () => {
    expect(composerStackPerchEdge({ left: 0, top: 0, width: 0, height: 0 }, null, null)).toBeNull()
  })
})

const stroll = { speedPxPerS: PET_PERCH_WALK_SPEED_PX_PER_S, pauseMs: PET_PERCH_PAUSE_MS }

describe('advancePetPerchWalk', () => {
  it('rests, walks to the far end at a fixed speed, then rests again', () => {
    const track = 280
    const resting = { t: 1, target: null, pauseLeftMs: PET_PERCH_PAUSE_MS }
    const stillResting = advancePetPerchWalk(resting, PET_PERCH_PAUSE_MS - 1, track, stroll)
    expect(stillResting.target).toBeNull()

    const started = advancePetPerchWalk(stillResting, 1, track, stroll)
    expect(started).toEqual({ t: 1, target: 0, pauseLeftMs: 0 })
    expect(petPerchWalkAnimation(started)).toBe('running-left')

    const oneSecond = advancePetPerchWalk(started, 1000, track, stroll)
    expect(oneSecond.t).toBeCloseTo(1 - PET_PERCH_WALK_SPEED_PX_PER_S / track)

    const arrived = advancePetPerchWalk(oneSecond, 60_000, track, stroll)
    expect(arrived).toEqual({ t: 0, target: null, pauseLeftMs: PET_PERCH_PAUSE_MS })
    expect(petPerchWalkAnimation(arrived)).toBeNull()

    const turned = advancePetPerchWalk(arrived, PET_PERCH_PAUSE_MS, track, stroll)
    expect(turned.target).toBe(1)
    expect(petPerchWalkAnimation(turned)).toBe('running-right')
  })

  it('does not move on a composer with no room to walk', () => {
    const walk = { t: 0.5, target: 1, pauseLeftMs: 0 }
    expect(advancePetPerchWalk(walk, 1000, 0, stroll)).toBe(walk)
  })
})

describe('shouldPetPerchWalk', () => {
  const walkable: PetPerchWalkGate = {
    activity: 'idle',
    dragging: false,
    hovering: false,
    documentVisible: true,
    windowActive: true,
    reducedMotion: false,
    trackPx: 200
  }

  it('walks while idle, thinking or running, undisturbed, shown, focused, with motion and room', () => {
    for (const activity of ['idle', 'thinking', 'running'] as const) {
      expect(shouldPetPerchWalk({ ...walkable, activity })).toBe(true)
    }
    const blockers: Partial<PetPerchWalkGate>[] = [
      { activity: 'singing' },
      { activity: 'waiting' },
      { activity: 'review' },
      { activity: 'dancing' },
      { dragging: true },
      { hovering: true },
      { documentVisible: false },
      { windowActive: false },
      { reducedMotion: true },
      { trackPx: 0 }
    ]
    for (const blocker of blockers) {
      expect(shouldPetPerchWalk({ ...walkable, ...blocker })).toBe(false)
    }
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

describe('several pets on one edge', () => {
  // Sprite boxes for every pet at the given walk fractions, sized as the overlay sizes them.
  function spriteBoxes(edge: typeof rect, ts: number[], chosenSize: number) {
    const size = petPerchFitSize(edge, ts.length, chosenSize)
    const sprite = { width: size, height: size }
    return ts.map((t, index) => {
      const lane = petPerchLane(edge, index, ts.length)
      const overlay = petPerchPosition(lane, size, sprite, t)
      return {
        left: overlay.x + size - sprite.width,
        right: overlay.x + size,
        track: petPerchTrackWidth(lane, sprite)
      }
    })
  }

  it('never overlaps wherever each pet is in its walk, and keeps every pet on the edge', () => {
    const steps = [0, 0.25, 0.5, 0.75, 1]
    for (const count of [1, 2, 3, 4]) {
      for (const a of steps) {
        for (const b of steps) {
          const ts = Array.from({ length: count }, (_, i) => (i % 2 === 0 ? a : b))
          const boxes = spriteBoxes(rect, ts, 80)
          for (let i = 0; i < boxes.length; i++) {
            expect(boxes[i].left).toBeGreaterThanOrEqual(rect.left)
            expect(boxes[i].right).toBeLessThanOrEqual(rect.left + rect.width + 1e-9)
            if (i > 0) {
              expect(boxes[i].left).toBeGreaterThanOrEqual(boxes[i - 1].right - 1e-9)
            }
          }
        }
      }
    }
  })

  it('shrinks pets to share a short composer and keeps the chosen size when there is room', () => {
    expect(petPerchFitSize(rect, 1, 80)).toBe(80)
    expect(petPerchFitSize(rect, 3, 80)).toBe(80)
    const short = { left: 0, top: 300, width: 150 }
    expect(petPerchFitSize(short, 3, 80)).toBe(50)
    const boxes = spriteBoxes(short, [1, 0, 1], 80)
    expect(boxes[1].left).toBeGreaterThanOrEqual(boxes[0].right)
    expect(boxes[2].left).toBeGreaterThanOrEqual(boxes[1].right)
    expect(petPerchFitSize({ left: 0, top: 0, width: 30 }, 3, 80)).toBe(PET_PERCH_MIN_SIZE)
  })
})
