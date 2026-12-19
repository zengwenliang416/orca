import {
  PET_PERCH_ACTION_MS,
  PET_PERCH_HOP_AIR,
  PET_PERCH_MEET_MS,
  PET_PERCH_SETTLE_MS,
  petPerchHopMs,
  type PetFacing,
  type PetPerchGait,
  type PetPerchPause
} from './pet-perch-walk'
import { beginLeg, comeToRest, maybeAct, roomToward, setOff, turnRound } from './pet-troupe-rhythm'

/** The edge the pets share, in viewport pixels. */
export type PetTroupeEdge = { left: number; width: number }

/** What a pet brings to the troupe: its drawn width, how far its state badge sticks out past each side, its gait
 *  (null while it stands still), how busy it is, and whether it hops for lack of direction rows. */
export type PetTroupeSpec = {
  key: string
  width: number
  reach: number
  gait: PetPerchGait | null
  busy: number
  hops: boolean
  /** Set for something floating over the edge: it stays at this x, and pets walk away from it. */
  fixedX?: number
  /** Set for a pet lying still on the edge: it is pinned in the row along the right end (see pinStillPets) and never moves. */
  still?: true
}

/** A pet on the shared edge. `x` is its drawn box's left. While walking, `leg` holds the distance still to cover and
 *  the leg's speed. `ageMs` counts the pet's time on the edge and `calmMs` its time in the current gait; a random
 *  action may start once `ageMs` passes `nextActionAtMs`, and an action taken during a rest leaves `restLeftMs`. */
export type PetTroupeMember = PetTroupeSpec & {
  x: number
  facing: PetFacing
  pause: PetPerchPause | null
  pauseLeftMs: number
  leg: { leftPx: number; speedPxPerS: number } | null
  cycleEndsAtMs: number | null
  strideMs: number
  ageMs: number
  calmMs: number
  nextActionAtMs: number
  restLeftMs: number
}

/** Pets keep at least this much space between their footprints. */
export const PET_TROUPE_GAP_PX = 4
// Within this many pixels of an end or another pet, a pet slows down to stop.
const SLOW_DOWN_PX = 10
/** A walk eases in over its first quarter second and out over its last before a stop. */
export const PET_TROUPE_EASE_MS = 250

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
  const pets = specs.filter((s) => s.fixedX === undefined)
  if (pets.length === 0) {
    return false
  }
  const used = specs.reduce((sum, s) => sum + s.width + 2 * s.reach + PET_TROUPE_GAP_PX, 0)
  const halfPet = pets.reduce((sum, s) => sum + s.width, 0) / pets.length / 2
  return edge.width - used >= halfPet
}

/** Things floating over the edge, as members that never move. */
export function petTroupeObstacleSpecs(
  obstacles: readonly { left: number; right: number }[]
): PetTroupeSpec[] {
  return obstacles.map((obstacle, index) => ({
    key: `obstacle:${index}`,
    width: Math.max(0, obstacle.right - obstacle.left),
    reach: 0,
    gait: null,
    busy: -1,
    hops: false,
    fixedX: obstacle.left
  }))
}

