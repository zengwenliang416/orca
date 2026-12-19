import { acceptedAgentStatuses } from '@/store/slices/agent-status/status-ownership/accepted-agent-statuses'
import { defineFixture, type ComponentFixture } from '../../component-fixtures/component-fixture'
import type { AgentStatusEntry } from '../../../../shared/agent-status/contracts/agent-status-types'
import { codexV2Sprite } from '../../../../shared/pets/codex-pet-sprite-defaults'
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
  pillLeft = null,
  paddedPetFor = null,
  bloomFor = null,
  size = 60
}: {
  sessions: FakeSession[]
  rect?: PetPerchRect
  perched?: boolean
  pillLeft?: number | null
  // Gives this agent kind the padded stand-in for an imported pet.
  paddedPetFor?: string | null
  // Gives this agent kind a Codex v2 pet, when the capture script serves its sheet.
  bloomFor?: string | null
  size?: number
}): ComponentFixture {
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
      petIdByAgentType: {},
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
            petIdByAgentType: { [paddedPetFor]: PADDED_PET_ID }
          }
        : {}),
      ...(bloomFor
        ? {
            customPets: [bloomPet()],
            petIdByAgentType: { [bloomFor]: BLOOM_PET_ID }
          }
        : {})
    },
    setup: () => {
      // Stamped at render so freshness and the short dance read from the moment the scene shows.
      useAppStore.setState({ agentStatusByPaneKey: statuses(sessions) })
      window.api.ui.isWindowActive = async () => true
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

const working = (agentType: string): FakeSession => ({
  agentType,
  state: 'working',
  toolName: 'Edit'
})

export const threeKindsRunning = petScene({
  sessions: [working('antigravity'), working('claude'), { agentType: 'codex', state: 'waiting' }]
})

export const claudeAlone = petScene({ sessions: [working('claude')] })

export const codexAndAntigravity = petScene({
  sessions: [working('codex'), working('antigravity')]
})

export const unknownGetsNoPet = petScene({
  sessions: [
    working('claude'),
    working('codex'),
    working('antigravity'),
    { agentType: 'unknown', state: 'waiting' },
    { agentType: 'gemini', state: 'working', toolName: 'Read' }
  ]
})

export const nothingRunning = petScene({
  sessions: [{ agentType: 'claude', state: 'done', endedAgoMs: 60_000 }]
})

export const claudeJustFinished = petScene({
  sessions: [{ agentType: 'claude', state: 'done', succeeded: true }, working('codex')]
})

export const stepsLeftOfPill = petScene({
  pillLeft: WIDE.left + WIDE.width - PILL_WIDTH,
  sessions: [working('claude'), working('codex'), working('antigravity')]
})

export const narrowThreeKinds = petScene({
  rect: NARROW,
  sessions: [working('claude'), working('codex'), working('antigravity')]
})

export const floatingAfterDrag = petScene({
  perched: false,
  sessions: [working('claude'), working('codex')]
})

export const importedPetLyingInRow = petScene({
  paddedPetFor: 'antigravity',
  sessions: [working('claude'), working('antigravity')]
})

export const bloomFailed = petScene({
  size: 90,
  bloomFor: 'codex',
  sessions: [{ agentType: 'codex', state: 'done', failed: true }]
})
