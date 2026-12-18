import { describe, expect, it, vi } from 'vitest'
import type { AgentStatusEntry } from '../../../../shared/agent-status/contracts/agent-status-types'
import {
  PET_DANCE_MS,
  createPetAgentRosterSelector,
  petToolActs,
  selectPetAgentRoster
} from './pet-agent-roster'
import { petActivityAnimation } from './pet-agent-state'

const NOW = 10_000

function entry(
  paneKey: string,
  state: AgentStatusEntry['state'],
  overrides: Partial<AgentStatusEntry> = {}
): AgentStatusEntry {
  return {
    state,
    prompt: '',
    updatedAt: NOW,
    stateStartedAt: NOW,
    paneKey,
    stateHistory: [],
    agentType: 'claude',
    ...overrides
  }
}

const done = (paneKey: string, overrides: Partial<AgentStatusEntry> = {}) =>
  entry(paneKey, 'done', overrides)

function roster(
  entries: AgentStatusEntry[],
  acknowledgedAgentsByPaneKey: Record<string, number> = {},
  clockNow = NOW + PET_DANCE_MS
) {
  return selectPetAgentRoster({
    entries,
    acknowledgedAgentsByPaneKey,
    now: NOW,
    staleAfterMs: 1_000,
    clockNow
  }).map((g) => `${g.agentType}:${g.activity}`)
}

describe('selectPetAgentRoster acknowledgement', () => {
  it('jumps only for finished turns the user has not acknowledged', () => {
    expect(roster([done('a')])).toEqual(['claude:review'])
    expect(roster([done('a')], { a: NOW - 1 })).toEqual(['claude:review'])
    expect(roster([done('a')], { b: NOW })).toEqual(['claude:review'])
    expect(roster([done('a')], { a: NOW })).toEqual(['claude:idle'])
    expect(roster([done('a'), done('b')], { a: NOW })).toEqual(['claude:review'])
  })

  it('reads a session boundary as the acknowledged turn it restates', () => {
    const boundary = done('a', {
      sessionBoundary: true,
      stateHistory: [{ state: 'done', prompt: '', startedAt: NOW - 500 }]
    })
    expect(roster([boundary], { a: NOW - 500 })).toEqual(['claude:idle'])
    expect(roster([boundary])).toEqual(['claude:review'])
  })
})

describe('selectPetAgentRoster groups', () => {
  it('shows one group per agent kind with a fresh session, Claude first, and none for stale kinds', () => {
    const stale = entry('g', 'working', { agentType: 'gemini', updatedAt: NOW - 5_000 })
    expect(
      roster([
        entry('x', 'working', { agentType: 'codex' }),
        entry('c', 'waiting'),
        stale,
        entry('o', 'working', { agentType: undefined })
      ])
    ).toEqual(['claude:waiting', 'codex:thinking', 'unknown:thinking'])
    expect(roster([stale])).toEqual([])
  })

  it('shows the session that most needs the user: waiting, then unread finish, then work, then idle', () => {
    const working = entry('w', 'working', { toolName: 'Bash' })
    const unread = done('d')
    const read = done('r')
    const waiting = entry('b', 'blocked')
    const acks = { r: NOW }
    expect(roster([read, working], acks)).toEqual(['claude:running'])
    expect(roster([read, working, unread], acks)).toEqual(['claude:review'])
    expect(roster([unread, waiting, working, read], acks)).toEqual(['claude:waiting'])
    expect(roster([read], acks)).toEqual(['claude:idle'])
  })
})

