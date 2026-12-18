import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { appStoreActions } from '@/store/actions'
import { useWindowActive } from '@/lib/window-activity/use-window-active'
import type { PetAgentActivity } from './pet-agent-roster'
import type { PetOverlayPosition } from './usePetOverlayPosition'
import { usePetPointerInteraction, type PetPointerInteraction } from './usePetPointerInteraction'
import {
  petPerchFitSize,
  petPerchLane,
  petPerchPosition,
  petPerchTrackWidth,
  shouldPetPerchWalk,
  type PetPerchRect,
  type PetSpriteBox
} from './pet-composer-perch'
import {
  advancePetPerchWalk,
  petPerchGait,
  petPerchInitialWalk,
  petPerchMoving,
  petPerchShownFacing,
  type PetPerchGait,
  type PetPerchWalk
} from './pet-perch-walk'
import type { PetStride } from './pet-agent-state'

// A frame after a stall must not teleport the pet across the composer.
const MAX_FRAME_DT_MS = 100

// Layout size, not the bob transform, so the box stays still while the sprite bobs.
function usePetSpriteBox(): [PetSpriteBox | null, (element: HTMLElement | null) => void] {
  const [element, setElement] = useState<HTMLElement | null>(null)
  const [box, setBox] = useState<PetSpriteBox | null>(null)
  useEffect(() => {
    if (!element) {
      return
    }
    const observer = new ResizeObserver(() => {
      setBox((prev) =>
        prev?.width === element.offsetWidth && prev.height === element.offsetHeight
          ? prev
          : { width: element.offsetWidth, height: element.offsetHeight }
      )
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [element])
  return [box, setElement]
}

function newestPerchRect(rects: Readonly<Record<string, PetPerchRect>>): PetPerchRect | null {
  return Object.values(rects).at(-1) ?? null
}

// One rAF loop runs only while a gait is given; it is the walk's only writer and commits per whole pixel or phase change.
function usePetPerchWalkLoop(
  initial: PetPerchWalk,
  gait: PetPerchGait | null,
  hops: boolean,
  trackPx: number,
  setWalk: Dispatch<SetStateAction<PetPerchWalk>>
): void {
  const walkRef = useRef(initial)
  useEffect(() => {
    if (!gait) {
      return
    }
    let raf = 0
    let last: number | null = null
    let committed = walkRef.current
    const tick = (now: number): void => {
      const dt = last === null ? 0 : Math.min(now - last, MAX_FRAME_DT_MS)
      last = now
      const next = advancePetPerchWalk(walkRef.current, dt, trackPx, gait, Math.random, hops)
      walkRef.current = next
      if (
        next.pause !== committed.pause ||
        next.target !== committed.target ||
        petPerchShownFacing(next) !== petPerchShownFacing(committed) ||
        Math.abs(next.t - committed.t) * trackPx >= 1
      ) {
        committed = next
        setWalk(next)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      setWalk(walkRef.current)
    }
  }, [gait, hops, trackPx, setWalk])
}

/** This pet's place among the pets shown together, in roster order. */
export type PetSlot = { index: number; count: number }

export type PetPerchedPointer = {
  // The composer edge the pets stand on; null when perching is off or no focused composer is shown.
  perchRect: PetPerchRect | null
  // The overlay size: the chosen size, shrunk while perched so every pet fits on the edge.
  size: number
  // Width of this pet's stretch of the edge while perched, so its label stays inside it; null when floating.
  laneWidth: number | null
  // How the pet carries itself on the edge: the way it faces, whether it is walking, and what it stops to do.
  stride: PetStride
  // Main's report that this window is in front; motion pauses while it is not.
  windowActive: boolean
  pointer: PetPointerInteraction & { position: { x: number; y: number } }
  // Attach to the drawn sprite box so the perch stands the sprite, not its overlay square, on the edge.
  spriteRef: (element: HTMLElement | null) => void
}

/** Places a pet on its own stretch of the focused composer's top edge while perching is on, else beside the others
 *  at the dropped position; walks it only while `shouldPetPerchWalk` holds; dragging any pet turns perching off and
 *  moves the shared dropped position. */
export function usePetPerchedPointer({
  size: chosenSize,
  activity,
  slot,
  directional,
  dropped,
  documentVisible,
  reducedMotion
}: {
  size: number
  activity: PetAgentActivity
  slot: PetSlot
  // The sprite shows direction through running-left/right rows; other pets hop along instead of gliding.
  directional: boolean
  dropped: PetOverlayPosition
  documentVisible: boolean
  reducedMotion: boolean
}): PetPerchedPointer {
  const perchOn = useAppStoreKey('petPerchOnComposer')
  const newestRect = useAppStoreKey('petPerchComposerRects', newestPerchRect)
  const perchRect = perchOn ? newestRect : null
  const size = perchRect ? petPerchFitSize(perchRect, slot.count, chosenSize) : chosenSize
  const lane = perchRect ? petPerchLane(perchRect, slot.index, slot.count) : null
  const [measuredSprite, spriteRef] = usePetSpriteBox()
  const sprite = measuredSprite ?? { width: size, height: size }
  const trackPx = lane ? petPerchTrackWidth(lane, sprite) : 0
  const [initialWalk] = useState(() => petPerchInitialWalk(slot.index))
  const [walk, setWalk] = useState(initialWalk)
  const offsetX = slot.index * chosenSize
  const position = lane
    ? petPerchPosition(lane, size, sprite, walk.t)
    : { x: Math.max(0, dropped.position.x - offsetX), y: dropped.position.y }
  const pointer = usePetPointerInteraction(position, (next) => {
    if (perchRect) {
      appStoreActions.setPetPerchOnComposer(false)
    }
    dropped.moveTo({ x: next.x + offsetX, y: next.y })
  })
  const windowActive = useWindowActive(true)
  const walking =
    lane !== null &&
    shouldPetPerchWalk({
      activity,
      dragging: pointer.dragging,
      hovering: pointer.hovering,
      documentVisible,
      windowActive,
      reducedMotion,
      trackPx
    })
  const gait = walking ? petPerchGait(activity) : null
  usePetPerchWalkLoop(initialWalk, gait, !directional, trackPx, setWalk)
  return {
    perchRect,
    size,
    laneWidth: lane ? Math.floor(lane.width) : null,
    stride: {
      facing: lane ? petPerchShownFacing(walk) : 'right',
      moving: walking && petPerchMoving(walk),
      pause: walking ? walk.pause : null,
      hopMs: gait && !directional ? gait.hopMs : null
    },
    windowActive,
    pointer: { ...pointer, position },
    spriteRef
  }
}
