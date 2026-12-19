import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction
} from 'react'
import { agentHostName } from '../../../../shared/agent-launch/catalog/agent-host-name'
import { usePrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import { useDocumentVisible } from './use-document-visible'
import { usePetUrl } from './usePetUrl'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { usePluginViewCaptureStore } from '@/store/plugins/capture/plugin-view-capture'
import { useTranslate } from '@/i18n/use-translate'
import {
  petSheetIsDirectional,
  petStrideAnimation,
  petSheetShape,
  resolvePetSpritePlay
} from './pet-agent-state'
import { usePetFootInset } from './pet-foot-inset'
import { petVisibleFit } from './pet-visible-fit'
import { PET_UNKNOWN_AGENT_TYPE, petTroupeCast, type PetAgentActivity } from './pet-agent-roster'
import { usePetAgentRoster } from './use-pet-agent-roster'
import { petIdsForAgentTypes } from './pet-agent-pairing'
import {
  PET_MOTION_KEYFRAMES_CSS,
  petActivityBadge,
  petBodyMotion,
  petStrideMotion,
  petTurnKeyframes
} from './pet-activity-motion'
import { petPerchStyle } from './pet-models'
import { PET_PERCH_TURN_MS } from './pet-perch-walk'
import {
  saveStoredPosition,
  usePetOverlayPosition,
  type PetOverlayPosition
} from './usePetOverlayPosition'
import { DetectedSpriteFrame, SpriteFrame } from './pet-sprite-frames'
import { usePetPerchedPointer, type PetSlot } from './use-pet-composer-perch'
import { useWindowActive } from '@/lib/window-activity/use-window-active'
import { petTuckClipPath, type PetPerchRect } from './pet-composer-perch'
import { createPetTroupeClock, type PetTroupeClock } from './pet-troupe-clock'
import { PET_TROUPE_GAP_PX } from './pet-troupe'

type PetActorProps = {
  // Null for the lone pet shown while no agent kind has a fresh session.
  agentType: string | null
  petId: string
  activity: PetAgentActivity
  slot: PetSlot
  dropped: PetOverlayPosition
  perchRect: PetPerchRect | null
  clock: PetTroupeClock
  // A hidden page, an inactive window or reduced motion hold every pet still in its pose.
  motionAllowed: boolean
  // Counts this pet's drag in and out, so the dropped position persists only once no pet is being dragged.
  setDraggingCount: Dispatch<SetStateAction<number>>
}

function PetActor({
  agentType,
  petId,
  activity,
  slot,
  dropped,
  perchRect,
  clock,
  motionAllowed,
  setDraggingCount
}: PetActorProps): React.JSX.Element {
  const t = useTranslate()
  const chosenSize = useAppStoreKey('petSize')
  const { url, sprite, detected } = usePetUrl(petId)
  const sheet = petSheetShape(sprite)
  const { rows } = sheet
  const { size, stride, pointer, perched, tuckedPx, overlayRef, spriteRef, badgeRef } =
    usePetPerchedPointer({
      size: chosenSize,
      perch: petPerchStyle(petId),
      activity,
      slot,
      directional: petSheetIsDirectional(rows),
      dropped,
      perchRect,
      clock
    })
  const { position, dragging, dragAnimation, hovering, dragGeneration, handlers } = pointer

  useEffect(() => {
    if (!dragging) {
      return
    }
    setDraggingCount((count) => count + 1)
    return () => setDraggingCount((count) => count - 1)
  }, [dragging, setDraggingCount])

  // Stationary/vertical grabs pause at frame 0; horizontal drags animate running rows, while body motion always pauses.
  const spriteAnimate = motionAllowed && (!dragging || dragAnimation !== null)
  // On the walk the stride moves the body, and a stop holds it still; otherwise the activity moves it.
  const motion = petBodyMotion(activity, stride, tuckedPx !== null)
  const strideMotion = petStrideMotion(activity, stride)
  const motionAnimate = motionAllowed && !dragging
  const strideAnimation = petStrideAnimation(activity, stride, sheet)
  const play = resolvePetSpritePlay(strideAnimation.play, {
    dragging,
    dragAnimation,
    hovering
  })
  const mirrored =
    dragging && dragAnimation !== null
      ? !petSheetIsDirectional(rows) && dragAnimation === 'running-left'
      : strideAnimation.mirrored
  const standRow = sprite?.animations?.[sprite.defaultAnimation ?? 'idle']?.row ?? 0
  const footInset = usePetFootInset(
    url,
    sprite
      ? {
          x: 0,
          y: standRow * sprite.frameHeight,
          width: sprite.frameWidth,
          height: sprite.frameHeight
        }
      : null
  )
  // Every pet is drawn so its opaque part is `size` tall; its box is that opaque part, so feet stand on the edge,
  // the badge sits on the head and the troupe lays out what is actually seen.
  const source = sprite
    ? { width: sprite.frameWidth, height: sprite.frameHeight }
    : detected
      ? null
      : footInset.natural
  const fit =
    source && footInset.natural
      ? petVisibleFit(
          source,
          {
            top: footInset.topFraction,
            right: footInset.rightFraction,
            bottom: footInset.fraction,
            left: footInset.leftFraction
          },
          size
        )
      : null
  // A turn plays on the compositor from the render that flips the facing; no render happens until it is done.
  const facingRef = useRef<HTMLDivElement>(null)
  const shownMirrored = useRef({ mirrored, url })
  useLayoutEffect(() => {
    const shown = shownMirrored.current
    shownMirrored.current = { mirrored, url }
    // A new drawing (a pet swap, or the loading stand-in giving way) faces its way at once.
    if (shown.mirrored !== mirrored && shown.url === url && motionAllowed) {
      facingRef.current?.animate(petTurnKeyframes(mirrored), {
        duration: PET_PERCH_TURN_MS,
        easing: 'ease-in-out'
      })
    }
  }, [mirrored, motionAllowed, url])
  const badge = stride.pause === 'nap' ? 'z' : petActivityBadge(activity)
  // Shown only as the hover tooltip; the pet wears nothing but its state badge.
  const name =
    agentType === null
      ? null
      : agentType === PET_UNKNOWN_AGENT_TYPE
        ? t('auto.components.pet.PetOverlay.unknownAgentLabel', 'Agent')
        : agentHostName(agentType)

  return (
    // Only the content-fit wrapper takes pointer events so empty overlay space cannot block app chrome.
    <div
      ref={overlayRef}
      aria-hidden
      className="pointer-events-none fixed z-40"
      data-pet-agent-type={agentType ?? ''}
      data-pet-activity={activity}
      data-pet-stride={stride.moving ? 'walk' : (stride.pause ?? '')}
      style={{
        // Perched, the troupe clock moves the overlay by transform alone.
        left: perched ? 0 : position.x,
        top: perched ? 0 : position.y,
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
            minHeight: 24,
            clipPath: petTuckClipPath(tuckedPx)
          }}
        >
          <div
            className="relative flex"
            style={{
              // Play state rides in the shorthand: mixing it with a longhand misstyles a changed animation.
              animation: motion ? `${motion} ${motionAnimate ? 'running' : 'paused'}` : 'none',
              transformOrigin: '50% 100%'
            }}
          >
            <div
              className="flex"
              ref={facingRef}
              data-pet-facing={mirrored ? 'left' : 'right'}
              style={{ transform: mirrored ? 'scaleX(-1)' : 'none' }}
            >
              <div
                className="flex"
                style={{
                  animation: strideMotion
                    ? `${strideMotion} ${motionAnimate ? 'running' : 'paused'}`
                    : 'none',
                  transformOrigin: '50% 100%'
                }}
              >
                <div
                  className="flex"
                  // Transparent margins hang outside, so the box is exactly the drawn opaque part.
                  style={
                    fit
                      ? {
                          margin: `${-fit.crop.top}px ${-fit.crop.right}px ${-fit.crop.bottom}px ${-fit.crop.left}px`
                        }
                      : undefined
                  }
                >
                  {sprite ? (
                    // Remount per URL so pet changes cannot inherit the prior animation’s currentTime.
                    <SpriteFrame
                      key={url}
                      url={url}
                      sprite={sprite}
                      animate={spriteAnimate}
                      scale={
                        fit?.scale ?? Math.min(size / sprite.frameWidth, size / sprite.frameHeight)
                      }
                      play={play}
                      restartKey={dragGeneration}
                    />
                  ) : detected ? (
                    <DetectedSpriteFrame
                      detected={detected}
                      animate={spriteAnimate}
                      maxSize={size}
                    />
                  ) : (
                    // Fit-content parents give max-full no fixed size; cap the image explicitly to preserve clamping bounds.
                    <img
                      // An animated image cannot pause, so a still of its first frame stands in while motion is held.
                      src={spriteAnimate || !footInset.posterUrl ? url : footInset.posterUrl}
                      alt=""
                      className="max-h-full max-w-full object-contain"
                      style={
                        fit
                          ? {
                              width: fit.drawn.width,
                              height: fit.drawn.height,
                              maxWidth: 'none',
                              maxHeight: 'none'
                            }
                          : { maxWidth: size, maxHeight: size }
                      }
                      draggable={false}
                    />
                  )}
                </div>
              </div>
            </div>
            {hovering && !dragging && name !== null ? (
              // The kind's name shows only while the pointer rests on the pet, above its head and badge.
              <span
                data-pet-name
                className="pointer-events-none absolute left-1/2 z-10 whitespace-nowrap rounded-sm border border-border/60 bg-popover px-1 text-[10px] leading-4 text-popover-foreground shadow-xs"
                style={{
                  top: badge !== null ? -14 : -2,
                  transform: 'translate(-50%, -100%)'
                }}
              >
                {name}
              </span>
            ) : null}
            {badge !== null ? (
              // Outside the facing flip, so it never mirrors; it sits on the drawn head, not the box top.
              <span
                ref={badgeRef}
                data-pet-badge
                className="pointer-events-none absolute left-1/2 text-[11px] leading-3 font-semibold text-foreground"
                style={{ top: 0, transform: 'translate(-50%, -100%)' }}
              >
                <span
                  className="block"
                  style={{
                    animation: motionAnimate ? 'pet-note 1.2s ease-in-out infinite' : undefined
                  }}
                >
                  {badge}
                </span>
              </span>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}

const LONE_PET = [{ agentType: null, activity: 'idle' as const }]

function newestPerchRect(rects: Readonly<Record<string, PetPerchRect>>): PetPerchRect | null {
  return Object.values(rects).at(-1) ?? null
}

const browserClockHost = {
  now: () => performance.now(),
  random: Math.random,
  requestFrame: (callback: (now: number) => void) => requestAnimationFrame(callback),
  cancelFrame: (handle: number) => cancelAnimationFrame(handle),
  setTimer: (callback: () => void, ms: number) => setTimeout(callback, ms),
  clearTimer: (handle: ReturnType<typeof setTimeout>) => clearTimeout(handle)
}

export function PetOverlay(): React.JSX.Element {
  const documentVisible = useDocumentVisible()
  const reducedMotion = usePrefersReducedMotion()
  const windowActive = useWindowActive(true)
  const motionAllowed = documentVisible && !reducedMotion && windowActive
  const perchOn = useAppStoreKey('petPerchOnComposer')
  const newestRect = useAppStoreKey('petPerchComposerRects', newestPerchRect)
  const perchRect = perchOn ? newestRect : null
  const roster = usePetAgentRoster()
  const { shown, hidden } = petTroupeCast(roster)
  const [more, moreRef] = useState<HTMLElement | null>(null)
  const moreWidth = hidden > 0 ? (more?.offsetWidth ?? 24) : 0
  // The "+N" mark takes the right end of the edge, so the pets walk only the rest.
  const stage = useMemo(
    () =>
      perchRect && {
        ...perchRect,
        width: Math.max(0, perchRect.width - (moreWidth > 0 ? moreWidth + PET_TROUPE_GAP_PX : 0))
      },
    [perchRect, moreWidth]
  )
  const [clock] = useState(() => createPetTroupeClock(browserClockHost))
  useEffect(() => clock.dispose, [clock])
  useLayoutEffect(() => {
    clock.setStage(stage)
  }, [clock, stage])
  useLayoutEffect(() => {
    clock.setMotion(motionAllowed)
  }, [clock, motionAllowed])
  const size = useAppStoreKey('petSize')
  const dropped = usePetOverlayPosition(size)
  const { preferredPosition } = dropped
  const [draggingCount, setDraggingCount] = useState(0)

  useEffect(() => {
    if (draggingCount > 0) {
      return
    }
    saveStoredPosition(preferredPosition)
  }, [draggingCount, preferredPosition])

  // Why: `orca plugin shot` keeps Orca's floating overlays out of the picture.
  const capturing = usePluginViewCaptureStore((s) => s.capturing)
  const petId = useAppStoreKey('petId')
  const petIdByAgentType = useAppStoreKey('petIdByAgentType')
  const customPets = useAppStoreKey('customPets')
  const actors: readonly { agentType: string | null; activity: PetAgentActivity }[] =
    shown.length > 0 ? shown : LONE_PET
  const petIds = petIdsForAgentTypes(
    shown.map((group) => group.agentType),
    { petId, petIdByAgentType, customPets }
  )
  return (
    <div className="contents" style={{ visibility: capturing ? 'hidden' : undefined }}>
      <style>{PET_MOTION_KEYFRAMES_CSS}</style>
      {actors.map((actor, index) => (
        <PetActor
          // The lone pet is Claude's, so it carries its walk on when Claude's sessions appear.
          key={actor.agentType ?? 'claude'}
          agentType={actor.agentType}
          petId={(actor.agentType !== null && petIds.get(actor.agentType)) || petId}
          activity={actor.activity}
          slot={{ key: actor.agentType ?? 'claude', index, count: actors.length }}
          dropped={dropped}
          perchRect={stage}
          clock={clock}
          motionAllowed={motionAllowed}
          setDraggingCount={setDraggingCount}
        />
      ))}
      {hidden > 0 ? (
        <span
          ref={moreRef}
          aria-hidden
          data-pet-more={hidden}
          className="pointer-events-none fixed z-40 rounded-sm border border-border/60 bg-background/85 px-1 text-[10px] leading-4 text-muted-foreground"
          style={
            perchRect
              ? {
                  left: perchRect.left + perchRect.width - moreWidth,
                  top: Math.max(0, perchRect.top - 18)
                }
              : {
                  left: Math.min(dropped.position.x + size + 2, window.innerWidth - moreWidth),
                  top: dropped.position.y + size - 18
                }
          }
        >
          +{hidden}
        </span>
      ) : null}
    </div>
  )
}

export default PetOverlay
