import type { PetAgentActivity } from './pet-agent-roster'

/** Which way the pet faces; a pet drawn facing the viewer counts as facing right. */
export type PetFacing = 'left' | 'right'

/** What a stopped pet is doing: resting at an end, turning round and settling into the new way, or a mid-walk
 *  look around, stretch or sit. */
export type PetPerchPause = 'rest' | 'turn' | 'settle' | 'look' | 'stretch' | 'sit'

export type PetPerchStopKind = Extract<PetPerchPause, 'look' | 'stretch' | 'sit'>

/** A pet's walk along its stretch of the edge (t: 0 = left end, 1 = right end). It heads for `target` while
 *  walking and keeps it through a turn or a mid-walk stop; `stop` is where the current walk will pause. */
export type PetPerchWalk = {
  t: number
  facing: PetFacing
  target: number | null
  pause: PetPerchPause | null
  pauseLeftMs: number
  stop: { at: number; kind: PetPerchStopKind } | null
  /** Time walked since this walk started, which paces hops. */
  strideMs: number
}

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
/** Share of each hop spent in the air, moving; the rest is a landing in place. */
export const PET_PERCH_HOP_AIR = 0.6
// Within this many pixels of an end the pet slows down to stop.
const SLOW_DOWN_PX = 20

const STOP_MS: Record<PetPerchStopKind, number> = { look: 1500, stretch: 1300, sit: 2000 }
const STOP_KINDS: readonly PetPerchStopKind[] = ['look', 'stretch', 'sit']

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

/** Neighbouring pets start at facing ends of their stretches, so they walk toward each other first. */
export function petPerchInitialWalk(index: number): PetPerchWalk {
  const fromLeft = index % 2 === 0
  return {
    t: fromLeft ? 0 : 1,
    facing: fromLeft ? 'right' : 'left',
    target: null,
    pause: 'rest',
    pauseLeftMs: 600,
    stop: null,
    strideMs: 0
  }
}

/** The end of the edge farther from `t`, so each walk crosses the stretch. */
export function nextPetPerchTarget(t: number): number {
  return t < 0.5 ? 1 : 0
}

function startWalking(
  walk: PetPerchWalk,
  target: number,
  gait: PetPerchGait,
  random: () => number
): PetPerchWalk {
  const stop =
    random() < gait.stopChance
      ? {
          at: walk.t + (target - walk.t) * (0.3 + 0.4 * random()),
          kind: STOP_KINDS[
            Math.min(STOP_KINDS.length - 1, Math.floor(random() * STOP_KINDS.length))
          ]
        }
      : null
  return { ...walk, target, pause: null, pauseLeftMs: 0, stop, strideMs: 0 }
}

/** Rests at an end, turns round and settles when the next walk heads the other way, walks at the gait's average
 *  speed slowing into each end, and may stop once midway to look around, stretch or sit. With `hops` it moves only
 *  in the air part of each hop and lands in place between hops. `random` returns [0, 1); a track with no room leaves
 *  the walk unchanged. */
export function advancePetPerchWalk(
  walk: PetPerchWalk,
  dtMs: number,
  trackPx: number,
  gait: PetPerchGait,
  random: () => number,
  hops: boolean
): PetPerchWalk {
  if (trackPx <= 0) {
    return walk
  }
  if (walk.pause !== null) {
    const pauseLeftMs = walk.pauseLeftMs - dtMs
    if (pauseLeftMs > 0) {
      return { ...walk, pauseLeftMs }
    }
    const target = walk.target ?? nextPetPerchTarget(walk.t)
    const heading: PetFacing = target > walk.t ? 'right' : 'left'
    if (walk.pause === 'rest' && heading !== walk.facing) {
      return { ...walk, target, facing: heading, pause: 'turn', pauseLeftMs: PET_PERCH_TURN_MS }
    }
    if (walk.pause === 'turn') {
      return { ...walk, target, pause: 'settle', pauseLeftMs: PET_PERCH_SETTLE_MS }
    }
    return walk.pause === 'rest' || walk.pause === 'settle'
      ? startWalking({ ...walk, facing: heading }, target, gait, random)
      : { ...walk, target, pause: null, pauseLeftMs: 0 }
  }
  if (walk.target === null) {
    return { ...walk, pause: 'rest', pauseLeftMs: gait.restMs }
  }
  const airborne = !hops || walk.strideMs % gait.hopMs < gait.hopMs * PET_PERCH_HOP_AIR
  const remainingPx = Math.abs(walk.target - walk.t) * trackPx
  const slowing = Math.min(1, Math.max(0.35, remainingPx / SLOW_DOWN_PX))
  const movePx = airborne
    ? ((gait.speedPxPerS * dtMs) / 1000 / (hops ? PET_PERCH_HOP_AIR : 1)) * slowing
    : 0
  const direction = Math.sign(walk.target - walk.t)
  const next = walk.t + (direction * movePx) / trackPx
  const strideMs = walk.strideMs + dtMs
  if (walk.stop && (walk.stop.at - next) * direction <= 0) {
    return {
      ...walk,
      t: walk.stop.at,
      pause: walk.stop.kind,
      pauseLeftMs: STOP_MS[walk.stop.kind],
      stop: null
    }
  }
  if ((walk.target - next) * direction <= 0) {
    return { ...walk, t: walk.target, target: null, pause: 'rest', pauseLeftMs: gait.restMs }
  }
  return { ...walk, t: next, strideMs }
}

/** The way the pet shows it faces: a look around faces the other way for the middle of the pause. */
export function petPerchShownFacing(walk: PetPerchWalk): PetFacing {
  const lookingBack =
    walk.pause === 'look' &&
    walk.pauseLeftMs < STOP_MS.look * 0.75 &&
    walk.pauseLeftMs > STOP_MS.look * 0.3
  if (!lookingBack) {
    return walk.facing
  }
  return walk.facing === 'left' ? 'right' : 'left'
}

/** True while the pet is crossing the edge rather than standing. */
export function petPerchMoving(walk: PetPerchWalk): boolean {
  return walk.pause === null && walk.target !== null
}
