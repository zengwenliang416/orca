import { acceptedAgentStatuses } from '@/store/slices/agent-status/status-ownership/accepted-agent-statuses'
import { defineFixture, type ComponentFixture } from '../../component-fixtures/component-fixture'
import type { AgentStatusEntry } from '../../../../shared/agent-status/contracts/agent-status-types'
import type { PetPerchRect } from './pet-composer-perch'
import { useAppStore } from '@/store'
import { PetOverlay } from './PetOverlay'

type FakeSession = {
  agentType: string
  state: AgentStatusEntry['state']
  toolName?: string
  reply?: string
  endedAgoMs?: number
  succeeded?: boolean
}

const WIDE: PetPerchRect = { left: 40, top: 300, width: 640, obstacles: [] }
const NARROW: PetPerchRect = { left: 40, top: 300, width: 150, obstacles: [] }

function statuses(sessions: FakeSession[]) {
  const now = Date.now()
  return acceptedAgentStatuses(
    sessions.map((session, index): [string, AgentStatusEntry] => {
      const paneKey = `fixture-tab-${index}:leaf`
      return [
        paneKey,
        {
          paneKey,
          agentType: session.agentType,
          state: session.state,
          prompt: 'Fixture turn',
          updatedAt: now,
          stateStartedAt: now - (session.endedAgoMs ?? 0),
          stateHistory: [],
          ...(session.toolName ? { toolName: session.toolName } : {}),
          ...(session.reply ? { lastAssistantMessage: session.reply } : {}),
          ...(session.succeeded
            ? {
                mainAgent: {
                  state: 'done' as const,
                  outcome: 'success' as const,
                  stateStartedAt: now
                }
              }
            : {})
        }
      ]
    })
  )
}

function ComposerStandIn({ rect }: { rect: PetPerchRect }): React.JSX.Element {
  return (
    <div
      className="fixed rounded-xl border border-border bg-card px-3 py-2 text-sm text-muted-foreground"
      style={{ left: rect.left, top: rect.top, width: rect.width, height: 96 }}
    >
      Ask anything, @ to mention files, / for commands
    </div>
  )
}

function petScene({
  sessions,
  rect = WIDE,
  perched = true,
  windowActive = true
}: {
  sessions: FakeSession[]
  rect?: PetPerchRect
  perched?: boolean
  windowActive?: boolean
}): ComponentFixture {
  return defineFixture({
    width: rect.left * 2 + rect.width,
    store: {
      petVisible: true,
      petSize: 72,
      petPerchOnComposer: perched,
      petPerchComposerRects: perched ? { 'fixture-composer': rect } : {}
    },
    setup: () => {
      // Stamped at render so freshness and the short dance read from the moment the scene shows.
      useAppStore.setState({ agentStatusByPaneKey: statuses(sessions) })
      window.api.ui.isWindowActive = async () => windowActive
      window.api.ui.onWindowActiveChanged = () => () => {}
    },
    render: () => (
      <div style={{ height: rect.top + 120 }}>
        <ComposerStandIn rect={rect} />
        <PetOverlay />
      </div>
    )
  })
}

export const loneIdle = petScene({ sessions: [] })

export const claudeRunningCodexWaiting = petScene({
  sessions: [
    { agentType: 'claude', state: 'working', toolName: 'Edit' },
    { agentType: 'codex', state: 'waiting' }
  ]
})

export const claudeSingingCodexReview = petScene({
  sessions: [
    { agentType: 'claude', state: 'working', reply: 'Here is the plan:' },
    { agentType: 'codex', state: 'done', endedAgoMs: 60_000 }
  ]
})

const threeKinds: FakeSession[] = [
  { agentType: 'claude', state: 'working', toolName: 'Bash' },
  { agentType: 'codex', state: 'working', toolName: 'Read' },
  { agentType: 'gemini', state: 'done', succeeded: true }
]

export const threeKindsGeminiJustFinished = petScene({ sessions: threeKinds })

export const narrowThreeKinds = petScene({ sessions: threeKinds, rect: NARROW })

export const inactiveWindowStandsStill = petScene({
  sessions: threeKinds.slice(0, 2),
  windowActive: false
})

export const floatingAfterDrag = petScene({ sessions: threeKinds.slice(0, 2), perched: false })

export const oneRunnerRoundTrip = petScene({
  sessions: [{ agentType: 'claude', state: 'working', toolName: 'Edit' }]
})

export const runnerMeetsThinker = petScene({
  sessions: [
    { agentType: 'claude', state: 'working', toolName: 'Edit' },
    { agentType: 'codex', state: 'working', toolName: 'Read' }
  ]
})

export const fourKindsThreeShown = petScene({
  sessions: [
    { agentType: 'claude', state: 'working', toolName: 'Edit' },
    { agentType: 'codex', state: 'waiting' },
    { agentType: 'gemini', state: 'working', toolName: 'Read' },
    { agentType: 'opencode', state: 'done', endedAgoMs: 60_000 }
  ]
})
