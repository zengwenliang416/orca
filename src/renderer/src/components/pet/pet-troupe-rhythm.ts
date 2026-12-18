import {
  PET_PERCH_ACTION_GAP_MS,
  PET_PERCH_ACTION_KINDS,
  PET_PERCH_ACTION_MS,
  PET_PERCH_TURN_MS,
  pickInRange,
  type PetFacing,
  type PetPerchActionKind,
  type PetPerchGait,
  type PetPerchPause
} from './pet-perch-walk'
import { bounds, type PetTroupeEdge, type PetTroupeMember } from './pet-troupe'

const ACTIONS: ReadonlySet<PetPerchPause> = new Set<PetPerchPause>(PET_PERCH_ACTION_KINDS)

export function turnRound(member: PetTroupeMember): PetTroupeMember {
  return {
    ...member,
    facing: member.facing === 'right' ? 'left' : 'right',
    pause: 'turn',
    pauseLeftMs: PET_PERCH_TURN_MS
  }
}

export function roomToward(
  member: PetTroupeMember,
  facing: PetFacing,
  edge: PetTroupeEdge
): number {
  const { min, max } = bounds(member, edge)
  return facing === 'right' ? max - member.x : member.x - min
}

/** Sets off on a walk in the way the pet faces, of the gait's length and speed, cut short by the edge. */
export function beginLeg(
  member: PetTroupeMember,
  gait: PetPerchGait,
  edge: PetTroupeEdge,
  random: () => number
): PetTroupeMember {
  const speedPxPerS = pickInRange(gait.speedPxPerS, random)
  const wanted = gait.legPx
    ? pickInRange(gait.legPx, random)
    : (pickInRange(gait.legMs ?? [1000, 1000], random) / 1000) * speedPxPerS
  return {
    ...member,
    pause: null,
    pauseLeftMs: 0,
    strideMs: 0,
    leg: { leftPx: Math.min(wanted, roomToward(member, member.facing, edge)), speedPxPerS },
    cycleEndsAtMs: gait.cycleMs ? member.ageMs + pickInRange(gait.cycleMs, random) : null
  }
}

/** Picks a way to walk next (either way, but away from an end too close for a short walk) and turns first when it
 *  is not the way the pet faces. */
export function setOff(
  member: PetTroupeMember,
  gait: PetPerchGait,
  edge: PetTroupeEdge,
  random: () => number
): PetTroupeMember {
  const shortest = gait.legPx ? gait.legPx[0] : gait.speedPxPerS[0]
  const other: PetFacing = member.facing === 'right' ? 'left' : 'right'
  let way: PetFacing = random() < 0.5 ? member.facing : other
  if (roomToward(member, way, edge) < shortest) {
    way = way === 'right' ? 'left' : 'right'
  }
  if (roomToward(member, way, edge) < 1) {
    return { ...member, pause: 'rest', pauseLeftMs: pickInRange(gait.restMs, random) }
  }
  return way === member.facing ? beginLeg(member, gait, edge, random) : turnRound(member)
}

/** Stops walking: rests for the gait's rest, or to the end of its cycle when that is later; a calm idle pet may nap. */
export function comeToRest(
  member: PetTroupeMember,
  gait: PetPerchGait,
  random: () => number
): PetTroupeMember {
  const rest = Math.max(
    pickInRange(gait.restMs, random),
    member.cycleEndsAtMs === null ? 0 : member.cycleEndsAtMs - member.ageMs
  )
  const naps = gait.napAfterMs !== null && member.calmMs >= gait.napAfterMs && random() < 0.5
  return {
    ...member,
    pause: naps ? 'nap' : 'rest',
    pauseLeftMs: rest,
    leg: null,
    cycleEndsAtMs: null
  }
}

/** A resting pet may take a short random action when its gap has passed and no other pet is acting. */
export function maybeAct(
  member: PetTroupeMember,
  gait: PetPerchGait,
  all: readonly PetTroupeMember[],
  random: () => number
): PetTroupeMember | null {
  if (
    !gait.actions ||
    member.pause !== 'rest' ||
    member.ageMs < member.nextActionAtMs ||
    all.some(
      (other) => other.key !== member.key && other.pause !== null && ACTIONS.has(other.pause)
    )
  ) {
    return null
  }
  const kind: PetPerchActionKind =
    PET_PERCH_ACTION_KINDS[
      Math.min(
        PET_PERCH_ACTION_KINDS.length - 1,
        Math.floor(random() * PET_PERCH_ACTION_KINDS.length)
      )
    ]
  const actionMs = PET_PERCH_ACTION_MS[kind]
  if (member.pauseLeftMs < actionMs + 500) {
    return null
  }
  return {
    ...member,
    pause: kind,
    pauseLeftMs: actionMs,
    restLeftMs: member.pauseLeftMs - actionMs,
    nextActionAtMs: member.ageMs + pickInRange(PET_PERCH_ACTION_GAP_MS, random)
  }
}
