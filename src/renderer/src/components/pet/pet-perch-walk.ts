import type { PetAgentActivity } from './pet-agent-roster'

/** Which way the pet faces; a pet drawn facing the viewer counts as facing right. */
export type PetFacing = 'left' | 'right'

/** What a stopped pet is doing: resting at an end, turning round and settling into the new way, waiting on a
 *  pet in its way, or a mid-walk look around, stretch or sit. */
export type PetPerchPause = 'rest' | 'turn' | 'settle' | 'meet' | 'look' | 'stretch' | 'sit'

export type PetPerchStopKind = Extract<PetPerchPause, 'look' | 'stretch' | 'sit'>

/** Average walking speed, one hop's length in time, the rest at each end, and how likely a walk is to pause midway. */
export type PetPerchGait = {
  speedPxPerS: number
  hopMs: number
  restMs: number
  stopChance: number
}

export const PET_PERCH_WALK_SPEED_PX_PER_S = 28
export const PET_PERCH_TURN_MS = 320
export const PET_PERCH_SETTLE_MS = 100
export const PET_PERCH_MEET_MS = 500
/** Share of each hop spent in the air, moving; the rest is a landing in place. */
export const PET_PERCH_HOP_AIR = 0.6

export const PET_PERCH_STOP_MS: Record<PetPerchStopKind, number> = {
  look: 1500,
  stretch: 1300,
  sit: 2000
}
export const PET_PERCH_STOP_KINDS: readonly PetPerchStopKind[] = ['look', 'stretch', 'sit']

const PET_PERCH_GAITS: Record<PetAgentActivity, PetPerchGait | null> = {
  idle: { speedPxPerS: PET_PERCH_WALK_SPEED_PX_PER_S, hopMs: 420, restMs: 500, stopChance: 0.5 },
  thinking: { speedPxPerS: 14, hopMs: 560, restMs: 450, stopChance: 0.35 },
  running: { speedPxPerS: 84, hopMs: 260, restMs: 350, stopChance: 0 },
  singing: null,
  waiting: null,
  review: null,
  dancing: null
}

/** Strolling while idle, a slow walk while thinking, a run while acting; other activities stand still. */
export function petPerchGait(activity: PetAgentActivity): PetPerchGait | null {
  return PET_PERCH_GAITS[activity]
}

/** How busy an activity keeps a pet; when two meet head-on the less busy one turns to make way. */
export function petPerchBusyness(activity: PetAgentActivity): number {
  return activity === 'running' ? 2 : activity === 'thinking' ? 1 : 0
}

/** The way the pet shows it faces: a look around faces the other way for the middle of the pause. */
export function petPerchShownFacing(walk: {
  facing: PetFacing
  pause: PetPerchPause | null
  pauseLeftMs: number
}): PetFacing {
  const lookingBack =
    walk.pause === 'look' &&
    walk.pauseLeftMs < PET_PERCH_STOP_MS.look * 0.75 &&
    walk.pauseLeftMs > PET_PERCH_STOP_MS.look * 0.3
  if (!lookingBack) {
    return walk.facing
  }
  return walk.facing === 'left' ? 'right' : 'left'
}
