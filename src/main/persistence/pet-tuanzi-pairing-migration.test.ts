import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeTestStores, createStore, testState, writeDataFile } from './persistence-test-harness'

vi.mock('electron', () => ({
  app: { getPath: () => testState.dir },
  safeStorage: { isEncryptionAvailable: () => false }
}))

describe('pet pairing for kinds with their own pets', () => {
  beforeEach(() => {
    testState.dir = mkdtempSync(join(tmpdir(), 'orca-pet-tuanzi-pairing-'))
  })

  afterEach(async () => {
    await closeTestStores()
    rmSync(testState.dir, { recursive: true, force: true })
  })

  it('drops the old Claude, Codex and Antigravity picks once, and keeps a pick made after that', async () => {
    writeDataFile({
      schemaVersion: 1,
      repos: [],
      worktreeMeta: {},
      settings: { theme: 'dark' },
      ui: {
        petId: 'bloom',
        petIdByAgentType: {
          codex: 'gremlin-the-trickster',
          antigravity: 'bloom',
          opencode: 'bloom'
        }
      },
      githubCache: { pr: {}, issue: {} },
      workspaceSession: {}
    })
    const upgraded = createStore()
    expect(upgraded.getUI().petIdByAgentType).toEqual({ opencode: 'bloom' })
    expect(upgraded.getUI().petId).toBe('bloom')
    upgraded.updateUI({ petIdByAgentType: { claude: 'bloom', opencode: 'bloom' } })
    await upgraded.flushAsync()
    await closeTestStores()

    expect(createStore().getUI().petIdByAgentType).toEqual({ claude: 'bloom', opencode: 'bloom' })
  })

  it('leaves a new profile with nothing to drop on its next start', async () => {
    const fresh = createStore()
    fresh.updateUI({ petIdByAgentType: { codex: 'bloom' } })
    await fresh.flushAsync()
    await closeTestStores()

    expect(createStore().getUI().petIdByAgentType).toEqual({ codex: 'bloom' })
  })
})
