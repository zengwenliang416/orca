import type {
  AgentStatusEntry,
  AgentType
} from '../../../../shared/agent-status/contracts/agent-status-types'
import { isAgentStatusFresh } from '../../../../shared/agent-status/contracts/agent-status-freshness'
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

export const PET_DANCE_MS = 4000

/** Kind of the agent that wrote no agentType. */
export const PET_UNKNOWN_AGENT_TYPE = 'unknown'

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

const ACTIVITY_RANK: Record<PetAgentActivity, number> = {
  idle: 0,
  thinking: 1,
  singing: 2,
  running: 3,
  review: 4,
  dancing: 5,
  waiting: 6
}

function turnFailed(entry: AgentStatusEntry): boolean {
  const outcome = entry.mainAgent?.outcome
  return (
    entry.interrupted === true ||
    entry.sessionBoundary === true ||
    (outcome !== undefined && outcome !== 'success')
  )
}

/** One fresh session's activity, and when its dance ends when it is dancing. */
export function petSessionActivity(
  entry: AgentStatusEntry,
  acknowledgedAt: number,
  now: number
): { activity: PetAgentActivity; danceEndsAt: number | null } {
  if (entry.state === 'waiting' || entry.state === 'blocked') {
    return { activity: 'waiting', danceEndsAt: null }
  }
  if (entry.state === 'working') {
    if (entry.workingMode === 'monitoring') {
      return { activity: 'idle', danceEndsAt: null }
    }
    if (entry.toolName) {
      return { activity: petToolActs(entry.toolName) ? 'running' : 'thinking', danceEndsAt: null }
    }
    const speaking = Boolean(entry.lastAssistantMessage) && !entry.lastAssistantMessageIsToolOutput
    return { activity: speaking ? 'singing' : 'thinking', danceEndsAt: null }
  }
  // Same unread rule as the dashboard and Dock, so a viewed completion stops jumping.
  if (!isAgentTurnUnacknowledged(acknowledgedAt, agentAttentionTurnAt(entry))) {
    return { activity: 'idle', danceEndsAt: null }
  }
  const endedAt = entry.turnEndedAt ?? mainAgentDoneAt(entry) ?? entry.stateStartedAt
  const danceEndsAt = endedAt + PET_DANCE_MS
  if (!turnFailed(entry) && now < danceEndsAt) {
    return { activity: 'dancing', danceEndsAt }
  }
  return { activity: 'review', danceEndsAt: null }
}

export type PetAgentGroup = {
  agentType: AgentType
  activity: PetAgentActivity
  /** When the dance ends, so the caller can re-read the roster then; null unless dancing. */
  danceEndsAt: number | null
}

export type PetAgentRosterInput = {
  entries: Iterable<AgentStatusEntry>
  acknowledgedAgentsByPaneKey: Record<string, number>
  /** The freshness clock shared with other status readers. */
  now: number
  staleAfterMs: number
  /** Wall clock for the short dance, which must end even while no status epoch ticks. */
  clockNow: number
}

/** Claude leads, then the other kinds by name, so each pet keeps its place while others come and go. */
export function comparePetAgentTypes(a: string, b: string): number {
  if (a === b) {
    return 0
  }
  if (a === 'claude') {
    return -1
  }
  if (b === 'claude') {
    return 1
  }
  return a < b ? -1 : 1
}

/** One group per agent kind with a fresh session, showing what its most attention-worthy session does. */
export function selectPetAgentRoster({
  entries,
  acknowledgedAgentsByPaneKey,
  now,
  staleAfterMs,
  clockNow
}: PetAgentRosterInput): PetAgentGroup[] {
  const groups = new Map<string, PetAgentGroup>()
  for (const entry of entries) {
    if (!isAgentStatusFresh(entry, now, staleAfterMs)) {
      continue
    }
    const agentType = entry.agentType || PET_UNKNOWN_AGENT_TYPE
    const session = petSessionActivity(
      entry,
      acknowledgedAgentsByPaneKey[entry.paneKey] ?? 0,
      clockNow
    )
    const current = groups.get(agentType)
    if (!current || ACTIVITY_RANK[session.activity] > ACTIVITY_RANK[current.activity]) {
      groups.set(agentType, { agentType, ...session })
    }
  }
  return [...groups.values()].sort((a, b) => comparePetAgentTypes(a.agentType, b.agentType))
}

function petAgentRosterKey(roster: readonly PetAgentGroup[]): string {
  return roster.map((g) => `${g.agentType}:${g.activity}:${g.danceEndsAt ?? ''}`).join('|')
}

export type PetAgentRosterStoreSlice = {
  agentStatusByPaneKey: ReadonlyMap<string, AgentStatusEntry>
  acknowledgedAgentsByPaneKey: Record<string, number>
  agentStatusEpoch: number
}

/** Re-reads only when statuses, acknowledgements, the freshness epoch or the dance clock change, and keeps the
 *  previous array while the roster reads the same, so unrelated store updates re-render no pet. */
export function createPetAgentRosterSelector(
  readEpochNow: (epoch: number) => number,
  readClock: () => number,
  staleAfterMs: number
): (state: PetAgentRosterStoreSlice, clockTick: number) => readonly PetAgentGroup[] {
  let prev: (PetAgentRosterStoreSlice & { clockTick: number }) | null = null
  let cached: readonly PetAgentGroup[] = []
  let cachedKey = ''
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
    const next = selectPetAgentRoster({
      entries: state.agentStatusByPaneKey.values(),
      acknowledgedAgentsByPaneKey: state.acknowledgedAgentsByPaneKey,
      now: readEpochNow(state.agentStatusEpoch),
      staleAfterMs,
      clockNow: readClock()
    })
    const nextKey = petAgentRosterKey(next)
    if (nextKey !== cachedKey) {
      cached = next
      cachedKey = nextKey
    }
    return cached
  }
}
