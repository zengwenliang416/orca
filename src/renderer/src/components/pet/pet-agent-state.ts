import type { PetAgentActivity } from './pet-agent-roster'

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

/** The row for an activity: the walking row while the pet crosses the composer, else the activity's own pose. */
export function petActivityAnimation(
  activity: PetAgentActivity,
  walkAnimation: PetDragAnimation
): PetAnimationName {
  return walkAnimation ?? ACTIVITY_ROW[activity]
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
