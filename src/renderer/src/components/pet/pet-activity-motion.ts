import type { PetAgentActivity } from './pet-agent-roster'
import type { PetStride } from './pet-agent-state'
import { PET_PERCH_TURN_MS } from './pet-perch-walk'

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
  '@keyframes pet-turn { 0%,100% { transform: scale(1,1); } 50% { transform: scale(1.08,0.88); } }',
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
  dancing: 'pet-dance 0.8s ease-in-out infinite'
}

export function petActivityMotion(activity: PetAgentActivity): string | null {
  return ACTIVITY_MOTION[activity]
}

/** A glyph over the pet's head for activities a pose alone does not make obvious. */
const ACTIVITY_BADGE: Record<PetAgentActivity, string | null> = {
  idle: null,
  thinking: null,
  running: null,
  singing: '♪',
  waiting: '!',
  review: '✓',
  dancing: '✦'
}

export function petActivityBadge(activity: PetAgentActivity): string | null {
  return ACTIVITY_BADGE[activity]
}

/** The stride motion inside the facing flip, drawn for a pet facing right so a mirrored pet leans the other way:
 *  a step or a bigger running stride while moving, a squash while turning, a stretch, hop or slow breathing nap while stopped. */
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
    case 'turn':
      return `pet-turn ${PET_PERCH_TURN_MS}ms ease-in-out 1`
    case 'stretch':
      return 'pet-stretch 1.3s ease-in-out 1'
    case 'hop':
      return 'pet-hop 0.6s ease-out 1'
    case 'nap':
      return 'pet-nap 3s ease-in-out infinite'
    case 'look':
    case 'rest':
    case 'settle':
    case 'meet':
    case null:
      return null
  }
}