/** The free stretch around a pet between the things floating over the edge (or the edge's ends). */
function openStretch(
  member: PetTroupeMember,
  all: readonly PetTroupeMember[],
  edge: PetTroupeEdge
): number {
  let left = edge.left
  let right = edge.left + edge.width
  for (const other of all) {
    if (other.fixedX === undefined) {
      continue
    }
    if (other.x + other.width <= member.x) {
      left = Math.max(left, footRight(other) + PET_TROUPE_GAP_PX)
    } else if (other.x >= member.x + member.width) {
      right = Math.min(right, footLeft(other) - PET_TROUPE_GAP_PX)
    }
  }
  return right - left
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
 *  walking the same way at least as fast keeps waiting; any other pet in the way, standing or resting, is walked
 *  away from. */
function shouldTurnAway(member: PetTroupeMember, other: PetTroupeMember): boolean {
  const headOn = other.gait !== null && other.facing !== member.facing && isWalking(other)
  if (headOn) {
    return member.busy < other.busy || (member.busy === other.busy && member.key > other.key)
  }
  const leading =
    other.leg !== null &&
    other.facing === member.facing &&
    (other.pause === null || other.pause === 'turn' || other.pause === 'settle') &&
    other.leg.speedPxPerS >= (member.leg?.speedPxPerS ?? 0)
  return !leading
}

function advanceMember(
  aged: PetTroupeMember,
  all: readonly PetTroupeMember[],
  dtMs: number,
  edge: PetTroupeEdge,
  random: () => number
): PetTroupeMember {
  const gait = aged.gait
  if (gait === null) {
    return aged
  }
  const member = { ...aged, ageMs: aged.ageMs + dtMs, calmMs: aged.calmMs + dtMs }
  const { min, max } = bounds(member, edge)
  if (max <= min) {
    return member
  }
  // Hemmed in by floating things with less than a body of room to spare: do its activity in place.
  if (openStretch(member, all, edge) - (member.width + 2 * member.reach) < member.width) {
    return { ...member, pause: null, pauseLeftMs: 0, leg: null }
  }
  if (member.pause !== null) {
    const pauseLeftMs = member.pauseLeftMs - dtMs
    if (pauseLeftMs > 0) {
      const resting = { ...member, pauseLeftMs }
      return maybeAct(resting, gait, all, random) ?? resting
    }
    switch (member.pause) {
      case 'rest':
      case 'nap':
        return setOff(member, gait, edge, random)
      case 'turn':
        return { ...member, pause: 'settle', pauseLeftMs: PET_PERCH_SETTLE_MS }
      case 'settle':
        return member.leg
          ? { ...member, pause: null, pauseLeftMs: 0 }
          : beginLeg(member, gait, edge, random)
      case 'meet': {
        const ahead = neighbourAhead(member, all)
        if (ahead === null || ahead.gap > PET_TROUPE_GAP_PX + SLOW_DOWN_PX) {
          return { ...member, pause: null, pauseLeftMs: 0 }
        }
        if (!shouldTurnAway(member, ahead.other)) {
          return { ...member, pause: 'meet', pauseLeftMs: PET_PERCH_MEET_MS }
        }
        return { ...turnRound(member), leg: null }
      }
      case 'look':
      case 'stretch':
      case 'hop':
        return { ...member, pause: 'rest', pauseLeftMs: member.restLeftMs, restLeftMs: 0 }
    }
  }
  if (member.leg === null) {
    return comeToRest(member, gait, random)
  }
  const direction = member.facing === 'right' ? 1 : -1
  const toEnd = Math.min(roomToward(member, member.facing, edge), member.leg.leftPx)
  const ahead = neighbourAhead(member, all)
  // Two pets closing on each other each take half the space between them, so one step cannot overlap them.
  const share =
    ahead &&
    ahead.other.leg !== null &&
    ahead.other.pause === null &&
    ahead.other.facing !== member.facing
      ? 0.5
      : 1
  const aheadRoom = ahead ? (ahead.gap - PET_TROUPE_GAP_PX) * share : Infinity
  const room = Math.min(toEnd, aheadRoom)
  const hopMs = petPerchHopMs(member.leg.speedPxPerS)
  const airborne = !member.hops || member.strideMs % hopMs < hopMs * PET_PERCH_HOP_AIR
  // Constant deceleration over the last PET_TROUPE_EASE_MS covers half the distance full speed would, so speed
  // falls as the square root of the room left; it rises linearly from the walk's start.
  const easeOutPx = (member.leg.speedPxPerS * PET_TROUPE_EASE_MS) / 1000 / 2
  const slowing = Math.min(1, Math.max(0.15, Math.sqrt(Math.max(0, room) / easeOutPx)))
  const easing = Math.min(1, Math.max(0.15, member.strideMs / PET_TROUPE_EASE_MS))
  const leader = ahead?.other
  if (
    leader?.leg &&
    leader.pause === null &&
    leader.facing === member.facing &&
    aheadRoom < toEnd &&
    member.leg.speedPxPerS * slowing <= leader.leg.speedPxPerS
  ) {
    // Slowed to a slower pet's pace behind it: stop there, so the wait decides whether to turn back.
    return { ...member, pause: 'meet', pauseLeftMs: PET_PERCH_MEET_MS }
  }
  const movePx = airborne
    ? ((member.leg.speedPxPerS * dtMs) / 1000 / (member.hops ? PET_PERCH_HOP_AIR : 1)) *
      slowing *
      easing
    : 0
  if (aheadRoom <= movePx && aheadRoom < toEnd) {
    const stepPx = Math.max(0, aheadRoom)
    return {
      ...member,
      x: member.x + direction * stepPx,
      leg: { ...member.leg, leftPx: member.leg.leftPx - stepPx },
      pause: 'meet',
      pauseLeftMs: PET_PERCH_MEET_MS
    }
  }
  if (toEnd <= movePx) {
    return comeToRest({ ...member, x: member.x + direction * Math.max(0, toEnd) }, gait, random)
  }
  return {
    ...member,
    x: member.x + direction * movePx,
    leg: { ...member.leg, leftPx: member.leg.leftPx - movePx },
    strideMs: member.strideMs + dtMs
  }
}

/** Moves every walking pet by `dtMs` on the shared edge. Each walks a leg of its gait, slowing into ends and other
 *  pets, then rests (or naps once calm long enough), sometimes taking a short action while only it acts; it turns
 *  and settles before walking the other way, hops along when it has no direction rows, and stops 0.5 s when another
 *  pet is in its way before one of them turns. Pets keep PET_TROUPE_GAP_PX between footprints, and nobody walks
 *  while the edge has no room. */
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
  const next: PetTroupeMember[] = []
  for (const member of start) {
    // Each pet sees who already started acting this step, so two never start together.
    next.push(advanceMember(member, [...next, ...start.slice(next.length + 1)], dtMs, edge, random))
  }
  return next
}

/** True while the pet is crossing the edge rather than standing. */
export function petTroupeMoving(member: PetTroupeMember): boolean {
  return member.gait !== null && member.pause === null && member.leg !== null
}

/** Time until this pet's pose may next change while it stands: its pause ending, a look turning its head, or its
 *  next random action falling due; Infinity for a pet that stands for good. */
export function petTroupeNextChangeMs(member: PetTroupeMember): number {
  if (member.gait === null || member.pause === null) {
    return Infinity
  }
  if (member.pause === 'look') {
    const look = PET_PERCH_ACTION_MS.look
    for (const boundary of [look * 0.75, look * 0.3]) {
      if (member.pauseLeftMs > boundary) {
        return member.pauseLeftMs - boundary
      }
    }
  }
  const action =
    member.pause === 'rest' && member.gait.actions
      ? Math.max(0, member.nextActionAtMs - member.ageMs)
      : Infinity
  return Math.min(member.pauseLeftMs, action)
}
