import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction
} from 'react'
import { agentHostName } from '../../../../shared/agent-launch/catalog/agent-host-name'
import { usePrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import { usePetUrl } from './usePetUrl'
import type { DetectedSpriteCacheEntry } from './pet-blob-cache'
import type { CustomPet } from '../../../../shared/pets/pet-types'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useTranslate } from '@/i18n/use-translate'
import {
  petActivityAnimation,
  resolvePetAnimationName,
  type PetAnimationName
} from './pet-agent-state'
import { PET_UNKNOWN_AGENT_TYPE, type PetAgentActivity } from './pet-agent-roster'
import { usePetAgentRoster } from './use-pet-agent-roster'
import { petIdsForAgentTypes } from './pet-agent-pairing'
import {
  PET_MOTION_KEYFRAMES_CSS,
  petActivityBadge,
  petActivityMotion
} from './pet-activity-motion'
import {
  saveStoredPosition,
  usePetOverlayPosition,
  type PetOverlayPosition
} from './usePetOverlayPosition'
import { buildSpriteAnimationCss } from './sprite-animation-css'
import { usePetPerchedPointer, type PetSlot } from './use-pet-composer-perch'

type Sprite = NonNullable<CustomPet['sprite']>

// Step backgrounds across the resolved sprite row; pixelated rendering keeps fractional-scale edges crisp.
function SpriteFrame({
  url,
  sprite,
  animate,
  maxSize,
  animationName,
  restartKey
}: {
  url: string
  sprite: Sprite
  animate: boolean
  maxSize: number
  animationName: PetAnimationName
  // Include in keyframes identity to restart same-row grabs at frame 0.
  restartKey: number
}): React.JSX.Element {
  const baseId = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const anim =
    sprite.animations?.[animationName] ||
    (sprite.defaultAnimation && sprite.animations?.[sprite.defaultAnimation]) ||
    (sprite.animations ? Object.values(sprite.animations)[0] : undefined)
  const row = anim?.row ?? 0
  // steps(0) is invalid CSS; tolerate empty/invalid manifests with at least one frame.
  const frames = Math.max(1, anim?.frames ?? sprite.columns ?? 1)
  // Key by resolved track/grab generation so actual changes restart, but same-row fallbacks do not.
  const animKeyframesId = `${baseId}-${row}-${frames}-${restartKey}`
  // Allow fractional scaling so oversized frames fit the overlay.
  const scale = Math.min(maxSize / sprite.frameWidth, maxSize / sprite.frameHeight)
  const renderedW = sprite.frameWidth * scale
  const renderedH = sprite.frameHeight * scale
  const bgW = sprite.sheetWidth * scale
  const bgH = sprite.sheetHeight * scale
  const startX = 0
  const startY = -(row * sprite.frameHeight * scale)
  const { keyframesCss, animationCss } = buildSpriteAnimationCss({
    keyframesId: animKeyframesId,
    frames,
    fps: sprite.fps,
    frameWidth: sprite.frameWidth,
    scale,
    rowOffsetY: startY,
    frameDurationsMs: anim?.frameDurationsMs
  })
  return (
    <>
      <style>{keyframesCss}</style>
      <div
        style={{
          width: renderedW,
          height: renderedH,
          backgroundImage: `url(${url})`,
          backgroundRepeat: 'no-repeat',
          backgroundSize: `${bgW}px ${bgH}px`,
          backgroundPosition: `${startX}px ${startY}px`,
          imageRendering: 'pixelated',
          animation: animationCss,
          animationPlayState: animate ? 'running' : 'paused'
        }}
      />
    </>
  )
}

