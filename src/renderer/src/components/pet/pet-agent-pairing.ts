import type { CustomPet } from '../../../../shared/pets/pet-types'
import { DEFAULT_PET_ID, GREMLIN_PET_ID, OPENCODE_PET_ID, isBundledPetId } from './pet-model-ids'

const BUNDLED_PET_ORDER = [DEFAULT_PET_ID, OPENCODE_PET_ID, GREMLIN_PET_ID] as const

/** Kinds whose pet is the user's chosen pet (`petId`) rather than a per-kind pairing. */
export function petAgentUsesChosenPet(agentType: string): boolean {
  return agentType === 'claude'
}

function isKnownPetId(id: string, customPets: readonly Pick<CustomPet, 'id'>[]): boolean {
  return isBundledPetId(id) || customPets.some((pet) => pet.id === id)
}

/** A persisted pet id that still names a pet, else the default, so a removed custom pet doesn't blank the overlay. */
export function knownPetIdOrDefault(
  id: unknown,
  customPets: readonly Pick<CustomPet, 'id'>[]
): string {
  return typeof id === 'string' && isKnownPetId(id, customPets) ? id : DEFAULT_PET_ID
}

/** Keeps only string entries naming a pet that still exists; the rest fall back to the default pairing. */
export function knownPetIdByAgentType(
  raw: unknown,
  customPets: readonly Pick<CustomPet, 'id'>[]
): Record<string, string> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {}
  }
  return Object.fromEntries(
    Object.entries(raw).filter(
      (pair): pair is [string, string] =>
        typeof pair[1] === 'string' &&
        !petAgentUsesChosenPet(pair[0]) &&
        isKnownPetId(pair[1], customPets)
    )
  )
}

/** The pet that stands for each agent kind, in roster order: Claude's is the chosen pet, a saved choice wins for
 *  the others, and the rest take the other bundled pets in turn, so kinds shown together look different. */
export function petIdsForAgentTypes(
  agentTypes: readonly string[],
  {
    petId,
    petIdByAgentType,
    customPets
  }: {
    petId: string
    petIdByAgentType: Readonly<Record<string, string>>
    customPets: readonly Pick<CustomPet, 'id'>[]
  }
): Map<string, string> {
  const others = BUNDLED_PET_ORDER.filter((id) => id !== petId)
  const pets = new Map<string, string>()
  let nextDefault = 0
  for (const agentType of agentTypes) {
    const saved = petIdByAgentType[agentType]
    if (petAgentUsesChosenPet(agentType)) {
      pets.set(agentType, petId)
    } else if (saved !== undefined && isKnownPetId(saved, customPets)) {
      pets.set(agentType, saved)
    } else {
      pets.set(agentType, others[nextDefault % others.length])
      nextDefault += 1
    }
  }
  return pets
}
