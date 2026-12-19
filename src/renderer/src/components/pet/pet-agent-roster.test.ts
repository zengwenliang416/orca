import { describe, expect, it, vi } from 'vitest'
import type { AgentStatusEntry } from '../../../../shared/agent-status/contracts/agent-status-types'
import {
  EMPTY_PET_ROSTER_MEMORY,
  PET_DANCE_MS,
  PET_SING_GAP_MS,
  PET_SING_HOLD_MS,
  PET_TOOL_DEBOUNCE_MS,
  createPetAgentRosterSelector,
  petToolActs,
  selectPetAgentRoster
} from './pet-agent-roster'
import { petStrideAnimation, type PetStride } from './pet-agent-state'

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
  clockNow = NOW + 1
) {
  return selectPetAgentRoster(
    { entries, acknowledgedAgentsByPaneKey, now: NOW, staleAfterMs: 1_000, clockNow },
    EMPTY_PET_ROSTER_MEMORY
  ).roster.map((g) => `${g.agentType}:${g.activity}`)
}

const succeeded = {
  mainAgent: { state: 'done' as const, outcome: 'success' as const, stateStartedAt: NOW }
}

describe('selectPetAgentRoster failure', () => {
  const failed = {
    mainAgent: { state: 'done' as const, outcome: 'failure' as const, stateStartedAt: NOW }
  }

  it('shows an unread failed turn as failed for the finish, and none once acknowledged or over', () => {
    expect(roster([done('a', failed)])).toEqual(['claude:failed'])
    expect(roster([done('a', failed)], { a: NOW })).toEqual([])
    expect(roster([done('a', failed)], {}, NOW + PET_DANCE_MS)).toEqual([])
    expect(
      roster([done('a', { mainAgent: { ...failed.mainAgent, outcome: 'interruption' } })])
    ).toEqual(['claude:review'])
  })

  it('ranks a failure above a finish but below work in progress', () => {
    expect(roster([done('a', failed), done('b')])).toEqual(['claude:failed'])
    expect(roster([done('a', failed), entry('b', 'working', { toolName: 'Bash' })])).toEqual([
      'claude:running'
    ])
  })
})

describe('selectPetAgentRoster acknowledgement', () => {
  it('jumps only for finished turns the user has not acknowledged', () => {
    expect(roster([done('a')])).toEqual(['claude:review'])
    expect(roster([done('a')], { a: NOW - 1 })).toEqual(['claude:review'])
    expect(roster([done('a')], { b: NOW })).toEqual(['claude:review'])
    expect(roster([done('a')], { a: NOW })).toEqual([])
    expect(roster([done('a'), done('b')], { a: NOW })).toEqual(['claude:review'])
  })

  it('reads a session boundary as the acknowledged turn it restates', () => {
    const boundary = done('a', {
      sessionBoundary: true,
      stateHistory: [{ state: 'done', prompt: '', startedAt: NOW - 500 }]
    })
    expect(roster([boundary], { a: NOW - 500 })).toEqual([])
    expect(roster([boundary])).toEqual(['claude:review'])
  })
})

