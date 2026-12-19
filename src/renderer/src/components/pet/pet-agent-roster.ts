import type {
  AgentStatusEntry,
  AgentType
} from '../../../../shared/agent-status/contracts/agent-status-types'
import {
  agentStatusAuthorityObservedAt,
  isAgentStatusFresh
} from '../../../../shared/agent-status/contracts/agent-status-freshness'
import { PET_AGENT_TYPES } from '../../../../shared/pets/tuanzi-pets'
import { mainAgentDoneAt } from '../../../../shared/agent-status/lifecycle/main-agent-status'
import {
  agentAttentionTurnAt,
  isAgentTurnUnacknowledged
} from '@/attention/agent-attention-acknowledgement'

/** What one agent kind is doing, as the pet acts it out. */
export type PetAgentActivity =
  | 'idle'
  | 'thinking'
  | 'running'
  | 'singing'
  | 'waiting'
  | 'review'
  | 'dancing'
  | 'failed'

/** How long an unread finished turn shows its pose (a dance, ✓ or ✗) before its kind's pet goes. */
export const PET_DANCE_MS = 4000
/** A working kind holds its pose at least this long, so quick tool switches do not flicker it. */
export const PET_TOOL_DEBOUNCE_MS = 1500
/** A kind sings while its reply grew within this long. */
export const PET_SING_HOLD_MS = 3000
/** Least time between the end of one song and the start of the next. */
export const PET_SING_GAP_MS = 8000

/** Tools that change files or run commands, matched case-insensitively across providers' spellings. */
const ACTING_TOOL = new RegExp(
  [
    '^(edit|multiedit|write|create|notebookedit|bash|execute|powershell|terminal|patch|replace)$',
    '(^|_)(edit|write|replace|patch|shell|command|exec|execute|bash|terminal|create)(_|$)',
    'apply_patch',
    'search_replace'
  ].join('|'),
  'i'
)

/** Running tools change files or run commands; any other tool (read, search, fetch, MCP) is looking. */
export function petToolActs(toolName: string): boolean {
  return ACTING_TOOL.test(toolName)
}

// Waiting for the user first, then work in progress, then an unread failure, then an unread finish.
const ACTIVITY_RANK: Record<PetAgentActivity, number> = {
  idle: 0,
  review: 1,
  dancing: 2,
  failed: 3,
  thinking: 4,
  singing: 5,
  running: 6,
  waiting: 7
}

const WORKING: ReadonlySet<PetAgentActivity> = new Set(['thinking', 'singing', 'running'])

/** Only a turn the provider marks a success counts; a plain Stop has no verdict. */
function turnSucceeded(entry: AgentStatusEntry): boolean {
  return (
    entry.mainAgent?.outcome === 'success' &&
    entry.interrupted !== true &&
    entry.sessionBoundary !== true
  )
}

/** Only a turn the provider marks a failure counts; an interrupted or unconfirmed end is not one. */
function turnFailed(entry: AgentStatusEntry): boolean {
  return entry.mainAgent?.outcome === 'failure'
}

/** A session's reply text as last seen, and when it last grew. */
export type PetPaneMemory = { replyLength: number; grewAt: number | null }

/** One fresh session's activity, when it may next change without a status update, and its reply memory. */
export function petSessionActivity(
  entry: AgentStatusEntry,
  acknowledgedAt: number,
  now: number,
  pane: PetPaneMemory | undefined
): { activity: PetAgentActivity; revisitAt: number | null; pane: PetPaneMemory } {
  const reply =
    entry.state === 'working' && !entry.lastAssistantMessageIsToolOutput
      ? (entry.lastAssistantMessage?.length ?? 0)
      : 0
  const grewAt = reply > (pane?.replyLength ?? 0) ? now : reply > 0 ? (pane?.grewAt ?? null) : null
  const memory = { replyLength: reply, grewAt }
  const result = (activity: PetAgentActivity, revisitAt: number | null = null) => ({
    activity,
    revisitAt,
    pane: memory
  })
  if (entry.state === 'waiting' || entry.state === 'blocked') {
    return result('waiting')
  }
  if (entry.state === 'working') {
    if (entry.workingMode === 'monitoring') {
      return result('idle')
    }
    if (entry.toolName) {
      return result(petToolActs(entry.toolName) ? 'running' : 'thinking')
    }
    if (grewAt !== null && now < grewAt + PET_SING_HOLD_MS) {
      return result('singing', grewAt + PET_SING_HOLD_MS)
    }
    return result('thinking')
  }
  // Same unread rule as the dashboard and Dock, so a viewed completion stops its review.
  if (!isAgentTurnUnacknowledged(acknowledgedAt, agentAttentionTurnAt(entry))) {
    return result('idle')
  }
  const endedAt = entry.turnEndedAt ?? mainAgentDoneAt(entry) ?? entry.stateStartedAt
  const finishEndsAt = endedAt + PET_DANCE_MS
  if (now >= finishEndsAt) {
    return result('idle')
  }
  if (turnFailed(entry)) {
    return result('failed', finishEndsAt)
  }
  return result(turnSucceeded(entry) ? 'dancing' : 'review', finishEndsAt)
}

