import { describe, expect, it } from 'vitest'
import { petIdsForAgentTypes } from './pet-agent-pairing'

const KINDS = ['claude', 'codex', 'antigravity', 'opencode']

describe('petIdsForAgentTypes', () => {
  it('gives Claude, Codex and Antigravity their own pets whatever pet is chosen, until a pick for the kind', () => {
    const defaults = petIdsForAgentTypes(KINDS, {
      petId: 'bloom',
      petIdByAgentType: {},
      customPets: [{ id: 'bloom' }]
    })
    expect(Object.fromEntries(defaults)).toEqual({
      claude: 'claude-code-tuanzi',
      codex: 'codex-tuanzi',
      antigravity: 'antigravity-tuanzi',
      opencode: 'claude-the-mage'
    })

    const picked = petIdsForAgentTypes(KINDS, {
      petId: 'bloom',
      petIdByAgentType: { claude: 'bloom', codex: 'gremlin-the-trickster', antigravity: 'gone' },
      customPets: [{ id: 'bloom' }]
    })
    expect(picked.get('claude')).toBe('bloom')
    expect(picked.get('codex')).toBe('gremlin-the-trickster')
    expect(picked.get('antigravity')).toBe('antigravity-tuanzi')
  })
})