describe('selectPetAgentRoster groups', () => {
  it('shows one group per running Claude, Codex or Antigravity kind, in that order, and none for stale kinds', () => {
    const stale = entry('g', 'working', { agentType: 'codex', updatedAt: NOW - 5_000 })
    expect(
      roster([
        entry('a', 'working', { agentType: 'antigravity' }),
        entry('x', 'working', { agentType: 'codex' }),
        entry('c', 'waiting'),
        stale
      ])
    ).toEqual(['claude:waiting', 'codex:thinking', 'antigravity:thinking'])
    expect(roster([stale])).toEqual([])
  })

  it('gives no pet to an unknown, missing or other agent kind', () => {
    expect(
      roster([
        entry('u', 'waiting', { agentType: 'unknown' }),
        entry('o', 'working', { agentType: undefined }),
        entry('g', 'blocked', { agentType: 'gemini' }),
        entry('x', 'working', { agentType: 'codex' })
      ])
    ).toEqual(['codex:thinking'])
    expect(roster([entry('u', 'working', { agentType: 'unknown' })])).toEqual([])
  })

  it('puts a kind away once all its sessions are done and read, or their finish is over', () => {
    const acks = { a: NOW, b: NOW }
    expect(roster([done('a'), done('b', succeeded)], acks)).toEqual([])
    expect(roster([done('a'), done('b', succeeded)], {}, NOW + PET_DANCE_MS)).toEqual([])
    expect(
      roster([done('a'), entry('x', 'done', { agentType: 'codex' }), entry('w', 'working')], {
        a: NOW,
        x: NOW
      })
    ).toEqual(['claude:thinking'])
  })

  it('keeps a remote session that went quiet long ago away when a restart restamps its receipt', () => {
    const restamped = entry('r', 'waiting', {
      agentType: 'codex',
      updatedAt: NOW - 8 * 24 * 60 * 60 * 1000,
      evidenceObservedAt: NOW - 8 * 24 * 60 * 60 * 1000,
      mirroredEvidenceReceivedAt: NOW
    })
    expect(roster([restamped])).toEqual([])
    expect(
      roster([{ ...restamped, evidenceObservedAt: NOW - 200, mirroredEvidenceReceivedAt: NOW }])
    ).toEqual(['codex:waiting'])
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
    expect(roster([read], acks)).toEqual([])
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
    expect(roster([done('a', succeeded)], {}, NOW + PET_DANCE_MS)).toEqual([])
    expect(roster([done('a')], {}, NOW + 1)).toEqual(['claude:review'])
    expect(roster([done('a', { ...succeeded, interrupted: true })], {}, NOW + 1)).toEqual([
      'claude:review'
    ])
    expect(roster([done('a')], { a: NOW }, NOW + 1)).toEqual([])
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
  const plain = { rows: new Set<string>(), look: null }
  const codexRows = new Set([
    'idle',
    'running',
    'running-left',
    'running-right',
    'waving',
    'waiting',
    'jumping',
    'failed'
  ])
  const codexSheet = { rows: codexRows, look: null }
  const v2Sheet = { rows: codexRows, look: { directions: { firstRow: 9, count: 16 }, columns: 8 } }
  const stride = (
    facing: 'left' | 'right',
    moving: boolean,
    pause: PetStride['pause'] = null
  ): PetStride => ({ facing, moving, pause, hopMs: null })
  const loop = (row: string) => ({ kind: 'loop', row })

  it('walks on the running-left/right rows unmirrored when the sheet has them, mirrored otherwise', () => {
    for (const sheet of [codexSheet, v2Sheet]) {
      expect(petStrideAnimation('idle', stride('left', true), sheet)).toEqual({
        play: loop('running-left'),
        mirrored: false
      })
      expect(petStrideAnimation('running', stride('right', true), sheet)).toEqual({
        play: loop('running-right'),
        mirrored: false
      })
    }
    expect(
      petStrideAnimation('running', stride('left', true), {
        rows: new Set(['idle', 'running']),
        look: null
      })
    ).toEqual({ play: loop('running'), mirrored: true })
    expect(petStrideAnimation('idle', stride('left', true), plain)).toEqual({
      play: loop('idle'),
      mirrored: true
    })
  })

  it('turns through the old side glance, the front idle frame and the new side glance, then holds the new glance', () => {
    expect(petStrideAnimation('idle', stride('left', false, 'turn'), v2Sheet)).toEqual({
      play: {
        kind: 'sequence',
        cells: [
          { row: 9, column: 4 },
          { row: 0, column: 0 },
          { row: 10, column: 4 }
        ],
        holdsMs: [107, 107, 106]
      },
      mirrored: false
    })
    expect(petStrideAnimation('idle', stride('right', false, 'turn'), v2Sheet).play).toMatchObject({
      cells: [
        { row: 10, column: 4 },
        { row: 0, column: 0 },
        { row: 9, column: 4 }
      ]
    })
    expect(petStrideAnimation('idle', stride('right', false, 'settle'), v2Sheet)).toEqual({
      play: { kind: 'still', cell: { row: 9, column: 4 } },
      mirrored: false
    })
    expect(petStrideAnimation('idle', stride('left', false, 'turn'), codexSheet)).toEqual({
      play: loop('idle'),
      mirrored: false
    })
    expect(petStrideAnimation('idle', stride('left', false, 'turn'), plain)).toEqual({
      play: loop('idle'),
      mirrored: true
    })
  })

  it('plays the failed row once and holds it, and each other activity pose on loop', () => {
    expect(petStrideAnimation('failed', stride('right', false), v2Sheet).play).toEqual({
      kind: 'once',
      row: 'failed'
    })
    expect(petStrideAnimation('waiting', stride('left', false), plain)).toEqual({
      play: loop('waiting'),
      mirrored: true
    })
    expect(petStrideAnimation('review', stride('right', false), plain).play).toEqual(loop('review'))
    expect(petStrideAnimation('dancing', stride('right', false), plain).play).toEqual(
      loop('waving')
    )
    expect(petStrideAnimation('thinking', stride('right', false), plain).play).toEqual(loop('idle'))
  })

  it('stretches with the waving row when the sheet has one and glances along a directional row', () => {
    expect(petStrideAnimation('idle', stride('right', false, 'stretch'), codexSheet).play).toEqual(
      loop('waving')
    )
    expect(petStrideAnimation('idle', stride('right', false, 'stretch'), plain).play).toEqual(
      loop('idle')
    )
    expect(petStrideAnimation('idle', stride('left', false, 'look'), codexSheet)).toEqual({
      play: loop('running-left'),
      mirrored: false
    })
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

  it('re-reads on a dance clock tick so the finished pet goes without a status update', () => {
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
    expect(select(slice, 1)).toEqual([])
  })
})
