import type { PetAgentActivity } from './pet-agent-roster'
import { petPerchGait } from './pet-perch-walk'

type ViewportRect = { left: number; top: number; width: number; height: number }

/** A horizontal stretch of the edge that something floating just above the composer covers. */
export type PetPerchObstacle = { left: number; right: number }

/** A chat composer's top edge in viewport CSS pixels, and the stretches of it things float over. */
export type PetPerchRect = {
  left: number
  top: number
  width: number
  obstacles: readonly PetPerchObstacle[]
}

/** Things that float just above the composer, where a pet must not stand: the worker pill ("2 failed" and the
 *  like) and the jump-to-latest button. */
export const PET_PERCH_OBSTACLE_SELECTOR = '[data-worker-dock-pill],[data-native-chat-jump-latest]'

/** How far above the edge a floating thing still counts as in the pets' way. */
const OBSTACLE_BAND_PX = 120

/** The stretches of `edge` that the given floating boxes cover: a box counts when it sits within the band just above
 *  the edge and overlaps it sideways; overlapping stretches merge. */
export function perchObstacles(
  edge: { left: number; top: number; width: number },
  boxes: readonly ViewportRect[]
): PetPerchObstacle[] {
  const right = edge.left + edge.width
  const spans = boxes
    .filter(
      (box) =>
        box.width > 0 &&
        box.height > 0 &&
        box.top + box.height > edge.top - OBSTACLE_BAND_PX &&
        box.top < edge.top + 4 &&
        box.left < right &&
        box.left + box.width > edge.left
    )
    .map((box) => ({
      left: Math.max(edge.left, box.left),
      right: Math.min(right, box.left + box.width)
    }))
    .sort((a, b) => a.left - b.left)
  const merged: PetPerchObstacle[] = []
  for (const span of spans) {
    const last = merged.at(-1)
    if (last && span.left <= last.right) {
      merged[merged.length - 1] = { left: last.left, right: Math.max(last.right, span.right) }
    } else {
      merged.push(span)
    }
  }
  return merged
}

export function samePerchRect(a: PetPerchRect | undefined, b: PetPerchRect): boolean {
  return (
    a !== undefined &&
    a.left === b.left &&
    a.top === b.top &&
    a.width === b.width &&
    a.obstacles.length === b.obstacles.length &&
    a.obstacles.every((o, i) => o.left === b.obstacles[i].left && o.right === b.obstacles[i].right)
  )
}

/** Smallest a pet shrinks to share a short composer; below this the pets overlap rather than vanish. */
export const PET_PERCH_MIN_SIZE = 24

/** The edge on top of the composer's whole stack: the tray rows above it when any show, else the composer column
 *  (its notices, joined card and box). Null when the composer is not laid out, or when the edge lies outside
 *  `visible` (the dock's box, which clips its rows once it scrolls). */
export function composerStackPerchEdge(
  composerColumn: ViewportRect,
  trayColumn: ViewportRect | null,
  visible: ViewportRect | null
): PetPerchRect | null {
  if (composerColumn.width <= 0 || composerColumn.height <= 0) {
    return null
  }
  const trayShown = trayColumn !== null && trayColumn.height > 0
  const top = trayShown ? Math.min(trayColumn.top, composerColumn.top) : composerColumn.top
  // Sub-pixel layout can put an unclipped edge a fraction above the dock's top.
  if (visible && (top < visible.top - 0.5 || top > visible.top + visible.height)) {
    return null
  }
  return { left: composerColumn.left, top, width: composerColumn.width, obstacles: [] }
}

/** The overlay size that lets `count` pets fit side by side on the edge, never above the chosen size. */
export function petPerchFitSize(rect: PetPerchRect, count: number, size: number): number {
  const lane = Math.floor(rect.width / Math.max(1, count))
  return Math.max(PET_PERCH_MIN_SIZE, Math.min(size, lane))
}

/** The pet's drawn box inside its `size` square overlay, which keeps it right-aligned and vertically centred. */
export type PetSpriteBox = { width: number; height: number }

/** How a pet holds the composer's top edge: `walk` strolls along it; `still` lies on it in its own slot, its bottom
 *  tucked under the edge, and never walks or turns. */
export type PetPerchStyle = 'walk' | 'still'

/** Share of a still pet's drawn height that sits below the edge, hidden as if under the composer. */
export const PET_STILL_PERCH_SINK = 0.06

/** Clips what a pet lying on the edge reaches below it, as if tucked under the composer; nothing for other pets. */
export function petTuckClipPath(tuckedPx: number | null): string | undefined {
  return tuckedPx === null ? undefined : `inset(-100vh -100vw ${tuckedPx}px -100vw)`
}

export type PetPerchWalkGate = {
  perch: PetPerchStyle
  activity: PetAgentActivity
  dragging: boolean
  hovering: boolean
}

/** Walk only for a walking pet, in an activity with a gait, while nobody holds or hovers it; the troupe clock also
 *  holds every pet still while motion is not allowed or the edge has no room. */
export function shouldPetPerchWalk(gate: PetPerchWalkGate): boolean {
  return (
    gate.perch === 'walk' &&
    petPerchGait(gate.activity) !== null &&
    !gate.dragging &&
    !gate.hovering
  )
}