describe('session activity', () => {
  const one = (
    overrides: Partial<AgentStatusEntry>,
    state: AgentStatusEntry['state'] = 'working'
  ) => roster([entry('a', state, overrides)])[0]

  it('runs while editing or running commands, and walks while thinking or reading', () => {
    for (const tool of [
      'Edit',
      'Write',
      'MultiEdit',
      'Bash',
      'apply_patch',
      'exec_command',
      'run_shell_command',
      'write_file',
      'execute'
    ]) {
      expect(one({ toolName: tool })).toBe('claude:running')
    }
    for (const tool of [
      'Read',
      'Grep',
      'Glob',
      'WebFetch',
      'read_file',
      'grep_search',
      'view_file',
      'Task'
    ]) {
      expect(one({ toolName: tool })).toBe('claude:thinking')
    }
    expect(one({})).toBe('claude:thinking')
    expect(one({ workingMode: 'monitoring' })).toBe('claude:idle')
  })

  it('sings while a reply streams without a tool, but not while a tool echoes output', () => {
    expect(one({ lastAssistantMessage: 'Here is the plan' })).toBe('claude:singing')
    expect(
      one({ lastAssistantMessage: 'tool stdout', lastAssistantMessageIsToolOutput: true })
    ).toBe('claude:thinking')
  })

  it('dances briefly after a successful unread finish, then jumps', () => {
    expect(roster([done('a')], {}, NOW + 1)).toEqual(['claude:dancing'])
    expect(roster([done('a')], {}, NOW + PET_DANCE_MS)).toEqual(['claude:review'])
    expect(roster([done('a', { interrupted: true })], {}, NOW + 1)).toEqual(['claude:review'])
    expect(
      roster(
        [done('a', { mainAgent: { state: 'done', outcome: 'failure', stateStartedAt: NOW } })],
        {},
        NOW + 1
      )
    ).toEqual(['claude:review'])
    expect(roster([done('a')], { a: NOW }, NOW + 1)).toEqual(['claude:idle'])
  })

  it('classifies tools case-insensitively and leaves unknown tools as looking', () => {
    expect(petToolActs('BASH')).toBe(true)
    expect(petToolActs('mcp__github__search_issues')).toBe(false)
    expect(petToolActs('readme_writer')).toBe(false)
  })
})

describe('petActivityAnimation', () => {
  it('plays the walking row while moving and each activity pose while still', () => {
    expect(petActivityAnimation('running', 'running-left')).toBe('running-left')
    expect(petActivityAnimation('idle', 'running-right')).toBe('running-right')
    expect(petActivityAnimation('running', null)).toBe('running')
    expect(petActivityAnimation('thinking', null)).toBe('idle')
    expect(petActivityAnimation('singing', null)).toBe('idle')
    expect(petActivityAnimation('waiting', null)).toBe('waiting')
    expect(petActivityAnimation('review', null)).toBe('jumping')
    expect(petActivityAnimation('dancing', null)).toBe('waving')
  })
})

describe('createPetAgentRosterSelector', () => {
  it('skips iteration on unrelated updates and keeps the array while the roster reads the same', () => {
    let now = NOW
    const select = createPetAgentRosterSelector(
      () => now,
      () => NOW + PET_DANCE_MS,
      1_000
    )
    const working = entry('w1', 'working', { toolName: 'Edit' })
    const statuses = new Map([['w1', working]])
    const valuesSpy = vi.spyOn(statuses, 'values')
    const acks = {}
    const first = select(
      { agentStatusByPaneKey: statuses, acknowledgedAgentsByPaneKey: acks, agentStatusEpoch: 1 },
      0
    )
    expect(first.map((g) => g.activity)).toEqual(['running'])
    expect(
      select(
        { agentStatusByPaneKey: statuses, acknowledgedAgentsByPaneKey: acks, agentStatusEpoch: 1 },
        0
      )
    ).toBe(first)
    expect(valuesSpy).toHaveBeenCalledTimes(1)

    const sameRoster = new Map([['w1', { ...working, updatedAt: NOW + 1 }]])
    expect(
      select(
        {
          agentStatusByPaneKey: sameRoster,
          acknowledgedAgentsByPaneKey: acks,
          agentStatusEpoch: 1
        },
        0
      )
    ).toBe(first)

    now = NOW + 5_000
    expect(
      select(
        {
          agentStatusByPaneKey: sameRoster,
          acknowledgedAgentsByPaneKey: acks,
          agentStatusEpoch: 2
        },
        0
      )
    ).toEqual([])
  })

  it('re-reads on a dance clock tick so the dance ends without a status update', () => {
    let clock = NOW + 1
    const select = createPetAgentRosterSelector(
      () => NOW,
      () => clock,
      1_000
    )
    const slice = {
      agentStatusByPaneKey: new Map([['d1', done('d1')]]),
      acknowledgedAgentsByPaneKey: {},
      agentStatusEpoch: 1
    }
    expect(select(slice, 0).map((g) => g.activity)).toEqual(['dancing'])
    clock = NOW + PET_DANCE_MS
    expect(select(slice, 0).map((g) => g.activity)).toEqual(['dancing'])
    expect(select(slice, 1).map((g) => g.activity)).toEqual(['review'])
  })
})
