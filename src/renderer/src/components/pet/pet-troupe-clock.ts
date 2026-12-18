import {
  PET_PERCH_STOP_MS,
  petPerchShownFacing,
  type PetFacing,
  type PetPerchPause
} from './pet-perch-walk'
import {
  advancePetTroupe,
  petTroupeHasRoom,
  petTroupeMoving,
  type PetTroupeMember,
  type PetTroupeSpec
} from './pet-troupe'
import { placePetTroupe } from './pet-troupe-placement'

/** How a pet stands on the edge, which its actor renders: the way it faces, whether it walks, what it stops for. */
export type PetTroupePose = { facing: PetFacing; moving: boolean; pause: PetPerchPause | null }

/** The edge with its top, which places the pets vertically. */
export type PetTroupeStage = { left: number; top: number; width: number }

/** A pet's part in the troupe: its order, spec and drawn geometry, where to write its position, and how to tell its
 *  actor about a new pose. */
export type PetTroupeCast = {
  order: number
  spec: PetTroupeSpec
  // The overlay square and the drawn box inside it, which sits right-aligned and vertically centred.
  size: number
  height: number
  element: HTMLElement
  onPose: (pose: PetTroupePose) => void
}

export type PetTroupeClock = {
  cast: (key: string, cast: PetTroupeCast) => void
  release: (key: string) => void
  setStage: (stage: PetTroupeStage | null) => void
  setMotion: (allowed: boolean) => void
  /** The overlay's top-left for a placed pet, so a drag starts from where the pet is drawn. */
  overlayPositionOf: (key: string) => { x: number; y: number } | null
  dispose: () => void
}

export type PetTroupeClockHost = {
  now: () => number
  random: () => number
  requestFrame: (callback: (now: number) => void) => number
  cancelFrame: (handle: number) => void
  setTimer: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>
  clearTimer: (handle: ReturnType<typeof setTimeout>) => void
}

// A frame after a stall must not teleport a pet across the composer.
const MAX_MOVING_DT_MS = 100
// Pets eased to a new spot when the troupe changes, instead of jumping there.
const LAYOUT_EASE = 'transform 400ms ease-out'

/** With no room to walk, a pet does its activity in place rather than resting on the walk. */
function poseOf(member: PetTroupeMember, roomy: boolean): PetTroupePose {
  return {
    facing: petPerchShownFacing(member),
    moving: roomy && petTroupeMoving(member),
    pause: roomy && member.gait !== null ? member.pause : null
  }
}

function samePose(a: PetTroupePose | undefined, b: PetTroupePose): boolean {
  return a !== undefined && a.facing === b.facing && a.moving === b.moving && a.pause === b.pause
}

/** Time until a resting member's pose next changes: its pause ending, or a look around turning its head. */
function untilPoseChange(member: PetTroupeMember): number {
  if (member.pause === 'look') {
    const look = PET_PERCH_STOP_MS.look
    for (const boundary of [look * 0.75, look * 0.3]) {
      if (member.pauseLeftMs > boundary) {
        return member.pauseLeftMs - boundary
      }
    }
  }
  return member.pauseLeftMs
}

/** One clock for every pet on the edge: a single animation frame loop while any pet walks, a timer while all are
 *  stopped, nothing while motion is held. Positions go straight to each pet's transform; actors hear only pose
 *  changes. Resuming after a hold starts from where pets stood, with no catch-up. */
export function createPetTroupeClock(host: PetTroupeClockHost): PetTroupeClock {
  const casts = new Map<string, PetTroupeCast>()
  let members = new Map<string, PetTroupeMember>()
  const poses = new Map<string, PetTroupePose>()
  let stage: PetTroupeStage | null = null
  let motion = false
  let frame: number | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let last: number | null = null

  const overlayPosition = (key: string): { x: number; y: number } | null => {
    const member = members.get(key)
    const cast = casts.get(key)
    if (!member || !cast || !stage) {
      return null
    }
    const spriteTop = Math.max(0, stage.top - cast.height)
    return {
      x: member.x - (cast.size - member.width),
      y: spriteTop - (cast.size - cast.height) / 2
    }
  }

  const write = (ease: boolean): void => {
    const roomy = stage !== null && petTroupeHasRoom([...members.values()], stage)
    for (const [key, member] of members) {
      const cast = casts.get(key)
      const position = overlayPosition(key)
      if (!cast || !position) {
        continue
      }
      cast.element.style.transition = ease ? LAYOUT_EASE : 'none'
      cast.element.style.transform = `translate3d(${position.x}px, ${position.y}px, 0)`
      const pose = poseOf(member, roomy)
      if (!samePose(poses.get(key), pose)) {
        poses.set(key, pose)
        cast.onPose(pose)
      }
    }
  }

  const stop = (): void => {
    if (frame !== null) {
      host.cancelFrame(frame)
      frame = null
    }
    if (timer !== null) {
      host.clearTimer(timer)
      timer = null
    }
  }

  const step = (now: number): void => {
    if (!stage) {
      return
    }
    const moving = [...members.values()].some(petTroupeMoving)
    const elapsed = last === null ? 0 : now - last
    last = now
    const next = advancePetTroupe(
      [...members.values()],
      moving ? Math.min(elapsed, MAX_MOVING_DT_MS) : elapsed,
      stage,
      host.random
    )
    members = new Map(next.map((m) => [m.key, m]))
    write(false)
  }

  const schedule = (): void => {
    stop()
    const list = [...members.values()]
    if (!motion || !stage || !petTroupeHasRoom(list, stage) || !list.some((m) => m.gait !== null)) {
      last = null
      return
    }
    if (list.some(petTroupeMoving)) {
      frame = host.requestFrame((now) => {
        frame = null
        step(now)
        schedule()
      })
      return
    }
    const wait = Math.min(...list.filter((m) => m.gait !== null).map(untilPoseChange))
    if (last === null) {
      last = host.now()
    }
    timer = host.setTimer(
      () => {
        timer = null
        step(host.now())
        schedule()
      },
      Math.max(0, wait)
    )
  }

  const relayout = (): void => {
    if (!stage) {
      return
    }
    const ordered = [...casts.entries()].sort((a, b) => a[1].order - b[1].order)
    const placed = placePetTroupe(
      members,
      ordered.map(([, cast]) => cast.spec),
      stage,
      host.random
    )
    const moved = placed.some((m) => {
      const before = members.get(m.key)
      return before !== undefined && Math.abs(before.x - m.x) > 0.5
    })
    members = new Map(placed.map((m) => [m.key, m]))
    write(moved)
    last = null
    schedule()
  }

  return {
    cast: (key, cast) => {
      casts.set(key, cast)
      relayout()
    },
    release: (key) => {
      casts.delete(key)
      members.delete(key)
      poses.delete(key)
      relayout()
      if (casts.size === 0) {
        stop()
      }
    },
    setStage: (next) => {
      stage = next
      if (!next) {
        stop()
        members = new Map()
        poses.clear()
        return
      }
      relayout()
    },
    setMotion: (allowed) => {
      if (allowed === motion) {
        return
      }
      motion = allowed
      last = null
      schedule()
    },
    overlayPositionOf: overlayPosition,
    dispose: stop
  }
}
