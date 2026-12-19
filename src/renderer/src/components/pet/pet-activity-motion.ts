import type { PetAgentActivity } from './pet-agent-roster'
import type { PetStride } from './pet-agent-state'

// Keep runtime CSS keywords outside translation so locales cannot invalidate animation.
export const PET_MOTION_KEYFRAMES_CSS = [
  '@keyframes pet-bob { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }',
  '@keyframes pet-trot { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }',
  '@keyframes pet-sway { 0%,100% { transform: rotate(-6deg); } 50% { transform: rotate(6deg); } }',
  '@keyframes pet-hop { 0%,60%,100% { transform: translateY(0); } 30% { transform: translateY(-10px); } }',
  '@keyframes pet-dance { 0%,100% { transform: translate(0,0) rotate(0); } 25% { transform: translate(-4px,-6px) rotate(-8deg); } 50% { transform: translate(0,0) rotate(0); } 75% { transform: translate(4px,-6px) rotate(8deg); } }',
  '@keyframes pet-note { 0% { transform: translateY(2px); opacity: 0.4; } 50% { opacity: 1; } 100% { transform: translateY(-6px); opacity: 0.4; } }',
  '@keyframes pet-step { 0%,100% { transform: translateY(0) rotate(1deg); } 50% { transform: translateY(-3px) rotate(4deg); } }',
  '@keyframes pet-run { 0%,100% { transform: translateY(0) rotate(4deg) scaleY(0.96); } 50% { transform: translateY(-7px) rotate(9deg) scaleY(1.03); } }',
  '@keyframes pet-hop-stride { 0%,60%,100% { transform: translateY(0) rotate(0); } 30% { transform: translateY(-5px) rotate(5deg); } 62% { transform: translateY(0) scale(1.06,0.92); } 75% { transform: translateY(0) scale(1,1); } }',
  '@keyframes pet-hop-run { 0%,60%,100% { transform: translateY(0) rotate(4deg); } 30% { transform: translateY(-9px) rotate(10deg); } 62% { transform: translateY(0) rotate(4deg) scale(1.08,0.9); } 75% { transform: translateY(0) rotate(4deg) scale(1,1); } }',
  '@keyframes pet-stretch { 0%,100% { transform: scale(1,1); } 35%,65% { transform: scale(0.92,1.14); } }',
  '@keyframes pet-nap { 0%,100% { transform: scale(1,1); } 50% { transform: scale(1.03,0.95); } }',
  '@keyframes pet-lookup { 0%,100% { transform: translateY(0) scaleY(1); } 40% { transform: translateY(-4px) scaleY(1.05); } }',
  '@keyframes pet-nod { 0%,70%,100% { transform: translateY(0) rotate(0); } 80%,90% { transform: translateY(1px) rotate(3deg); } }'
].join(' ')

/** The body motion layered on the sprite row; null holds the pet still in its pose. */
const ACTIVITY_MOTION: Record<PetAgentActivity, string | null> = {
  // Quiet by default: an idle pet stands still, a thinking one nods over its work now and then.
  idle: null,
  thinking: 'pet-nod 4s ease-in-out infinite',
  running: 'pet-trot 0.36s ease-in-out infinite',
  singing: 'pet-sway 1.4s ease-in-out infinite',
  // Looks up once when it starts waiting, then holds still under the "!".
  waiting: 'pet-lookup 0.7s ease-out 1',
  // One hop to announce the finish, then still; the badge keeps it marked.
  review: 'pet-hop 0.6s ease-out 1',
  dancing: 'pet-dance 0.8s ease-in-out infinite',
  // Its failed row plays once and holds; the badge keeps it marked.
  failed: null
}

export function petActivityMotion(activity: PetAgentActivity): string | null {
  return ACTIVITY_MOTION[activity]
}

/** The body motion around the facing flip: none while the stride moves or stops the body, or for a pet lying still
 *  on the edge, whose tucked-in bottom must stay put; otherwise the activity's. */
export function petBodyMotion(
  activity: PetAgentActivity,
  stride: PetStride,
  lyingStill: boolean
): string | null {
  return lyingStill || stride.moving || stride.pause !== null ? null : petActivityMotion(activity)
}

/** A glyph over the pet's head for activities a pose alone does not make obvious. */
const ACTIVITY_BADGE: Record<PetAgentActivity, string | null> = {
  idle: null,
  thinking: null,
  running: null,
  singing: '♪',
  waiting: '!',
  review: '✓',
  dancing: '✦',
  failed: '✗'
}

export function petActivityBadge(activity: PetAgentActivity): string | null {
  return ACTIVITY_BADGE[activity]
}

/** The stride motion inside the facing flip, drawn for a pet facing right so a mirrored pet leans the other way:
 *  a step or a bigger running stride while moving, a stretch, hop or slow breathing nap while stopped. Turning is the facing flip's own animation. */
export function petStrideMotion(activity: PetAgentActivity, stride: PetStride): string | null {
  if (stride.moving && stride.hopMs !== null) {
    return `${activity === 'running' ? 'pet-hop-run' : 'pet-hop-stride'} ${stride.hopMs}ms linear infinite`
  }
  if (stride.moving) {
    return activity === 'running'
      ? 'pet-run 0.32s ease-in-out infinite'
      : `pet-step ${activity === 'thinking' ? 0.7 : 0.5}s ease-in-out infinite`
  }
  switch (stride.pause) {
    case 'stretch':
      return 'pet-stretch 1.3s ease-in-out 1'
    case 'hop':
      return 'pet-hop 0.6s ease-out 1'
    case 'nap':
      return 'pet-nap 3s ease-in-out infinite'
    case 'turn':
    case 'look':
    case 'rest':
    case 'settle':
    case 'meet':
    case null:
      return null
  }
}

/** Narrowest the flip lets a pet get, so a front-facing drawing never collapses to a line mid-turn. */
export const PET_TURN_MIN_WIDTH = 0.15

/** The facing flip as one continuous squeeze: the width eases from one side through a narrow middle to the other,
 *  dipping 4% lower there, with no pose switch. Timing and easing belong to the caller. */
export function petTurnKeyframes(toMirrored: boolean): Keyframe[] {
  const from = toMirrored ? 1 : -1
  const to = -from
  return [
    { offset: 0, transform: `scaleX(${from}) scaleY(1)` },
    { offset: 0.45, transform: `scaleX(${from * PET_TURN_MIN_WIDTH}) scaleY(0.96)` },
    { offset: 0.55, transform: `scaleX(${to * PET_TURN_MIN_WIDTH}) scaleY(0.96)` },
    { offset: 1, transform: `scaleX(${to}) scaleY(1)` }
  ]
}