// Without manifest dimensions, draw detected irregular frames on canvas and pause rAF for hidden/reduced-motion views.
function DetectedSpriteFrame({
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

function useDocumentVisible(): boolean {
  const [visible, setVisible] = useState(() =>
    typeof document === 'undefined' ? true : document.visibilityState === 'visible'
  )
  useEffect(() => {
    const onChange = (): void => {
      setVisible(document.visibilityState === 'visible')
    }
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
  return visible
}

type PetActorProps = {
  // Null for the lone pet shown while no agent kind has a fresh session.
  agentType: string | null
  petId: string
  activity: PetAgentActivity
  slot: PetSlot
  dropped: PetOverlayPosition
  documentVisible: boolean
  reducedMotion: boolean
  // Counts this pet's drag in and out, so the dropped position persists only once no pet is being dragged.
  setDraggingCount: Dispatch<SetStateAction<number>>
}

function PetActor({
  agentType,
  petId,
  activity,
  slot,
  dropped,
  documentVisible,
  reducedMotion,
  setDraggingCount
}: PetActorProps): React.JSX.Element {
  const t = useTranslate()
  const chosenSize = useAppStoreKey('petSize')
  const { url, sprite, detected } = usePetUrl(petId)
  const { size, laneWidth, walkAnimation, pointer, spriteRef } = usePetPerchedPointer({
    size: chosenSize,
    activity,
    slot,
    dropped,
    documentVisible,
    reducedMotion
  })
  const { position, dragging, dragAnimation, hovering, dragGeneration, handlers } = pointer

  useEffect(() => {
    if (!dragging) {
      return
    }
    setDraggingCount((count) => count + 1)
    return () => setDraggingCount((count) => count - 1)
  }, [dragging, setDraggingCount])

  const motionAllowed = documentVisible && !reducedMotion
  // Stationary/vertical grabs pause at frame 0; horizontal drags animate running rows, while body motion always pauses.
  const spriteAnimate = motionAllowed && (!dragging || dragAnimation !== null)
  const motion = petActivityMotion(activity)
  const motionAnimate = motionAllowed && !dragging
  const animationName = resolvePetAnimationName(petActivityAnimation(activity, walkAnimation), {
    dragging,
    dragAnimation,
    hovering
  })
  const badge = petActivityBadge(activity)
  const label =
    agentType === null
      ? null
      : agentType === PET_UNKNOWN_AGENT_TYPE
        ? t('auto.components.pet.PetOverlay.unknownAgentLabel', 'Agent')
        : agentHostName(agentType)

  return (
    // Only the content-fit wrapper takes pointer events so empty overlay space cannot block app chrome.
    <div
      aria-hidden
      className="pointer-events-none fixed z-40"
      data-pet-agent-type={agentType ?? ''}
      data-pet-activity={activity}
      style={{
        left: position.x,
        top: position.y,
        width: size,
        height: size
      }}
    >
      <div className="pointer-events-none flex size-full items-center justify-end">
        <div
          ref={spriteRef}
          {...handlers}
          className="pointer-events-auto relative flex h-fit w-fit select-none"
          style={{
            cursor: dragging ? 'grabbing' : 'grab',
            touchAction: 'none',
            // Keep a minimum grab area while loading would otherwise collapse fit-content dimensions.
            minWidth: 24,
            minHeight: 24
          }}
        >
          <div
            className="flex"
            style={{
              // Play state rides in the shorthand: mixing it with a longhand misstyles a changed animation.
              animation: motion ? `${motion} ${motionAnimate ? 'running' : 'paused'}` : 'none',
              transformOrigin: '50% 100%'
            }}
          >
            {sprite ? (
              // Remount per URL so pet changes cannot inherit the prior animation’s currentTime.
              <SpriteFrame
                key={url}
                url={url}
                sprite={sprite}
                animate={spriteAnimate}
                maxSize={size}
                animationName={animationName}
                restartKey={dragGeneration}
              />
            ) : detected ? (
              <DetectedSpriteFrame detected={detected} animate={spriteAnimate} maxSize={size} />
            ) : (
              // Fit-content parents give max-full no fixed size; cap the image explicitly to preserve clamping bounds.
              <img
                src={url}
                alt=""
                className="max-h-full max-w-full object-contain"
                style={{ maxWidth: size, maxHeight: size }}
                draggable={false}
              />
            )}
          </div>
          {label !== null || badge !== null ? (
            <div className="pointer-events-none absolute bottom-full left-1/2 mb-0.5 flex -translate-x-1/2 items-center gap-0.5">
              {label !== null ? (
                <span
                  className="truncate rounded-sm border border-border/60 bg-background/85 px-1 text-[10px] leading-4 text-muted-foreground"
                  style={{ maxWidth: laneWidth ?? Math.max(size, 48) }}
                >
                  {label}
                </span>
              ) : null}
              {badge !== null ? (
                <span
                  className="text-[11px] leading-4 font-semibold text-foreground"
                  style={{
                    animation: motionAnimate ? 'pet-note 1.2s ease-in-out infinite' : undefined
                  }}
                >
                  {badge}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}

const LONE_PET = [{ agentType: null, activity: 'idle' as const }]

export function PetOverlay(): React.JSX.Element {
  const documentVisible = useDocumentVisible()
  const reducedMotion = usePrefersReducedMotion()
  const size = useAppStoreKey('petSize')
  const roster = usePetAgentRoster()
  const dropped = usePetOverlayPosition(size)
  const { preferredPosition } = dropped
  const [draggingCount, setDraggingCount] = useState(0)

  useEffect(() => {
    if (draggingCount > 0) {
      return
    }
    saveStoredPosition(preferredPosition)
  }, [draggingCount, preferredPosition])

  const petId = useAppStoreKey('petId')
  const petIdByAgentType = useAppStoreKey('petIdByAgentType')
  const customPets = useAppStoreKey('customPets')
  const actors: readonly { agentType: string | null; activity: PetAgentActivity }[] =
    roster.length > 0 ? roster : LONE_PET
  const petIds = petIdsForAgentTypes(
    roster.map((group) => group.agentType),
    { petId, petIdByAgentType, customPets }
  )
  return (
    <>
      <style>{PET_MOTION_KEYFRAMES_CSS}</style>
      {actors.map((actor, index) => (
        <PetActor
          // The lone pet is Claude's, so it carries its walk on when Claude's sessions appear.
          key={actor.agentType ?? 'claude'}
          agentType={actor.agentType}
          petId={(actor.agentType !== null && petIds.get(actor.agentType)) || petId}
          activity={actor.activity}
          slot={{ index, count: actors.length }}
          dropped={dropped}
          documentVisible={documentVisible}
          reducedMotion={reducedMotion}
          setDraggingCount={setDraggingCount}
        />
      ))}
    </>
  )
}

export default PetOverlay
