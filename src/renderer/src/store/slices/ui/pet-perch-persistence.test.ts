import { afterEach, expect, it, vi } from 'vitest'
import { createUIStore, makePersistedUI } from './ui-slice-test-harness'

afterEach(() => {
  vi.unstubAllGlobals()
})

function stubUiSet(): ReturnType<typeof vi.fn> {
  const set = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('window', { api: { ui: { set } } })
  return set
}

it('defaults perching off, persists the toggle, and restores it on hydration', () => {
  const set = stubUiSet()
  const store = createUIStore()
  store.getState().hydratePersistedUI(makePersistedUI())
  expect(store.getState().petPerchOnComposer).toBe(false)

  store.getState().setPetPerchOnComposer(true)
  expect(set).toHaveBeenLastCalledWith({ petPerchOnComposer: true })

  const reloaded = createUIStore()
  reloaded.getState().hydratePersistedUI(makePersistedUI({ petPerchOnComposer: true }))
  expect(reloaded.getState().petPerchOnComposer).toBe(true)
})

it('keeps one composer edge per pane and drops it on unregister', () => {
  stubUiSet()
  const store = createUIStore()
  const edge = { left: 10, top: 400, width: 300, obstacles: [] }
  store.getState().setPetPerchComposerRect('tab-1:leaf-1', edge)
  const registered = store.getState().petPerchComposerRects
  store.getState().setPetPerchComposerRect('tab-1:leaf-1', { ...edge, obstacles: [] })
  expect(store.getState().petPerchComposerRects).toBe(registered)
  const pill = [{ left: 120, right: 200 }]
  store.getState().setPetPerchComposerRect('tab-1:leaf-1', { ...edge, obstacles: pill })
  expect(store.getState().petPerchComposerRects['tab-1:leaf-1'].obstacles).toEqual(pill)
  store.getState().setPetPerchComposerRect('tab-1:leaf-1', edge)

  store.getState().setPetPerchComposerRect('tab-1:leaf-1', { ...edge, top: 380 })
  expect(store.getState().petPerchComposerRects).toEqual({
    'tab-1:leaf-1': { ...edge, top: 380 }
  })

  store.getState().setPetPerchComposerRect('tab-1:leaf-1', null)
  expect(store.getState().petPerchComposerRects).toEqual({})
})

it('persists a pet per agent kind and drops choices that name no pet on hydration or removal', () => {
  const set = stubUiSet()
  const store = createUIStore()
  store.getState().setPetIdForAgentType('codex', 'gremlin-the-trickster')
  expect(set).toHaveBeenLastCalledWith({ petIdByAgentType: { codex: 'gremlin-the-trickster' } })
  store.getState().setPetIdForAgentType('codex', null)
  expect(store.getState().petIdByAgentType).toEqual({})

  const reloaded = createUIStore()
  reloaded.getState().hydratePersistedUI(
    makePersistedUI({
      customPets: [{ id: 'mine', fileName: 'mine.png', label: 'Mine', mimeType: 'image/png' }],
      petIdByAgentType: {
        codex: 'mine',
        gemini: 'removed-pet',
        claude: 'gremlin-the-trickster',
        opencode: 'opencode-the-rogue'
      }
    })
  )
  expect(reloaded.getState().petIdByAgentType).toEqual({
    codex: 'mine',
    claude: 'gremlin-the-trickster',
    opencode: 'opencode-the-rogue'
  })
})
