import type { PetAgentActivity } from './pet-agent-roster'
import type { PetFacing, PetPerchPause } from './pet-perch-walk'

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
  review: 'jumping',
  dancing: 'waving'
}

export type PetStride = {
  facing: PetFacing
  moving: boolean
  pause: PetPerchPause | null
  /** One hop's length while a pet without direction rows hops along; null otherwise. */
  hopMs: number | null
}

/** The sprite row to play and whether to mirror it. A sheet with running-left/right rows shows direction through
 *  them; any other pet is drawn facing right (or the viewer) and is mirrored to face left. */
export function petSheetIsDirectional(rows: ReadonlySet<string>): boolean {
  return rows.has('running-left') && rows.has('running-right')
}

export function petStrideAnimation(
  activity: PetAgentActivity,
  stride: PetStride,
  rows: ReadonlySet<string>
): { row: PetAnimationName; mirrored: boolean } {
  const directional = petSheetIsDirectional(rows)
  const mirrored = !directional && stride.facing === 'left'
  if (stride.moving || (directional && stride.pause === 'look')) {
    if (directional) {
      return { row: `running-${stride.facing}`, mirrored: false }
    }
    return { row: rows.has('running') ? 'running' : 'idle', mirrored }
  }
  if (stride.pause === 'stretch' && rows.has('waving')) {
    return { row: 'waving', mirrored }
  }
  return { row: ACTIVITY_ROW[activity], mirrored }
}

export function resolvePetAnimationName(
  base: PetAnimationName,
  {
    dragging,
    dragAnimation,
    hovering
  }: {
    dragging: boolean
    dragAnimation: PetDragAnimation
    hovering: boolean
  }
): PetAnimationName {
  // Horizontal drags run toward the pointer; stationary grabs retain live agent state, and plain hover jumps.
  if (dragging) {
    return dragAnimation ?? base
  }
  if (hovering) {
    return 'jumping'
  }
  return base
}
