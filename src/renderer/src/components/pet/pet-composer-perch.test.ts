import { describe, expect, it } from 'vitest'
import {
  PET_PERCH_MIN_SIZE,
  composerStackPerchEdge,
  petPerchFitSize,
  shouldPetPerchWalk,
  type PetPerchWalkGate
} from './pet-composer-perch'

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

describe('shouldPetPerchWalk', () => {
  const walkable: PetPerchWalkGate = { activity: 'idle', dragging: false, hovering: false }

  it('walks while idle, thinking or running and nobody holds or hovers the pet', () => {
    for (const activity of ['idle', 'thinking', 'running'] as const) {
      expect(shouldPetPerchWalk({ ...walkable, activity })).toBe(true)
    }
    const blockers: Partial<PetPerchWalkGate>[] = [
      { activity: 'singing' },
      { activity: 'waiting' },
      { activity: 'review' },
      { activity: 'dancing' },
      { dragging: true },
      { hovering: true }
    ]
    for (const blocker of blockers) {
      expect(shouldPetPerchWalk({ ...walkable, ...blocker })).toBe(false)
    }
  })
})

describe('petPerchFitSize', () => {
  it('shrinks pets to share a short composer and keeps the chosen size when there is room', () => {
    const rect = { left: 100, top: 500, width: 400 }
    expect(petPerchFitSize(rect, 1, 80)).toBe(80)
    expect(petPerchFitSize(rect, 3, 80)).toBe(80)
    expect(petPerchFitSize({ left: 0, top: 300, width: 150 }, 3, 80)).toBe(50)
    expect(petPerchFitSize({ left: 0, top: 0, width: 30 }, 3, 80)).toBe(PET_PERCH_MIN_SIZE)
  })
})
