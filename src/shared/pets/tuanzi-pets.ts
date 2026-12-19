export const CLAUDE_TUANZI_PET_ID = 'claude-code-tuanzi'
export const CODEX_TUANZI_PET_ID = 'codex-tuanzi'
export const ANTIGRAVITY_TUANZI_PET_ID = 'antigravity-tuanzi'

export type TuanziPetId =
  | typeof CLAUDE_TUANZI_PET_ID
  | typeof CODEX_TUANZI_PET_ID
  | typeof ANTIGRAVITY_TUANZI_PET_ID

/** The only agent kinds that get a pet, in their fixed order on the composer: the first stands at the right end. */
export const PET_AGENT_TYPES = ['claude', 'codex', 'antigravity'] as const

/** The bundled pet each of these agent kinds shows until the user picks another one for it. */
export const TUANZI_PET_BY_AGENT_TYPE: Readonly<Record<string, TuanziPetId>> = {
  claude: CLAUDE_TUANZI_PET_ID,
  codex: CODEX_TUANZI_PET_ID,
  antigravity: ANTIGRAVITY_TUANZI_PET_ID
}

/** Drops the per-kind picks saved before the kinds above had their own pets, so each shows its pet once; any later
 *  pick is kept. Returns the input unchanged when nothing was dropped. */
export function withoutPreTuanziPetPicks(
  petIdByAgentType: Record<string, string> | undefined
): Record<string, string> | undefined {
  if (typeof petIdByAgentType !== 'object' || petIdByAgentType === null) {
    return petIdByAgentType
  }
  const entries = Object.entries(petIdByAgentType)
  const kept = entries.filter(([agentType]) => !Object.hasOwn(TUANZI_PET_BY_AGENT_TYPE, agentType))
  return kept.length === entries.length ? petIdByAgentType : Object.fromEntries(kept)
}
