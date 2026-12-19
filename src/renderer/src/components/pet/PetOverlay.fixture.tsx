import { acceptedAgentStatuses } from '@/store/slices/agent-status/status-ownership/accepted-agent-statuses'
import { defineFixture, type ComponentFixture } from '../../component-fixtures/component-fixture'
import type { AgentStatusEntry } from '../../../../shared/agent-status/contracts/agent-status-types'
import { codexV2Sprite } from '../../../../shared/pets/codex-pet-sprite-defaults'
import type { PetPerchRect } from './pet-composer-perch'
import { DEFAULT_PET_ID, OPENCODE_PET_ID } from './pet-model-ids'
import { useAppStore } from '@/store'
import { PetOverlay } from './PetOverlay'

type FakeSession = {
  agentType: string
  state: AgentStatusEntry['state']
  toolName?: string
  reply?: string
  endedAgoMs?: number
  succeeded?: boolean
  failed?: boolean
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
          ...(session.succeeded || session.failed
            ? {
                mainAgent: {
                  state: 'done' as const,
                  outcome: session.failed ? ('failure' as const) : ('success' as const),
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

/** A pill floating just above the composer, like the worker dock's "2 failed". */
function FloatingPill({ left, rect }: { left: number; rect: PetPerchRect }): React.JSX.Element {
  return (
    <span
      data-worker-dock-pill=""
      className="fixed flex items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs text-foreground shadow-xs"
      style={{ left, top: rect.top - 30, width: PILL_WIDTH, height: 26 }}
    >
      <span className="size-2 rounded-full bg-destructive" />2 failed
    </span>
  )
}

const PILL_WIDTH = 100
const PADDED_PET_ID = 'fixture-padded-pet'

/** A large drawing with wide transparent margins, made on a canvas, standing in for an imported pet. */
async function paddedPetPng(): Promise<ArrayBuffer> {
  const canvas = document.createElement('canvas')
  canvas.width = 600
  canvas.height = 600
  const g = canvas.getContext('2d')!
  g.fillStyle = '#7c5cff'
  g.beginPath()
  g.ellipse(300, 330, 60, 80, 0, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#ffd7a8'
  g.beginPath()
  g.arc(300, 230, 45, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#222'
  g.fillRect(282, 220, 8, 8)
  g.fillRect(310, 220, 8, 8)
  g.fillStyle = '#7c5cff'
  g.fillRect(268, 400, 22, 40)
  g.fillRect(310, 400, 22, 40)
  const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/png'))
  return blob.arrayBuffer()
}

const BLOOM_PET_ID = 'fixture-bloom'

/** A Codex v2 sheet as an older import saved it, before look rows were read; the capture script serves the bytes. */
function bloomPet() {
  const { lookDirections: _unread, ...sprite } = codexV2Sprite()
  return {
    id: BLOOM_PET_ID,
    label: 'Bloom',
    fileName: 'spritesheet.webp',
    mimeType: 'image/webp',
    kind: 'bundle' as const,
    sprite
  }
}

async function bloomSheet(): Promise<ArrayBuffer | null> {
  const response = await fetch('/__fixture-pets/bloom/spritesheet.webp')
  return response.ok ? response.arrayBuffer() : null
}

function petScene({
  sessions,
  rect = WIDE,
  perched = true,
  windowActive = true,
  pillLeft = null,
  paddedPetFor = null,
  bloomFor = null,
  tuanzi = false,
  size = 72
}: {
  sessions: FakeSession[]
  rect?: PetPerchRect
  perched?: boolean
  windowActive?: boolean
  pillLeft?: number | null
  // Gives this agent kind the padded stand-in for an imported pet.
  paddedPetFor?: string | null
  // Gives this agent kind a Codex v2 pet, when the capture script serves its sheet.
  bloomFor?: string | null
  // Claude and Codex show their own lying-still pets; otherwise walking bundled pets stand in for them.
  tuanzi?: boolean
  size?: number
}): ComponentFixture {
  const walkers: Record<string, string> = tuanzi
    ? {}
    : { claude: DEFAULT_PET_ID, codex: OPENCODE_PET_ID }
  const edge =
    pillLeft === null
      ? rect
      : { ...rect, obstacles: [{ left: pillLeft, right: pillLeft + PILL_WIDTH }] }
  return defineFixture({
    width: rect.left * 2 + rect.width,
    store: {
      petVisible: true,
      petSize: size,
      petPerchOnComposer: perched,
      petPerchComposerRects: perched ? { 'fixture-composer': edge } : {},
      petIdByAgentType: walkers,
      ...(paddedPetFor
        ? {
            customPets: [
              {
                id: PADDED_PET_ID,
                label: 'Padded',
                fileName: 'padded.png',
                mimeType: 'image/png',
                kind: 'image' as const
              }
            ],
            petIdByAgentType: { ...walkers, [paddedPetFor]: PADDED_PET_ID }
          }
        : {}),
      ...(bloomFor
        ? {
            customPets: [bloomPet()],
            petIdByAgentType: { ...walkers, [bloomFor]: BLOOM_PET_ID }
          }
        : {})
    },
    setup: () => {
      // Stamped at render so freshness and the short dance read from the moment the scene shows.
      useAppStore.setState({ agentStatusByPaneKey: statuses(sessions) })
      window.api.ui.isWindowActive = async () => windowActive
      window.api.ui.onWindowActiveChanged = () => () => {}
      if (paddedPetFor) {
        Reflect.set(window.api, 'pet', { ...window.api.pet, read: paddedPetPng })
      }
      if (bloomFor) {
        Reflect.set(window.api, 'pet', { ...window.api.pet, read: bloomSheet })
      }
    },
    render: () => (
      <div data-native-chat-root="" style={{ height: rect.top + 120 }}>
        <ComposerStandIn rect={rect} />
        {pillLeft === null ? null : <FloatingPill left={pillLeft} rect={rect} />}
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

export const threeSizesOneHeight = petScene({
  size: 60,
  paddedPetFor: 'gemini',
  sessions: [
    { agentType: 'claude', state: 'waiting' },
    { agentType: 'codex', state: 'waiting' },
    { agentType: 'gemini', state: 'waiting' }
  ]
})

export const runnerTurning = petScene({
  size: 60,
  sessions: [{ agentType: 'claude', state: 'working', toolName: 'Edit' }]
})

export const runnerMeetsPill = petScene({
  size: 60,
  pillLeft: 330,
  sessions: [
    { agentType: 'claude', state: 'working', toolName: 'Edit' },
    { agentType: 'gemini', state: 'working', toolName: 'Bash' }
  ],
  paddedPetFor: 'gemini'
})

export const bloomWalksAndTurns = petScene({
  size: 90,
  rect: { left: 40, top: 300, width: 420, obstacles: [] },
  bloomFor: 'codex',
  sessions: [{ agentType: 'codex', state: 'working', toolName: 'Edit' }]
})

export const bloomFailed = petScene({
  size: 90,
  bloomFor: 'codex',
  sessions: [{ agentType: 'codex', state: 'done', failed: true }]
})

const tuanziKinds = ['claude', 'codex', 'antigravity']

export const tuanziWorking = petScene({
  tuanzi: true,
  sessions: tuanziKinds.map((agentType) => ({ agentType, state: 'working', toolName: 'Edit' }))
})

export const tuanziWaiting = petScene({
  tuanzi: true,
  sessions: tuanziKinds.map((agentType) => ({ agentType, state: 'waiting' }))
})

export const tuanziFailed = petScene({
  tuanzi: true,
  sessions: tuanziKinds.map((agentType) => ({ agentType, state: 'done', failed: true }))
})

export const tuanziClaudeAlone = petScene({
  tuanzi: true,
  sessions: [{ agentType: 'claude', state: 'working', toolName: 'Edit' }]
})

export const tuanziBesidePill = petScene({
  tuanzi: true,
  pillLeft: 250,
  sessions: tuanziKinds.map((agentType) => ({ agentType, state: 'working', toolName: 'Edit' }))
})
