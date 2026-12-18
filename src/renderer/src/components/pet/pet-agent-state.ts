import type { CustomPet, PetLookDirections } from '../../../../shared/pets/pet-types'
import type { PetAgentActivity } from './pet-agent-roster'
import { PET_PERCH_TURN_MS, type PetFacing, type PetPerchPause } from './pet-perch-walk'

/** Sprite rows the overlay plays; Codex-format sheets carry all of them, others fall back to their default row. */
export type PetAnimationName =
  | 'idle'
  | 'running'
  | 'waiting'
  | 'review'
  | 'waving'
  | 'jumping'
  | 'running-right'
  | 'running-left'
  | 'failed'

/** One cell of the sheet, 0-based. */
export type PetSpriteCell = { row: number; column: number }

/** What the sprite shows: a row on loop, a row played once that stays on its last frame, one cell held still, or
 *  cells each held for its time that stay on the last one. */
export type PetSpritePlay =
  | { kind: 'loop'; row: PetAnimationName }
  | { kind: 'once'; row: PetAnimationName }
  | { kind: 'still'; cell: PetSpriteCell }
  | { kind: 'sequence'; cells: readonly PetSpriteCell[]; holdsMs: readonly number[] }

/** The sheet as the pose picker needs it: its animation names, and its look directions with the column count
 *  that lays them out (null when it has none). */
export type PetSheetShape = {
  rows: ReadonlySet<string>
  look: { directions: PetLookDirections; columns: number } | null
}

export function petSheetShape(sprite: CustomPet['sprite'] | null): PetSheetShape {
  return {
    rows: new Set(Object.keys(sprite?.animations ?? {})),
    look: sprite?.lookDirections
      ? { directions: sprite.lookDirections, columns: sprite.columns }
      : null
  }
}

export type PetDragAnimation = 'running-right' | 'running-left' | null

// Advance horizontal hysteresis only after accepted travel so slow diagonal drags accumulate.
export function nextPetDragAnimation(
  current: PetDragAnimation,
  deltaX: number
): { animation: PetDragAnimation; accepted: boolean } {
  if (deltaX >= 4) {
    return { animation: 'running-right', accepted: true }
  }
  if (deltaX <= -4) {
    return { animation: 'running-left', accepted: true }
  }
  return { animation: current, accepted: false }
}

const ACTIVITY_ROW: Record<PetAgentActivity, PetAnimationName> = {
  idle: 'idle',
  thinking: 'idle',
  running: 'running',
  singing: 'idle',
  waiting: 'waiting',
  review: 'review',
  dancing: 'waving',
  failed: 'failed'
}

export type PetStride = {
  facing: PetFacing
  moving: boolean
  pause: PetPerchPause | null
  /** One hop's length while a pet without direction rows hops along; null otherwise. */
  hopMs: number | null
}

/** A sheet with running-left/right rows shows direction through them; any other pet is drawn facing right (or the
 *  viewer) and is mirrored to face left. */
export function petSheetIsDirectional(rows: ReadonlySet<string>): boolean {
  return rows.has('running-left') && rows.has('running-right')
}

const LOOK_DEGREES: Record<PetFacing, number> = { right: 90, left: 270 }

/** The look-direction cell nearest `degrees`, clockwise from straight up. */
export function petLookCell(
  { directions, columns }: NonNullable<PetSheetShape['look']>,
  degrees: number
): PetSpriteCell {
  const { count } = directions
  const index = ((Math.round((degrees * count) / 360) % count) + count) % count
  return { row: directions.firstRow + Math.floor(index / columns), column: index % columns }
}

const FRONT_CELL: PetSpriteCell = { row: 0, column: 0 }

/** The turn on a sheet with look directions: a glance the old way, the front idle frame, a glance the new way, each a
 *  third of the turn. `facing` is the new way. */
export function petTurnCells(
  look: NonNullable<PetSheetShape['look']>,
  facing: PetFacing
): PetSpritePlay {
  const from: PetFacing = facing === 'left' ? 'right' : 'left'
  const third = Math.round(PET_PERCH_TURN_MS / 3)
  return {
    kind: 'sequence',
    cells: [
      petLookCell(look, LOOK_DEGREES[from]),
      FRONT_CELL,
      petLookCell(look, LOOK_DEGREES[facing])
    ],
    holdsMs: [third, third, PET_PERCH_TURN_MS - 2 * third]
  }
}

/** The sprite to play and whether to mirror it. Walking on a directional sheet uses its running-left/right rows
 *  unmirrored; turning on one with look directions steps through still frames; a failure plays once and holds. */
export function petStrideAnimation(
  activity: PetAgentActivity,
  stride: PetStride,
  sheet: PetSheetShape
): { play: PetSpritePlay; mirrored: boolean } {
  const { rows, look } = sheet
  const directional = petSheetIsDirectional(rows)
  const mirrored = !directional && stride.facing === 'left'
  if (stride.moving || (directional && stride.pause === 'look')) {
    if (directional) {
      return { play: { kind: 'loop', row: `running-${stride.facing}` }, mirrored: false }
    }
    return { play: { kind: 'loop', row: rows.has('running') ? 'running' : 'idle' }, mirrored }
  }
  if (directional && look && stride.pause === 'turn') {
    return { play: petTurnCells(look, stride.facing), mirrored: false }
  }
  if (directional && look && stride.pause === 'settle') {
    return {
      play: { kind: 'still', cell: petLookCell(look, LOOK_DEGREES[stride.facing]) },
      mirrored: false
    }
  }
  if (stride.pause === 'stretch' && rows.has('waving')) {
    return { play: { kind: 'loop', row: 'waving' }, mirrored }
  }
  const row = ACTIVITY_ROW[activity]
  return { play: { kind: activity === 'failed' ? 'once' : 'loop', row }, mirrored }
}

/** Horizontal drags run toward the pointer; stationary grabs retain the pose, and plain hover jumps. */
export function resolvePetSpritePlay(
  base: PetSpritePlay,
  {
    dragging,
    dragAnimation,
    hovering
  }: {
    dragging: boolean
    dragAnimation: PetDragAnimation
    hovering: boolean
  }
): PetSpritePlay {
  if (dragging) {
    return dragAnimation ? { kind: 'loop', row: dragAnimation } : base
  }
  if (hovering) {
    return { kind: 'loop', row: 'jumping' }
  }
  return base
}