/** A session keeps its kind's pet out while it works or waits for the user, and for PET_DANCE_MS after an unread
 *  finish; a read finish, an older one, or idle leaves it out. */
function sessionKeepsPet(entry: AgentStatusEntry, activity: PetAgentActivity): boolean {
  return entry.state !== 'done' || activity !== 'idle'
}

function isPetAgentType(
  agentType: string | undefined
): agentType is (typeof PET_AGENT_TYPES)[number] {
  return (PET_AGENT_TYPES as readonly (string | undefined)[]).includes(agentType)
}

/** Fresh for the shared status readers, and also by the authority's own clock: a mirrored row's local receipt is
 *  restamped on restart, which must not bring back a remote session that went quiet long ago. */
export function isPetStatusFresh(
  entry: AgentStatusEntry,
  now: number,
  staleAfterMs: number
): boolean {
  return (
    isAgentStatusFresh(entry, now, staleAfterMs) &&
    (entry.structuredHostOwned === true ||
      now - agentStatusAuthorityObservedAt(entry) <= staleAfterMs)
  )
}

export type PetAgentGroup = {
  agentType: AgentType
  activity: PetAgentActivity
  /** When the roster may change with no status update (a dance, song or held pose ending); null when it cannot. */
  revisitAt: number | null
}

/** What the roster remembers between reads: each session's reply growth and each kind's shown pose. */
export type PetRosterMemory = {
  panes: ReadonlyMap<string, PetPaneMemory>
  kinds: ReadonlyMap<
    string,
    { activity: PetAgentActivity; since: number; songEndedAt: number | null }
  >
}

export const EMPTY_PET_ROSTER_MEMORY: PetRosterMemory = { panes: new Map(), kinds: new Map() }

export type PetAgentRosterInput = {
  entries: Iterable<AgentStatusEntry>
  acknowledgedAgentsByPaneKey: Record<string, number>
  /** The freshness clock shared with other status readers. */
  now: number
  staleAfterMs: number
  /** Wall clock for dances, songs and held poses, which must end even while no status epoch ticks. */
  clockNow: number
}

/** The fixed kind order: Claude, Codex, Antigravity. */
export function comparePetAgentTypes(a: string, b: string): number {
  return (
    (PET_AGENT_TYPES as readonly string[]).indexOf(a) -
    (PET_AGENT_TYPES as readonly string[]).indexOf(b)
  )
}

function earliest(a: number | null, b: number | null): number | null {
  return a === null ? b : b === null ? a : Math.min(a, b)
}

/** One group per pet kind (Claude, Codex, Antigravity) with a fresh session that keeps its pet out, showing what its most attention-worthy session does. A working
 *  kind keeps its pose for PET_TOOL_DEBOUNCE_MS before switching to another working pose, and sings again only
 *  PET_SING_GAP_MS after its last song. */
