import { describe, expect, it, vi } from 'vitest'
import type { AgentStatusEntry } from '../../../../shared/agent-status/contracts/agent-status-types'
import {
  EMPTY_PET_ROSTER_MEMORY,
  PET_DANCE_MS,
  PET_SING_GAP_MS,
  PET_SING_HOLD_MS,
  PET_TOOL_DEBOUNCE_MS,
  createPetAgentRosterSelector,
  petTroupeCast,
  petToolActs,
  selectPetAgentRoster,
  type PetAgentGroup
} from './pet-agent-roster'
import { petStrideAnimation } from './pet-agent-state'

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
  return selectPetAgentRoster(
    { entries, acknowledgedAgentsByPaneKey, now: NOW, staleAfterMs: 1_000, clockNow },
    EMPTY_PET_ROSTER_MEMORY
  ).roster.map((g) => `${g.agentType}:${g.activity}`)
}

const succeeded = {
  mainAgent: { state: 'done' as const, outcome: 'success' as const, stateStartedAt: NOW }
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

  it('shows the session that most needs the user: waiting, then work, then unread finish, then idle', () => {
    const working = entry('w', 'working', { toolName: 'Bash' })
    const unread = done('d')
    const read = done('r')
    const waiting = entry('b', 'blocked')
    const acks = { r: NOW }
    expect(roster([read, working], acks)).toEqual(['claude:running'])
    expect(roster([read, working, unread], acks)).toEqual(['claude:running'])
    expect(roster([read, unread], acks)).toEqual(['claude:review'])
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

  it('dances briefly only after a turn marked a success, and otherwise stands for review', () => {
    expect(roster([done('a', succeeded)], {}, NOW + 1)).toEqual(['claude:dancing'])
    expect(roster([done('a', succeeded)], {}, NOW + PET_DANCE_MS)).toEqual(['claude:review'])
    expect(roster([done('a')], {}, NOW + 1)).toEqual(['claude:review'])
    expect(roster([done('a', { ...succeeded, interrupted: true })], {}, NOW + 1)).toEqual([
      'claude:review'
    ])
    expect(
      roster(
        [done('a', { mainAgent: { state: 'done', outcome: 'failure', stateStartedAt: NOW } })],
        {},
        NOW + 1
      )
    ).toEqual(['claude:review'])
    expect(roster([done('a')], { a: NOW }, NOW + 1)).toEqual(['claude:idle'])
  })

  it('holds a working pose through quick tool switches, then follows a lasting one', () => {
    const at = (clockNow: number, toolName: string, memory = EMPTY_PET_ROSTER_MEMORY) =>
      selectPetAgentRoster(
        {
          entries: [entry('a', 'working', { toolName })],
          acknowledgedAgentsByPaneKey: {},
          now: NOW,
          staleAfterMs: 1_000,
          clockNow
        },
        memory
      )
    const first = at(NOW, 'Edit')
    expect(first.roster[0].activity).toBe('running')
    const flicker = at(NOW + 400, 'Read', first.memory)
    expect(flicker.roster[0]).toMatchObject({
      activity: 'running',
      revisitAt: NOW + PET_TOOL_DEBOUNCE_MS
    })
    const settled = at(NOW + PET_TOOL_DEBOUNCE_MS, 'Read', flicker.memory)
    expect(settled.roster[0].activity).toBe('thinking')
    // A waiting kind is never held back by the debounce.
    const asks = selectPetAgentRoster(
      {
        entries: [entry('a', 'waiting')],
        acknowledgedAgentsByPaneKey: {},
        now: NOW,
        staleAfterMs: 1_000,
        clockNow: NOW + 500
      },
      first.memory
    )
    expect(asks.roster[0].activity).toBe('waiting')
  })

  it('sings only while the reply grows, and not again until the gap has passed', () => {
    let memory = EMPTY_PET_ROSTER_MEMORY
    const read = (clockNow: number, reply: string) => {
      const next = selectPetAgentRoster(
        {
          entries: [entry('a', 'working', { lastAssistantMessage: reply })],
          acknowledgedAgentsByPaneKey: {},
          now: NOW,
          staleAfterMs: 1_000,
          clockNow
        },
        memory
      )
      memory = next.memory
      return next.roster[0].activity
    }
    expect(read(NOW, 'Here')).toBe('singing')
    expect(read(NOW + 1000, 'Here is')).toBe('singing')
    expect(read(NOW + 1000 + PET_SING_HOLD_MS, 'Here is')).toBe('thinking')
    const songEnded = NOW + 1000 + PET_SING_HOLD_MS
    expect(read(songEnded + 2000, 'Here is more')).toBe('thinking')
    expect(read(songEnded + PET_SING_GAP_MS, 'Here is more and more')).toBe('singing')
  })

  it('classifies tools case-insensitively and leaves unknown tools as looking', () => {
    expect(petToolActs('BASH')).toBe(true)
    expect(petToolActs('mcp__github__search_issues')).toBe(false)
    expect(petToolActs('readme_writer')).toBe(false)
  })
})

describe('petStrideAnimation', () => {
  const plain = new Set<string>()
  const codexSheet = new Set([
    'idle',
    'running',
    'running-left',
    'running-right',
    'waving',
    'waiting',
    'jumping'
  ])
  const walking = (facing: 'left' | 'right') => ({ facing, moving: true, pause: null, hopMs: null })
  const standing = (facing: 'left' | 'right') => ({
    facing,
    moving: false,
    pause: null,
    hopMs: null
  })

  it('faces the way it walks: directional rows on sheets that have them, a mirror otherwise', () => {
    expect(petStrideAnimation('idle', walking('left'), codexSheet)).toEqual({
      row: 'running-left',
      mirrored: false
    })
    expect(petStrideAnimation('idle', walking('right'), codexSheet)).toEqual({
      row: 'running-right',
      mirrored: false
    })
    expect(petStrideAnimation('running', walking('left'), new Set(['idle', 'running']))).toEqual({
      row: 'running',
      mirrored: true
    })
    expect(petStrideAnimation('idle', walking('left'), plain)).toEqual({
      row: 'idle',
      mirrored: true
    })
    expect(petStrideAnimation('idle', walking('right'), plain)).toEqual({
      row: 'idle',
      mirrored: false
    })
  })

  it('keeps facing while standing and plays each activity pose', () => {
    expect(petStrideAnimation('waiting', standing('left'), plain)).toEqual({
      row: 'waiting',
      mirrored: true
    })
    expect(petStrideAnimation('singing', standing('right'), plain).row).toBe('idle')
    expect(petStrideAnimation('review', standing('right'), plain).row).toBe('review')
    expect(petStrideAnimation('dancing', standing('right'), plain).row).toBe('waving')
    expect(petStrideAnimation('thinking', standing('right'), plain).row).toBe('idle')
  })

  it('stretches with the waving row when the sheet has one and glances along a directional row', () => {
    expect(
      petStrideAnimation(
        'idle',
        { facing: 'right', moving: false, pause: 'stretch', hopMs: null },
        codexSheet
      ).row
    ).toBe('waving')
    expect(
      petStrideAnimation(
        'idle',
        { facing: 'right', moving: false, pause: 'stretch', hopMs: null },
        plain
      ).row
    ).toBe('idle')
    expect(
      petStrideAnimation(
        'idle',
        { facing: 'left', moving: false, pause: 'look', hopMs: null },
        codexSheet
      )
    ).toEqual({ row: 'running-left', mirrored: false })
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
      agentStatusByPaneKey: new Map([['d1', done('d1', succeeded)]]),
      acknowledgedAgentsByPaneKey: {},
      agentStatusEpoch: 1
    }
    expect(select(slice, 0).map((g) => g.activity)).toEqual(['dancing'])
    clock = NOW + PET_DANCE_MS
    expect(select(slice, 0).map((g) => g.activity)).toEqual(['dancing'])
    expect(select(slice, 1).map((g) => g.activity)).toEqual(['review'])
  })
})

describe('petTroupeCast', () => {
  const group = (agentType: string, activity: PetAgentGroup['activity']): PetAgentGroup => ({
    agentType,
    activity,
    revisitAt: null
  })

  it('draws at most three pets, choosing waiting, then work, then unread finishes, then idle', () => {
    const roster = [
      group('claude', 'idle'),
      group('codex', 'review'),
      group('cursor', 'running'),
      group('gemini', 'waiting'),
      group('opencode', 'thinking')
    ]
    const { shown, hidden } = petTroupeCast(roster)
    expect(shown.map((g) => g.agentType)).toEqual(['cursor', 'gemini', 'opencode'])
    expect(hidden).toBe(2)
  })

  it('breaks ties by kind order, Claude first, and hides nothing at three or fewer', () => {
    const roster = [
      group('claude', 'idle'),
      group('codex', 'idle'),
      group('gemini', 'idle'),
      group('opencode', 'idle')
    ]
    expect(petTroupeCast(roster)).toEqual({ shown: roster.slice(0, 3), hidden: 1 })
    expect(petTroupeCast(roster.slice(0, 3)).hidden).toBe(0)
  })
})
