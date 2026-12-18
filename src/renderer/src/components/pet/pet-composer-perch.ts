import type { PetAgentActivity } from './pet-agent-roster'
import { petPerchGait } from './pet-perch-walk'

/** A chat composer's top edge in viewport CSS pixels. */
export type PetPerchRect = { left: number; top: number; width: number }

/** Smallest a pet shrinks to share a short composer; below this the pets overlap rather than vanish. */
export const PET_PERCH_MIN_SIZE = 24

type ViewportRect = { left: number; top: number; width: number; height: number }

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
  return { left: composerColumn.left, top, width: composerColumn.width }
}

/** The overlay size that lets `count` pets fit side by side on the edge, never above the chosen size. */
export function petPerchFitSize(rect: PetPerchRect, count: number, size: number): number {
  const lane = Math.floor(rect.width / Math.max(1, count))
  return Math.max(PET_PERCH_MIN_SIZE, Math.min(size, lane))
}

/** The pet's drawn box inside its `size` square overlay, which keeps it right-aligned and vertically centred. */
export type PetSpriteBox = { width: number; height: number }

export type PetPerchWalkGate = {
  activity: PetAgentActivity
  dragging: boolean
  hovering: boolean
}

/** Walk only in an activity with a gait while nobody holds or hovers the pet; the troupe clock also holds every pet
 *  still while motion is not allowed or the edge has no room. */
export function shouldPetPerchWalk(gate: PetPerchWalkGate): boolean {
  return petPerchGait(gate.activity) !== null && !gate.dragging && !gate.hovering
}
