import type { PetDragAnimation } from './pet-agent-state'
import type { PetAgentActivity } from './pet-agent-roster'

/** A chat composer's top edge in viewport CSS pixels. */
export type PetPerchRect = { left: number; top: number; width: number }

/** Where the pet is along the edge (0 = left end, 1 = right end), where it is heading, and how long it still rests. */
export type PetPerchWalk = { t: number; target: number | null; pauseLeftMs: number }

/** How fast a pet crosses its stretch of the composer and how long it rests at each end. */
export type PetPerchGait = { speedPxPerS: number; pauseMs: number }

export const PET_PERCH_WALK_SPEED_PX_PER_S = 28
export const PET_PERCH_PAUSE_MS = 2400

const PET_PERCH_GAITS: Record<PetAgentActivity, PetPerchGait | null> = {
  idle: { speedPxPerS: PET_PERCH_WALK_SPEED_PX_PER_S, pauseMs: PET_PERCH_PAUSE_MS },
  thinking: { speedPxPerS: 14, pauseMs: 1600 },
  running: { speedPxPerS: 84, pauseMs: 400 },
  singing: null,
  waiting: null,
  review: null,
  dancing: null
}

/** Strolling while idle, a slow walk while thinking, a run while acting; other activities stand still. */
export function petPerchGait(activity: PetAgentActivity): PetPerchGait | null {
  return PET_PERCH_GAITS[activity]
}

/** Smallest a pet shrinks to share a short composer; below this the pets overlap rather than vanish. */
export const PET_PERCH_MIN_SIZE = 24

export const PET_PERCH_INITIAL_WALK: PetPerchWalk = {
  t: 1,
  target: null,
  pauseLeftMs: PET_PERCH_PAUSE_MS
}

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

/** Equal stretches of the edge, one per pet in order, so each pet walks only its own and none overlap. */
export function petPerchLane(rect: PetPerchRect, index: number, count: number): PetPerchRect {
  const width = rect.width / Math.max(1, count)
  return { left: rect.left + index * width, top: rect.top, width }
}

/** The overlay size that lets `count` pets fit side by side on the edge, never above the chosen size. */
export function petPerchFitSize(rect: PetPerchRect, count: number, size: number): number {
  const lane = Math.floor(rect.width / Math.max(1, count))
  return Math.max(PET_PERCH_MIN_SIZE, Math.min(size, lane))
}

/** The pet's drawn box inside its `size` square overlay, which keeps it right-aligned and vertically centred. */
export type PetSpriteBox = { width: number; height: number }

/** Horizontal room the sprite can walk: the edge minus the sprite's width, never negative. */
export function petPerchTrackWidth(rect: PetPerchRect, sprite: PetSpriteBox): number {
  return Math.max(0, rect.width - sprite.width)
}

/** Top-left of the `size` overlay that stands `sprite` on `rect`'s top edge at fraction `t`, inside the edge's width
 *  and with the sprite below the viewport top. The overlay keeps its usual alignment, so leaving the perch moves no pixel. */
export function petPerchPosition(
  rect: PetPerchRect,
  size: number,
  sprite: PetSpriteBox,
  t: number
): { x: number; y: number } {
  const clampedT = Math.min(1, Math.max(0, t))
  const spriteLeft = rect.left + clampedT * petPerchTrackWidth(rect, sprite)
  const spriteTop = Math.max(0, rect.top - sprite.height)
  return {
    x: spriteLeft - (size - sprite.width),
    y: spriteTop - (size - sprite.height) / 2
  }
}

/** The end of the edge farther from `t`, so each walk crosses the composer. */
export function nextPetPerchTarget(t: number): number {
  return t < 0.5 ? 1 : 0
}

/** Rests, then walks toward the far end at the gait's speed; a track with no room leaves the walk unchanged. */
export function advancePetPerchWalk(
  walk: PetPerchWalk,
  dtMs: number,
  trackPx: number,
  gait: PetPerchGait
): PetPerchWalk {
  if (trackPx <= 0) {
    return walk
  }
  if (walk.target === null) {
    const pauseLeftMs = walk.pauseLeftMs - dtMs
    return pauseLeftMs > 0
      ? { ...walk, pauseLeftMs }
      : { t: walk.t, target: nextPetPerchTarget(walk.t), pauseLeftMs: 0 }
  }
  const step = (gait.speedPxPerS * dtMs) / 1000 / trackPx
  const remaining = walk.target - walk.t
  if (Math.abs(remaining) <= step) {
    return { t: walk.target, target: null, pauseLeftMs: gait.pauseMs }
  }
  return { ...walk, t: walk.t + Math.sign(remaining) * step }
}

/** The running row for a walk in progress, or null while resting. */
export function petPerchWalkAnimation(walk: PetPerchWalk): PetDragAnimation {
  if (walk.target === null || walk.target === walk.t) {
    return null
  }
  return walk.target > walk.t ? 'running-right' : 'running-left'
}

export type PetPerchWalkGate = {
  activity: PetAgentActivity
  dragging: boolean
  hovering: boolean
  documentVisible: boolean
  windowActive: boolean
  reducedMotion: boolean
  trackPx: number
}

/** Walk only in an activity with a gait, undisturbed, shown, focused, with motion allowed and room on the edge;
 *  otherwise the pet stands still in its pose. */
export function shouldPetPerchWalk(gate: PetPerchWalkGate): boolean {
  return (
    petPerchGait(gate.activity) !== null &&
    !gate.dragging &&
    !gate.hovering &&
    gate.documentVisible &&
    gate.windowActive &&
    !gate.reducedMotion &&
    gate.trackPx > 0
  )
}
