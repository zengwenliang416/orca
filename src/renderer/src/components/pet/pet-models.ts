import claudeUrl from '../../../../../resources/claude.webp?url'
import opencodeUrl from '../../../../../resources/opencode.webp?url'
import gremlinUrl from '../../../../../resources/gremlin.webp?url'
import claudeTuanziUrl from '../../../../../resources/pets/claude-code-tuanzi.webp?url'
import codexTuanziUrl from '../../../../../resources/pets/codex-tuanzi.webp?url'
import antigravityTuanziUrl from '../../../../../resources/pets/antigravity-tuanzi.webp?url'
import { translate } from '@/i18n/i18n'
import type { PetPerchStyle } from './pet-composer-perch'
import {
  codexV1Sprite,
  type CustomPetSprite
} from '../../../../shared/pets/codex-pet-sprite-defaults'
import {
  ANTIGRAVITY_TUANZI_PET_ID,
  CLAUDE_TUANZI_PET_ID,
  CODEX_TUANZI_PET_ID,
  DEFAULT_PET_ID,
  GREMLIN_PET_ID,
  OPENCODE_PET_ID,
  isBundledPetId,
  type BundledPetId
} from './pet-model-ids'

export { DEFAULT_PET_ID, GREMLIN_PET_ID, OPENCODE_PET_ID, isBundledPetId, type BundledPetId }

export type BundledPet = {
  id: BundledPetId
  label: string
  url: string
  /** The sheet's layout when `url` is an atlas (build one with codexV2Sprite for a Codex v2 sheet); absent for a
   *  single image or animated image. */
  sprite?: CustomPetSprite
  /** Absent for a pet that walks. */
  perch?: 'still'
}

export const BUNDLED_PETS: readonly BundledPet[] = [
  {
    id: DEFAULT_PET_ID,
    get label() {
      return translate('auto.components.pet.pet.models.2528586aa7', 'Claudino')
    },
    url: claudeUrl
  },
  {
    id: OPENCODE_PET_ID,
    get label() {
      return translate('auto.components.pet.pet.models.a84d5677ff', 'OpenCode')
    },
    url: opencodeUrl
  },
  {
    id: GREMLIN_PET_ID,
    get label() {
      return translate('auto.components.pet.pet.models.7433516faf', 'Gremlin')
    },
    url: gremlinUrl
  },
  {
    id: CLAUDE_TUANZI_PET_ID,
    get label() {
      return translate('auto.components.pet.pet.models.claudeTuanzi', 'Claude Code Tuanzi')
    },
    url: claudeTuanziUrl,
    sprite: codexV1Sprite(),
    perch: 'still'
  },
  {
    id: CODEX_TUANZI_PET_ID,
    get label() {
      return translate('auto.components.pet.pet.models.codexTuanzi', 'Codex Tuanzi')
    },
    url: codexTuanziUrl,
    sprite: codexV1Sprite(),
    perch: 'still'
  },
  {
    id: ANTIGRAVITY_TUANZI_PET_ID,
    get label() {
      return translate('auto.components.pet.pet.models.antigravityTuanzi', 'Antigravity Tuanzi')
    },
    url: antigravityTuanziUrl,
    sprite: codexV1Sprite(),
    perch: 'still'
  }
] as const

export const BUNDLED_PET: BundledPet = BUNDLED_PETS[0]

export function findBundledPet(id: string | undefined): BundledPet | undefined {
  return BUNDLED_PETS.find((s) => s.id === id)
}

export function petPerchStyle(id: string): PetPerchStyle {
  return findBundledPet(id)?.perch ?? 'walk'
}
