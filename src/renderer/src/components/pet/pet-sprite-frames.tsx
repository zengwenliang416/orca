import { useEffect, useId, useMemo, useRef } from 'react'
import type { DetectedSpriteCacheEntry } from './pet-blob-cache'
import type { CustomPet } from '../../../../shared/pets/pet-types'
import type { PetSpriteCell, PetSpritePlay } from './pet-agent-state'
import { buildSpriteAnimationCss, buildSpriteSequenceCss } from './sprite-animation-css'

type Sprite = NonNullable<CustomPet['sprite']>

/** The cells and holds a play steps through once, or null for a looping row. A missing row plays the default on loop. */
function spriteSequence(
  sprite: Sprite,
  play: PetSpritePlay
): { cells: readonly PetSpriteCell[]; holdsMs: readonly number[] } | null {
  switch (play.kind) {
    case 'loop':
      return null
    case 'still':
      return { cells: [play.cell], holdsMs: [1] }
    case 'sequence':
      return play
    case 'once': {
      const anim = sprite.animations?.[play.row]
      if (!anim) {
        return null
      }
      const frames = Math.max(1, anim.frames)
      return {
        cells: Array.from({ length: frames }, (_, column) => ({ row: anim.row, column })),
        holdsMs:
          anim.frameDurationsMs?.length === frames
            ? anim.frameDurationsMs
            : Array.from({ length: frames }, () => 1000 / sprite.fps)
      }
    }
  }
}

// Step backgrounds across the resolved sprite row; pixelated rendering keeps fractional-scale edges crisp.
export function SpriteFrame({
  url,
  sprite,
  animate,
  scale,
  play,
  restartKey
}: {
  url: string
  sprite: Sprite
  animate: boolean
  // Source pixels to drawn pixels; fractional scales let any frame size fit the pet's drawn height.
  scale: number
  play: PetSpritePlay
  // Include in keyframes identity to restart same-row grabs at frame 0.
  restartKey: number
}): React.JSX.Element {
  const baseId = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const offset = (cell: PetSpriteCell): { x: number; y: number } => ({
    x: -(cell.column * sprite.frameWidth * scale),
    y: -(cell.row * sprite.frameHeight * scale)
  })
  const sequence = spriteSequence(sprite, play)
  let start: { x: number; y: number }
  let keyframesCss = ''
  let animationCss = 'none'
  if (sequence) {
    start = offset(sequence.cells[0] ?? { row: 0, column: 0 })
    if (sequence.cells.length > 1) {
      const cellsKey = sequence.cells.map((c) => `${c.row}x${c.column}`).join('-')
      ;({ keyframesCss, animationCss } = buildSpriteSequenceCss({
        keyframesId: `${baseId}-seq-${cellsKey}-${restartKey}`,
        offsets: sequence.cells.map(offset),
        holdsMs: sequence.holdsMs
      }))
    }
  } else {
    const name = play.kind === 'loop' ? play.row : undefined
    const anim =
      (name && sprite.animations?.[name]) ||
      (sprite.defaultAnimation && sprite.animations?.[sprite.defaultAnimation]) ||
      (sprite.animations ? Object.values(sprite.animations)[0] : undefined)
    const row = anim?.row ?? 0
    // steps(0) is invalid CSS; tolerate empty/invalid manifests with at least one frame.
    const frames = Math.max(1, anim?.frames ?? sprite.columns ?? 1)
    start = offset({ row, column: 0 })
    // Key by resolved track/grab generation so actual changes restart, but same-row fallbacks do not.
    ;({ keyframesCss, animationCss } = buildSpriteAnimationCss({
      keyframesId: `${baseId}-${row}-${frames}-${restartKey}`,
      frames,
      fps: sprite.fps,
      frameWidth: sprite.frameWidth,
      scale,
      rowOffsetY: start.y,
      frameDurationsMs: anim?.frameDurationsMs
    }))
  }
  return (
    <>
      {keyframesCss ? <style>{keyframesCss}</style> : null}
      <div
        style={{
          width: sprite.frameWidth * scale,
          height: sprite.frameHeight * scale,
          backgroundImage: `url(${url})`,
          backgroundRepeat: 'no-repeat',
          backgroundSize: `${sprite.sheetWidth * scale}px ${sprite.sheetHeight * scale}px`,
          backgroundPosition: `${start.x}px ${start.y}px`,
          imageRendering: 'pixelated',
          // Play state rides in the shorthand: mixing it with a longhand misstyles a changed animation.
          animation:
            animationCss === 'none' ? 'none' : `${animationCss} ${animate ? 'running' : 'paused'}`
        }}
      />
    </>
  )
}

// Without manifest dimensions, draw detected irregular frames on canvas and pause rAF for hidden/reduced-motion views.
export function DetectedSpriteFrame({
  detected,
  animate,
  maxSize
}: {
  detected: DetectedSpriteCacheEntry
  animate: boolean
  maxSize: number
}): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const frameIndexRef = useRef(0)
  const lastTimeRef = useRef(0)
  const fps = detected.fps > 0 ? detected.fps : 8

  // Use one footprint for the largest scaled frame so the hit area hugs the pet without per-frame jitter.
  const { footprintW, footprintH } = useMemo(() => {
    let w = 0
    let h = 0
    for (const f of detected.frames) {
      const s = Math.min(maxSize / f.w, maxSize / f.h)
      w = Math.max(w, f.w * s)
      h = Math.max(h, f.h * s)
    }
    return { footprintW: Math.max(1, Math.round(w)), footprintH: Math.max(1, Math.round(h)) }
  }, [detected, maxSize])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) {
      return
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return
    }
    canvas.width = footprintW
    canvas.height = footprintH
    frameIndexRef.current = 0
    lastTimeRef.current = 0
    if (detected.frames.length === 0) {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      return
    }
    let raf = 0
    const draw = (): void => {
      const f = detected.frames[frameIndexRef.current % detected.frames.length]
      const bmp = detected.bitmaps[frameIndexRef.current % detected.bitmaps.length]
      if (!f || !bmp) {
        return
      }
      ctx.imageSmoothingEnabled = false
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      const scale = Math.min(maxSize / f.w, maxSize / f.h)
      const w = f.w * scale
      const h = f.h * scale
      ctx.drawImage(bmp, (footprintW - w) / 2, (footprintH - h) / 2, w, h)
    }
    const tick = (now: number): void => {
      const dt = now - lastTimeRef.current
      if (dt >= 1000 / fps) {
        lastTimeRef.current = now
        frameIndexRef.current = (frameIndexRef.current + 1) % detected.frames.length
        draw()
      }
      if (animate) {
        raf = requestAnimationFrame(tick)
      }
    }
    draw()
    if (animate) {
      lastTimeRef.current = performance.now()
      raf = requestAnimationFrame(tick)
    }
    return () => {
      if (raf) {
        cancelAnimationFrame(raf)
      }
    }
  }, [detected, animate, footprintW, footprintH, maxSize, fps])

  useEffect(() => {
    const canvas = canvasRef.current
    return () => {
      if (canvas) {
        canvas.width = 0
        canvas.height = 0
      }
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      style={{ width: footprintW, height: footprintH, imageRendering: 'pixelated' }}
    />
  )
}
