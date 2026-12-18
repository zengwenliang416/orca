import type { PetAgentActivity } from './pet-agent-roster'

// Keep runtime CSS keywords outside translation so locales cannot invalidate animation.
export const PET_MOTION_KEYFRAMES_CSS = [
  '@keyframes pet-bob { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }',
  '@keyframes pet-trot { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }',
  '@keyframes pet-sway { 0%,100% { transform: rotate(-6deg); } 50% { transform: rotate(6deg); } }',
  '@keyframes pet-hop { 0%,60%,100% { transform: translateY(0); } 30% { transform: translateY(-10px); } }',
  '@keyframes pet-dance { 0%,100% { transform: translate(0,0) rotate(0); } 25% { transform: translate(-4px,-6px) rotate(-8deg); } 50% { transform: translate(0,0) rotate(0); } 75% { transform: translate(4px,-6px) rotate(8deg); } }',
  '@keyframes pet-note { 0% { transform: translateY(2px); opacity: 0.4; } 50% { opacity: 1; } 100% { transform: translateY(-6px); opacity: 0.4; } }'
].join(' ')

/** The body motion layered on the sprite row; null holds the pet still in its pose. */
const ACTIVITY_MOTION: Record<PetAgentActivity, string | null> = {
  idle: 'pet-bob 1.2s ease-in-out infinite',
  thinking: 'pet-bob 1.6s ease-in-out infinite',
  running: 'pet-trot 0.36s ease-in-out infinite',
  singing: 'pet-sway 1.4s ease-in-out infinite',
  waiting: null,
  review: 'pet-hop 0.9s ease-out infinite',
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
  review: null,
  dancing: '✦'
}

export function petActivityBadge(activity: PetAgentActivity): string | null {
  return ACTIVITY_BADGE[activity]
}
