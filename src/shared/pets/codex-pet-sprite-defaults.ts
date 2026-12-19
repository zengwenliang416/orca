import type { CustomPet, PetLookDirections, SpriteAnimation } from './pet-types'

/** Mirror Codex CLI tui/src/pets so main import defaults and renderer legacy-upgrade fingerprints agree. */

export const CODEX_PET_SPRITESHEET_PATH = 'spritesheet.webp'
export const CODEX_PET_FRAME = { width: 192, height: 208 } as const
export const CODEX_PET_DEFAULT_ANIMATION = 'idle'
export const CODEX_PET_DEFAULT_FPS = 8
// Codex sheets are 8 columns wide (its widest rows run 8 frames).
export const CODEX_PET_DEFAULT_COLUMNS = 8

// As Codex animates pets: the final frame holds finalMs, others frameMs.
function appStateDurations(frames: number, frameMs: number, finalMs: number): number[] {
  return Array.from({ length: frames }, (_, i) => (i === frames - 1 ? finalMs : frameMs))
}

export const CODEX_PET_ANIMATIONS: Record<string, SpriteAnimation> = {
  idle: { row: 0, frames: 6, frameDurationsMs: [1680, 660, 660, 840, 840, 1920] },
  'running-right': { row: 1, frames: 8, frameDurationsMs: appStateDurations(8, 120, 220) },
  'running-left': { row: 2, frames: 8, frameDurationsMs: appStateDurations(8, 120, 220) },
  waving: { row: 3, frames: 4, frameDurationsMs: appStateDurations(4, 140, 280) },
  jumping: { row: 4, frames: 5, frameDurationsMs: appStateDurations(5, 140, 280) },
  failed: { row: 5, frames: 8, frameDurationsMs: appStateDurations(8, 140, 240) },
  waiting: { row: 6, frames: 6, frameDurationsMs: appStateDurations(6, 150, 260) },
  running: { row: 7, frames: 6, frameDurationsMs: appStateDurations(6, 120, 220) },
  review: { row: 8, frames: 6, frameDurationsMs: appStateDurations(6, 150, 280) }
}

/** Bake explicit fps as durations (preferred by SpriteFrame), honoring uniform timing while distinguishing these bundles from legacy no-duration fingerprints. */
export function codexAnimationsAtUniformFps(fps: number): Record<string, SpriteAnimation> {
  const frameMs = 1000 / fps
  return Object.fromEntries(
    Object.entries(CODEX_PET_ANIMATIONS).map(([name, { row, frames }]) => [
      name,
      { row, frames, frameDurationsMs: Array.from({ length: frames }, () => frameMs) }
    ])
  )
}

export type CustomPetSprite = NonNullable<CustomPet['sprite']>

/** Codex v1 sheets are 8×9: the nine animation rows only. */
export const CODEX_PET_V1_GRID = { columns: 8, rows: 9 } as const

/** The full sprite of a Codex v1 sheet with Codex timing, for sheets shipped without a manifest import. */
export function codexV1Sprite(): CustomPetSprite {
  const { columns, rows } = CODEX_PET_V1_GRID
  return {
    frameWidth: CODEX_PET_FRAME.width,
    frameHeight: CODEX_PET_FRAME.height,
    columns,
    rows,
    sheetWidth: CODEX_PET_FRAME.width * columns,
    sheetHeight: CODEX_PET_FRAME.height * rows,
    fps: CODEX_PET_DEFAULT_FPS,
    defaultAnimation: CODEX_PET_DEFAULT_ANIMATION,
    animations: { ...CODEX_PET_ANIMATIONS }
  }
}

/** Codex v2 sheets (`spriteVersionNumber: 2`) are 8×11: the nine animation rows, then 16 look directions. */
export const CODEX_PET_V2_SPRITE_VERSION = 2
export const CODEX_PET_V2_GRID = { columns: 8, rows: 11 } as const
export const CODEX_PET_V2_LOOK_DIRECTIONS: PetLookDirections = { firstRow: 9, count: 16 }

