import type { PetAgentActivity } from './pet-agent-roster'

/** Which way the pet faces; a pet drawn facing the viewer counts as facing right. */
export type PetFacing = 'left' | 'right'

/** What a stopped pet is doing: resting between walks (or napping, after a long idle), turning round and settling
 *  into the new way, waiting on a pet in its way, or a short look around, stretch or hop during a rest. */
export type PetPerchPause = 'rest' | 'nap' | 'turn' | 'settle' | 'meet' | 'look' | 'stretch' | 'hop'

export type PetPerchActionKind = Extract<PetPerchPause, 'look' | 'stretch' | 'hop'>

/** An inclusive range a value is drawn from. */
export type PetRange = readonly [number, number]

/** How an activity walks: each walk covers `legPx` (or lasts `legMs`) at a speed from `speedPxPerS`, then the pet
 *  rests for `restMs`, or until `cycleMs` from the walk's start when that is longer. A gait with `actions` may do a
 *  short random action during a rest; with `napAfterMs` its rests may become naps once it has been calm that long. */
export type PetPerchGait = {
  speedPxPerS: PetRange
  legPx: PetRange | null
  legMs: PetRange | null
  restMs: PetRange
  cycleMs: PetRange | null
  actions: boolean
  napAfterMs: number | null
}

export const PET_PERCH_TURN_MS = 320
export const PET_PERCH_SETTLE_MS = 100
export const PET_PERCH_MEET_MS = 500
/** Share of each hop spent in the air, moving; the rest is a landing in place. */
export const PET_PERCH_HOP_AIR = 0.6

/** One hop's length in time while a pet without direction rows hops along: quicker hops at a trot. */
export function petPerchHopMs(speedPxPerS: number): number {
  return speedPxPerS >= 40 ? 260 : 420
}

export const PET_PERCH_ACTION_MS: Record<PetPerchActionKind, number> = {
  look: 1500,
  stretch: 1300,
  hop: 600
}
export const PET_PERCH_ACTION_KINDS: readonly PetPerchActionKind[] = ['look', 'stretch', 'hop']
/** Time between one pet's random actions; the troupe also lets only one pet act at a time. */
export const PET_PERCH_ACTION_GAP_MS: PetRange = [12_000, 30_000]

const PET_PERCH_GAITS: Record<PetAgentActivity, PetPerchGait | null> = {
  // Mostly still: a 50–120 px stroll every 10–20 s, then at least 4 s of rest; may nap after 30 s.
  idle: {
    speedPxPerS: [22, 28],
    legPx: [50, 120],
    legMs: null,
    restMs: [4000, 8000],
    cycleMs: [10_000, 20_000],
    actions: true,
    napAfterMs: 30_000
  },
  // Looking things over: a couple of slow steps, then 3–5 s still.
  thinking: {
    speedPxPerS: [12, 22],
    legPx: [15, 40],
    legMs: null,
    restMs: [3000, 5000],
    cycleMs: null,
    actions: true,
    napAfterMs: null
  },
  // Busy: a 1–2 s trot, then a 0.6–2 s breather.
  running: {
    speedPxPerS: [45, 80],
    legPx: null,
    legMs: [1000, 2000],
    restMs: [600, 2000],
    cycleMs: null,
    actions: false,
    napAfterMs: null
  },
  singing: null,
  waiting: null,
  review: null,
  dancing: null,
  failed: null
}

/** Strolling while idle, a few slow steps while thinking, short trots while acting; other activities stand still. */
export function petPerchGait(activity: PetAgentActivity): PetPerchGait | null {
  return PET_PERCH_GAITS[activity]
}

export function pickInRange([min, max]: PetRange, random: () => number): number {
  return min + (max - min) * random()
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
    walk.pauseLeftMs < PET_PERCH_ACTION_MS.look * 0.75 &&
    walk.pauseLeftMs > PET_PERCH_ACTION_MS.look * 0.3
  if (!lookingBack) {
    return walk.facing
  }
  return walk.facing === 'left' ? 'right' : 'left'
}