export function selectPetAgentRoster(
  { entries, acknowledgedAgentsByPaneKey, now, staleAfterMs, clockNow }: PetAgentRosterInput,
  memory: PetRosterMemory
): { roster: PetAgentGroup[]; memory: PetRosterMemory } {
  const panes = new Map<string, PetPaneMemory>()
  const best = new Map<string, PetAgentGroup>()
  for (const entry of entries) {
    const agentType = entry.agentType
    if (!isPetAgentType(agentType) || !isPetStatusFresh(entry, now, staleAfterMs)) {
      continue
    }
    const session = petSessionActivity(
      entry,
      acknowledgedAgentsByPaneKey[entry.paneKey] ?? 0,
      clockNow,
      memory.panes.get(entry.paneKey)
    )
    panes.set(entry.paneKey, session.pane)
    if (!sessionKeepsPet(entry, session.activity)) {
      continue
    }
    const current = best.get(agentType)
    if (!current || ACTIVITY_RANK[session.activity] > ACTIVITY_RANK[current.activity]) {
      best.set(agentType, { agentType, activity: session.activity, revisitAt: session.revisitAt })
    }
  }
  const kinds = new Map<
    string,
    { activity: PetAgentActivity; since: number; songEndedAt: number | null }
  >()
  const roster: PetAgentGroup[] = []
  for (const group of best.values()) {
    const shown = memory.kinds.get(group.agentType)
    let { activity, revisitAt } = group
    const songEndedAt =
      shown?.activity === 'singing' && activity !== 'singing'
        ? clockNow
        : (shown?.songEndedAt ?? null)
    if (
      activity === 'singing' &&
      songEndedAt !== null &&
      clockNow < songEndedAt + PET_SING_GAP_MS
    ) {
      activity = 'thinking'
      revisitAt = earliest(revisitAt, songEndedAt + PET_SING_GAP_MS)
    }
    if (
      shown &&
      shown.activity !== activity &&
      WORKING.has(shown.activity) &&
      WORKING.has(activity) &&
      clockNow < shown.since + PET_TOOL_DEBOUNCE_MS
    ) {
      activity = shown.activity
      revisitAt = shown.since + PET_TOOL_DEBOUNCE_MS
    }
    const since = shown && shown.activity === activity ? shown.since : clockNow
    kinds.set(group.agentType, {
      activity,
      since,
      songEndedAt: activity === 'singing' ? null : songEndedAt
    })
    roster.push({ agentType: group.agentType, activity, revisitAt })
  }
  roster.sort((a, b) => comparePetAgentTypes(a.agentType, b.agentType))
  return { roster, memory: { panes, kinds } }
}

function petAgentRosterKey(roster: readonly PetAgentGroup[]): string {
  return roster.map((g) => `${g.agentType}:${g.activity}:${g.revisitAt ?? ''}`).join('|')
}

export type PetAgentRosterStoreSlice = {
  agentStatusByPaneKey: ReadonlyMap<string, AgentStatusEntry>
  acknowledgedAgentsByPaneKey: Record<string, number>
  agentStatusEpoch: number
}

/** Re-reads only when statuses, acknowledgements, the freshness epoch or the roster clock change, carries the roster
 *  memory between reads, and keeps the previous array while the roster reads the same, so unrelated store updates
 *  re-render no pet. */
export function createPetAgentRosterSelector(
  readEpochNow: (epoch: number) => number,
  readClock: () => number,
  staleAfterMs: number
): (state: PetAgentRosterStoreSlice, clockTick: number) => readonly PetAgentGroup[] {
  let prev: (PetAgentRosterStoreSlice & { clockTick: number }) | null = null
  let cached: readonly PetAgentGroup[] = []
  let cachedKey = ''
  let memory = EMPTY_PET_ROSTER_MEMORY
  return (state, clockTick) => {
    if (
      prev &&
      prev.agentStatusByPaneKey === state.agentStatusByPaneKey &&
      prev.acknowledgedAgentsByPaneKey === state.acknowledgedAgentsByPaneKey &&
      prev.agentStatusEpoch === state.agentStatusEpoch &&
      prev.clockTick === clockTick
    ) {
      return cached
    }
    prev = {
      agentStatusByPaneKey: state.agentStatusByPaneKey,
      acknowledgedAgentsByPaneKey: state.acknowledgedAgentsByPaneKey,
      agentStatusEpoch: state.agentStatusEpoch,
      clockTick
    }
    const { roster: next, memory: nextMemory } = selectPetAgentRoster(
      {
        entries: state.agentStatusByPaneKey.values(),
        acknowledgedAgentsByPaneKey: state.acknowledgedAgentsByPaneKey,
        now: readEpochNow(state.agentStatusEpoch),
        staleAfterMs,
        clockNow: readClock()
      },
      memory
    )
    memory = nextMemory
    const nextKey = petAgentRosterKey(next)
    if (nextKey !== cachedKey) {
      cached = next
      cachedKey = nextKey
    }
    return cached
  }
}
