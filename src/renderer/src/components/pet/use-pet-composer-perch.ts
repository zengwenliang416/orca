import { useEffect, useLayoutEffect, useState } from 'react'
import { appStoreActions } from '@/store/actions'
import type { PetAgentActivity } from './pet-agent-roster'
import type { PetOverlayPosition } from './usePetOverlayPosition'
import { usePetPointerInteraction, type PetPointerInteraction } from './usePetPointerInteraction'
import {
  PET_STILL_PERCH_SINK,
  petPerchFitSize,
  shouldPetPerchWalk,
  type PetPerchRect,
  type PetPerchStyle,
  type PetSpriteBox
} from './pet-composer-perch'
import { petPerchBusyness, petPerchGait, petPerchHopMs } from './pet-perch-walk'
import type { PetTroupeClock, PetTroupePose } from './pet-troupe-clock'
import type { PetStride } from './pet-agent-state'

// Layout size, not the bob transform, so the box stays still while the sprite bobs.
function useMeasuredBox(): [PetSpriteBox | null, (element: HTMLElement | null) => void] {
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

/** This pet's place among the pets shown together, in roster order, and its key in the troupe. */
export type PetSlot = { key: string; index: number; count: number }

export type PetPerchedPointer = {
  // The overlay size: the chosen size, shrunk while perched so every pet fits on the edge.
  size: number
  // How the pet carries itself on the edge: the way it faces, whether it is walking, and what it stops to do.
  stride: PetStride
  pointer: PetPointerInteraction & { position: { x: number; y: number } }
  // While perched, the troupe clock writes the overlay's transform; floating, React places it.
  perched: boolean
  // Perched and lying still: how far the drawn box reaches below the edge, to be clipped there; null otherwise.
  tuckedPx: number | null
  overlayRef: (element: HTMLElement | null) => void
  // Attach to the drawn sprite box so the perch stands the sprite, not its overlay square, on the edge.
  spriteRef: (element: HTMLElement | null) => void
  // Attach to the state badge so any overhang past the sprite counts toward the pet's footprint on the edge.
  badgeRef: (element: HTMLElement | null) => void
}

const STANDING: PetTroupePose = { facing: 'right', moving: false, pause: null }

/** Casts the pet into the troupe on `perchRect` while perching is on, where the shared clock walks it; else places
 *  it beside the others at the dropped position. Dragging any pet turns perching off and moves the dropped position. */
export function usePetPerchedPointer({
  size: chosenSize,
  perch,
  activity,
  slot,
  directional,
  dropped,
  perchRect,
  clock
}: {
  size: number
  perch: PetPerchStyle
  activity: PetAgentActivity
  slot: PetSlot
  // The sprite shows direction through running-left/right rows; other pets hop along instead of gliding.
  directional: boolean
  dropped: PetOverlayPosition
  perchRect: PetPerchRect | null
  clock: PetTroupeClock
}): PetPerchedPointer {
  const perched = perchRect !== null
  const size = perchRect ? petPerchFitSize(perchRect, slot.count, chosenSize) : chosenSize
  const [measuredSprite, spriteRef] = useMeasuredBox()
  const [badge, badgeRef] = useMeasuredBox()
  const [overlay, overlayRef] = useState<HTMLElement | null>(null)
  const sprite = measuredSprite ?? { width: size, height: size }
  const reach = Math.max(0, ((badge?.width ?? 0) - sprite.width) / 2)
  const [pose, setPose] = useState<PetTroupePose>(STANDING)
  const offsetX = slot.index * chosenSize
  const floating = { x: Math.max(0, dropped.position.x - offsetX), y: dropped.position.y }
  const position = (perched ? clock.overlayPositionOf(slot.key) : null) ?? floating
  const pointer = usePetPointerInteraction(position, (next) => {
    if (perched) {
      appStoreActions.setPetPerchOnComposer(false)
    }
    dropped.moveTo({ x: next.x + offsetX, y: next.y })
  })
  const still = perch === 'still'
  const sinkPx = still ? Math.round(sprite.height * PET_STILL_PERCH_SINK) : 0
  const walks = shouldPetPerchWalk({
    perch,
    activity,
    dragging: pointer.dragging,
    hovering: pointer.hovering
  })
  const gait = walks ? petPerchGait(activity) : null
  useLayoutEffect(() => {
    if (!perched || !overlay) {
      return
    }
    clock.cast(slot.key, {
      order: slot.index,
      spec: {
        key: slot.key,
        width: sprite.width,
        reach,
        gait,
        busy: petPerchBusyness(activity),
        hops: !directional,
        ...(still ? { still: true as const } : {})
      },
      size,
      height: sprite.height,
      sinkPx,
      element: overlay,
      onPose: setPose
    })
  }, [
    clock,
    perched,
    overlay,
    slot.key,
    slot.index,
    sprite.width,
    sprite.height,
    reach,
    gait,
    activity,
    directional,
    still,
    sinkPx,
    size
  ])
  useLayoutEffect(() => {
    if (!perched || !overlay) {
      return
    }
    return () => {
      clock.release(slot.key)
      overlay.style.transform = ''
      overlay.style.transition = ''
      setPose(STANDING)
    }
  }, [clock, perched, overlay, slot.key])
  return {
    size,
    stride: {
      facing: perched ? pose.facing : 'right',
      moving: perched && gait !== null && pose.moving,
      pause: perched && gait !== null ? pose.pause : null,
      hopMs: gait && !directional ? petPerchHopMs(gait.speedPxPerS[0]) : null
    },
    pointer: { ...pointer, position },
    perched,
    tuckedPx: perched && still ? sinkPx : null,
    overlayRef,
    spriteRef,
    badgeRef
  }
}
