import {
  PET_PERCH_HOP_AIR,
  PET_PERCH_MEET_MS,
  PET_PERCH_SETTLE_MS,
  PET_PERCH_STOP_KINDS,
  PET_PERCH_STOP_MS,
  PET_PERCH_TURN_MS,
  type PetFacing,
  type PetPerchGait,
  type PetPerchPause,
  type PetPerchStopKind
} from './pet-perch-walk'

/** The edge the pets share, in viewport pixels. */
export type PetTroupeEdge = { left: number; width: number }

/** What a pet brings to the troupe: its drawn width, how far its label or badge sticks out past each side, its gait
 *  (null while it stands still), how busy it is, and whether it hops for lack of direction rows. */
export type PetTroupeSpec = {
  key: string
  width: number
  reach: number
  gait: PetPerchGait | null
  busy: number
  hops: boolean
}

/** A pet on the shared edge: `x` is its drawn box's left; `stop` is where the current walk will pause midway. */
export type PetTroupeMember = PetTroupeSpec & {
  x: number
  facing: PetFacing
  pause: PetPerchPause | null
  pauseLeftMs: number
  stop: { at: number; kind: PetPerchStopKind } | null
  strideMs: number
}

/** Pets keep at least this much space between their footprints. */
export const PET_TROUPE_GAP_PX = 4
// Within this many pixels of an end or another pet, a pet slows down to stop.
const SLOW_DOWN_PX = 20

export function footLeft(member: PetTroupeSpec & { x: number }): number {
  return member.x - member.reach
}

export function footRight(member: PetTroupeSpec & { x: number }): number {
  return member.x + member.width + member.reach
}

export function bounds(member: PetTroupeSpec, edge: PetTroupeEdge): { min: number; max: number } {
  const min = edge.left + member.reach
  return { min, max: Math.max(min, edge.left + edge.width - member.width - member.reach) }
}

/** Walking needs spare edge of at least half a pet beyond everyone's footprints; otherwise all stand in place. */
export function petTroupeHasRoom(specs: readonly PetTroupeSpec[], edge: PetTroupeEdge): boolean {
  if (specs.length === 0) {
    return false
  }
  const used = specs.reduce((sum, s) => sum + s.width + 2 * s.reach + PET_TROUPE_GAP_PX, 0)
  const halfPet = specs.reduce((sum, s) => sum + s.width, 0) / specs.length / 2
  return edge.width - used >= halfPet
}

/** The pet nearest to `member` on the side it faces, and the free space between their footprints. */
function neighbourAhead(
  member: PetTroupeMember,
  all: readonly PetTroupeMember[]
): { other: PetTroupeMember; gap: number } | null {
  let found: { other: PetTroupeMember; gap: number } | null = null
  for (const other of all) {
    if (other.key === member.key) {
      continue
    }
    const gap =
      member.facing === 'right'
        ? footLeft(other) - footRight(member)
        : footLeft(member) - footRight(other)
    const ahead = member.facing === 'right' ? other.x > member.x : other.x < member.x
    if (ahead && (found === null || gap < found.gap)) {
      found = { other, gap }
    }
  }
  return found
}

function isWalking(member: PetTroupeMember): boolean {
  return member.gait !== null && (member.pause === null || member.pause === 'meet')
}

/** After waiting on a pet in its way: the less busy of two head-on pets turns (a tie goes by key); a pet behind one
 *  walking the same way at least as fast keeps waiting; any other pet in the way, standing or resting, is walked away from. */
function shouldTurnAway(member: PetTroupeMember, other: PetTroupeMember): boolean {
  const headOn = other.gait !== null && other.facing !== member.facing && isWalking(other)
  if (headOn) {
    return member.busy < other.busy || (member.busy === other.busy && member.key > other.key)
  }
  const leading =
    other.gait !== null &&
    other.facing === member.facing &&
    (other.pause === null || other.pause === 'turn' || other.pause === 'settle') &&
    other.gait.speedPxPerS >= (member.gait?.speedPxPerS ?? 0)
  return !leading
}

function startWalking(
  member: PetTroupeMember,
  edge: PetTroupeEdge,
  random: () => number
): PetTroupeMember {
  const gait = member.gait
  const { min, max } = bounds(member, edge)
  const end = member.facing === 'right' ? max : min
  const stop =
    gait && random() < gait.stopChance
      ? {
          at: member.x + (end - member.x) * (0.3 + 0.4 * random()),
          kind: PET_PERCH_STOP_KINDS[
            Math.min(
              PET_PERCH_STOP_KINDS.length - 1,
              Math.floor(random() * PET_PERCH_STOP_KINDS.length)
            )
          ]
        }
      : null
  return { ...member, pause: null, pauseLeftMs: 0, stop, strideMs: 0 }
}