export function isCodexV2Grid(grid: { columns: number; rows: number }): boolean {
  return grid.columns === CODEX_PET_V2_GRID.columns && grid.rows === CODEX_PET_V2_GRID.rows
}

/** The full sprite of a Codex v2 sheet with Codex timing, for sheets shipped without a manifest import. */
export function codexV2Sprite(): CustomPetSprite {
  const { columns, rows } = CODEX_PET_V2_GRID
  return {
    frameWidth: CODEX_PET_FRAME.width,
    frameHeight: CODEX_PET_FRAME.height,
    columns,
    rows,
    sheetWidth: CODEX_PET_FRAME.width * columns,
    sheetHeight: CODEX_PET_FRAME.height * rows,
    fps: CODEX_PET_DEFAULT_FPS,
    defaultAnimation: CODEX_PET_DEFAULT_ANIMATION,
    animations: { ...CODEX_PET_ANIMATIONS },
    lookDirections: CODEX_PET_V2_LOOK_DIRECTIONS
  }
}

/** A Codex-layout 8×11 sheet saved before its look rows were read: frame size and every animation's row and frame
 *  count match Codex, whatever the timing. */
function isUnmarkedCodexV2Sprite(sprite: CustomPetSprite): boolean {
  const animations = sprite.animations
  if (
    sprite.lookDirections ||
    !animations ||
    !isCodexV2Grid(sprite) ||
    sprite.frameWidth !== CODEX_PET_FRAME.width ||
    sprite.frameHeight !== CODEX_PET_FRAME.height
  ) {
    return false
  }
  const names = Object.keys(CODEX_PET_ANIMATIONS)
  return (
    Object.keys(animations).length === names.length &&
    names.every((name) => {
      const anim = animations[name]
      const preset = CODEX_PET_ANIMATIONS[name]
      return !!anim && anim.row === preset.row && anim.frames === preset.frames
    })
  )
}

/** Match the complete legacy 192x208, 8-wide, flat-8fps, idle-default nine-animation fingerprint without durations; avoid retiming hand-authored lookalikes. Own durations opt out. Ignore row count/sheet height so 11-row v2 sheets still upgrade. */
function isLegacyCodexSprite(sprite: CustomPetSprite): boolean {
  const animations = sprite.animations
  if (
    !animations ||
    sprite.fps !== CODEX_PET_DEFAULT_FPS ||
    sprite.frameWidth !== CODEX_PET_FRAME.width ||
    sprite.frameHeight !== CODEX_PET_FRAME.height ||
    sprite.columns !== CODEX_PET_DEFAULT_COLUMNS ||
    sprite.defaultAnimation !== CODEX_PET_DEFAULT_ANIMATION
  ) {
    return false
  }
  const names = Object.keys(animations)
  if (names.length !== Object.keys(CODEX_PET_ANIMATIONS).length) {
    return false
  }
  return names.every((name) => {
    const anim = animations[name]
    const preset = CODEX_PET_ANIMATIONS[name]
    // Guard untrusted animation entries so corrupt persisted data cannot throw during render.
    return (
      !!preset &&
      !!anim &&
      anim.row === preset.row &&
      anim.frames === preset.frames &&
      anim.frameDurationsMs === undefined
    )
  })
}

/** Upgrade legacy flat-8fps imports at render time only; never rewrite persisted data, preserving downgrade reversibility. */
export function applyCodexSpriteTimingDefaults(sprite: CustomPetSprite): CustomPetSprite {
  if (!isLegacyCodexSprite(sprite)) {
    return sprite
  }
  return { ...sprite, animations: { ...CODEX_PET_ANIMATIONS } }
}

/** Give v2 sheets imported before look rows were read their look directions at render time, without re-import. */
export function applyCodexLookDefaults(sprite: CustomPetSprite): CustomPetSprite {
  if (!isUnmarkedCodexV2Sprite(sprite)) {
    return sprite
  }
  return { ...sprite, lookDirections: CODEX_PET_V2_LOOK_DIRECTIONS }
}