function turnRound(member: PetTroupeMember): PetTroupeMember {
  return {
    ...member,
    facing: member.facing === 'right' ? 'left' : 'right',
    pause: 'turn',
    pauseLeftMs: PET_PERCH_TURN_MS,
    stop: null
  }
}

function advanceMember(
  member: PetTroupeMember,
  all: readonly PetTroupeMember[],
  dtMs: number,
  edge: PetTroupeEdge,
  random: () => number
): PetTroupeMember {
  const gait = member.gait
  if (gait === null) {
    return member
  }
  const { min, max } = bounds(member, edge)
  if (max <= min) {
    return member
  }
  if (member.pause !== null) {
    const pauseLeftMs = member.pauseLeftMs - dtMs
    if (pauseLeftMs > 0) {
      return { ...member, pauseLeftMs }
    }
    switch (member.pause) {
      case 'rest': {
        const atEnd =
          (member.facing === 'right' && member.x >= max - 0.5) ||
          (member.facing === 'left' && member.x <= min + 0.5)
        return atEnd ? turnRound(member) : startWalking(member, edge, random)
      }
      case 'turn':
        return { ...member, pause: 'settle', pauseLeftMs: PET_PERCH_SETTLE_MS }
      case 'meet': {
        const ahead = neighbourAhead(member, all)
        if (ahead === null || ahead.gap > PET_TROUPE_GAP_PX + SLOW_DOWN_PX) {
          return { ...member, pause: null, pauseLeftMs: 0 }
        }
        return shouldTurnAway(member, ahead.other)
          ? turnRound(member)
          : { ...member, pause: 'meet', pauseLeftMs: PET_PERCH_MEET_MS }
      }
      case 'settle':
        return startWalking(member, edge, random)
      case 'look':
      case 'stretch':
      case 'sit':
        return { ...member, pause: null, pauseLeftMs: 0 }
    }
  }
  const direction = member.facing === 'right' ? 1 : -1
  const toEnd = direction > 0 ? max - member.x : member.x - min
  const ahead = neighbourAhead(member, all)
  // Two pets closing on each other each take half the space between them, so one step cannot overlap them.
  const share =
    ahead &&
    ahead.other.gait !== null &&
    ahead.other.pause === null &&
    ahead.other.facing !== member.facing
      ? 0.5
      : 1
  const aheadRoom = ahead ? (ahead.gap - PET_TROUPE_GAP_PX) * share : Infinity
  const room = Math.min(toEnd, aheadRoom)
  const airborne = !member.hops || member.strideMs % gait.hopMs < gait.hopMs * PET_PERCH_HOP_AIR
  const slowing = Math.min(1, Math.max(0.35, room / SLOW_DOWN_PX))
  const movePx = airborne
    ? ((gait.speedPxPerS * dtMs) / 1000 / (member.hops ? PET_PERCH_HOP_AIR : 1)) * slowing
    : 0
  const strideMs = member.strideMs + dtMs
  if (member.stop && (member.stop.at - member.x) * direction <= movePx) {
    return {
      ...member,
      x: member.stop.at,
      pause: member.stop.kind,
      pauseLeftMs: PET_PERCH_STOP_MS[member.stop.kind],
      stop: null
    }
  }
  if (aheadRoom <= movePx && aheadRoom < toEnd) {
    return {
      ...member,
      x: member.x + direction * Math.max(0, aheadRoom),
      pause: 'meet',
      pauseLeftMs: PET_PERCH_MEET_MS
    }
  }
  if (toEnd <= movePx) {
    return {
      ...member,
      x: direction > 0 ? max : min,
      pause: 'rest',
      pauseLeftMs: gait.restMs,
      stop: null
    }
  }
  return { ...member, x: member.x + direction * movePx, strideMs }
}

/** Moves every walking pet by `dtMs` on the shared edge. Each rests at an end, turns and settles before walking
 *  back, may stop once midway to look around, stretch or sit, hops along when it has no direction rows, slows into
 *  ends and other pets, and stops 0.5 s when another pet is in its way before one of them turns. Pets keep
 *  PET_TROUPE_GAP_PX between footprints, and nobody walks while the edge has no room. */
export function advancePetTroupe(
  members: readonly PetTroupeMember[],
  dtMs: number,
  edge: PetTroupeEdge,
  random: () => number
): PetTroupeMember[] {
  if (!petTroupeHasRoom(members, edge)) {
    return [...members]
  }
  const start = [...members]
  return start.map((member) => advanceMember(member, start, dtMs, edge, random))
}

/** True while the pet is crossing the edge rather than standing. */
export function petTroupeMoving(member: PetTroupeMember): boolean {
  return member.gait !== null && member.pause === null
}
