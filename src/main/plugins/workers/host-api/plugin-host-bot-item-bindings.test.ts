import { existsSync, mkdtempSync, readdirSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { agentSessionConversationView } from '../../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { botItemEventId } from '../../../../shared/bots/bot-items'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { BotItemsStore } from '../../../bots/bot-items-store'
import { makeTestBot } from '../../../bots/bot.test-fixture'
import { setStructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { StructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-host'
import { agentSessionRecordFixture } from '../../../native-chat/testing/agent-session-record-test-fixture'
import { OrchestrationDb } from '../../../runtime/orchestration/db/orchestration-db'
import type { OrcaRuntimeService } from '../../../runtime/orca-runtime'
import { RpcDispatcher } from '../../../runtime/rpc/dispatcher'
import { BOT_METHODS } from '../../../runtime/rpc/methods/bots'
import { BOT_ITEMS_OWNER_METHODS } from '../../../runtime/rpc/methods/bots-items-owner-methods'
import { pluginRuntimeRpc } from '../../runtime/plugin-runtime-rpc'
import { executePluginHostCall } from './plugin-host-methods'
import { pluginHostCallRevoked, type PluginHostCallScope } from './plugin-host-call-scope'
import type { PluginHostServices } from './plugin-host-method-bindings'
import type { PluginAuditEntry } from '../../logging/plugin-audit-log'
import type { PluginCapabilityKind } from '../../../../shared/plugins/capabilities/plugin-capabilities'
import { AgentSessionAttachmentStore } from '../../../native-chat/agent-session-attachments/agent-session-attachment-store'
import { setAgentSessionAttachmentStore } from '../../../native-chat/agent-session-attachments/agent-session-attachment-store-registry'
import { agentSessionAttachmentStoreRoot } from '../../../native-chat/agent-session-attachments/agent-session-attachment-references'
import {
  claimAgentSessionAttachmentsInTransaction,
  finishUploadSweep,
  listUploadsBeingSwept,
  markUnclaimedUploadForSweep,
  pruneAgentSessionAttachmentClaims
} from '../../../native-chat/agent-session-attachments/agent-session-attachment-claims'
import {
  UNCLAIMED_ATTACHMENT_MAX_AGE_MS,
  sweepAgentSessionAttachments
} from '../../../native-chat/agent-session-attachments/agent-session-attachment-sweep'
import {
  closeTestJournalHostDatabases,
  openTestJournalHostDatabase
} from '../../../native-chat/agent-session-journal/store-lifecycle/journal-host-database-test-support'
import { botItemMailId } from '../../../runtime/rpc/methods/bots-items-mail'
import { PluginBotAnswerImageStaging } from './plugin-bot-answer-images'
import {
  PLUGIN_HOST_API_MINOR,
  pluginFrameMethodsFor,
  pluginHostApiMinorFor,
  pluginHostMethodsFor
} from '../../../../shared/plugins/workers/plugin-host-api'

const CHAT_ID = '11111111-1111-4111-8111-111111111111'
const STAGED_AT = 1_800_000_000_000
const BOT = makeTestBot({
  id: 'bot-board',
  name: 'DecisionBot',
  folderWorkspaceId: 'decision-home',
  chatSessionId: CHAT_ID
})
const AGENT = { kind: 'bot', botId: BOT.id, chatId: CHAT_ID } as const

type AnswerImagesHarness = {
  store: AgentSessionAttachmentStore
  staging: PluginBotAnswerImageStaging
  journal: ReturnType<typeof openTestJournalHostDatabase>
  /** The sessions each claim was made for, in order. */
  claimedFor: string[]
  clock: { now: number }
}

type PluginHarness = {
  items: BotItemsStore
  mail: OrchestrationDb
  notified: string[]
  auditEntries: PluginAuditEntry[]
  services: PluginHostServices
  images: AnswerImagesHarness | null
  createNeedsYouItem: () => { uid: string; number: number; questionEventId: string }
  dispose: () => void
}

const harnesses: PluginHarness[] = []
afterEach(async () => {
  setStructuredAgentSessionHost(null)
  setAgentSessionAttachmentStore(null)
  harnesses.splice(0).forEach((entry) => entry.dispose())
  await closeTestJournalHostDatabases()
})

/** A real chat attachment store and journal claims under a temp folder, with staging on a fixed clock. */
function createAnswerImages(
  chats: ReadonlyMap<string, unknown>
): AnswerImagesHarness & { dir: string } {
  const dir = mkdtempSync(join(tmpdir(), 'orca-plugin-answer-images-'))
  const journal = openTestJournalHostDatabase(dir)
  const store = new AgentSessionAttachmentStore(agentSessionAttachmentStoreRoot(dir), {
    hasSession: (sessionId) => chats.has(sessionId)
  })
  const claimedFor: string[] = []
  const clock = { now: STAGED_AT }
  setAgentSessionAttachmentStore(store, async (sessionId, body) => {
    claimedFor.push(sessionId)
    journal.writeAutocommit((db) =>
      claimAgentSessionAttachmentsInTransaction(db, {
        stateDirectory: dir,
        sessionId,
        body,
        required: true,
        now: clock.now
      })
    )
  })
  const staging = new PluginBotAnswerImageStaging(
    (fileName, bytes) => store.storeFile(fileName, bytes),
    () => clock.now
  )
  return { dir, store, staging, journal, claimedFor, clock }
}

function createPluginHarness(options?: { botShareScope?: boolean; images?: true }): PluginHarness {
  const items = BotItemsStore.open(':memory:')
  const mail = new OrchestrationDb(':memory:')
  const notified: string[] = []
  const auditEntries: PluginAuditEntry[] = []
  const chats = new Map([
    [
      CHAT_ID,
      agentSessionConversationView(
        agentSessionRecordFixture({
          sessionId: CHAT_ID,
          location: { workspaceId: folderWorkspaceKey(BOT.folderWorkspaceId) }
        })
      )
    ]
  ])
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the read-side chat lookup is used by sendBotItemMail.
  setStructuredAgentSessionHost({
    deps: {
      store: {
        getConversation: (id: string) => chats.get(id) ?? null,
        listConversations: () => [...chats.values()],
        isSessionTabRetired: () => false
      }
    }
  } as unknown as StructuredAgentSessionHost)

  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: tests bots.answerItem end-to-end against real BotItemsStore, RpcDispatcher, and executePluginHostCall.
  const runtime = {
    getRuntimeId: () => 'rt-plugin-bot-answer-test',
    getOrchestrationDb: () => mail,
    getExistingOrchestrationDb: () => mail,
    ensureStructuredAgentSessionHost: async () => {},
    publishStructuredAgentSessionTab: async () => {},
    getWebhooks: () => null,
    getUIState: () => ({}),
    getConnectorCloud: () => null,
    servesWithoutWindow: () => false,
    listAutomations: () => [],
    listAutomationsForScope: () => ({ automations: [] }),
    listAutomationRunsByAutomation: () => [],
    chatTabPersonOf: () => 'owner',
    notifyMessageArrived: (to: string) => {
      notified.push(to)
    },
    lookAround: { botOfLook: () => null, botOfTidyUp: () => null },
    bots: {
      list: () => [BOT],
      listing: () => ({ bots: [BOT], botsEnabled: true }),
      assertEnabled: () => {}
    },
    botItems: {
      store: () => items,
      openedStore: () => items,
      opened: () => items,
      needsYouCounts: async () => null,
      views: async (records: readonly ReturnType<BotItemsStore['get']>[]) =>
        records.filter(Boolean).map((record) => ({
          uid: record!.uid,
          number: record!.number,
          owner: { botId: record!.ownerBotId, name: BOT.name },
          title: record!.title,
          description: record!.description,
          doneMeans: record!.doneMeans,
          status: record!.status,
          chat: { id: record!.chatId, kind: 'home', title: null },
          madeBy: null,
          question: null,
          closeNote: record!.closeNote,
          wait: null,
          links: [],
          version: record!.version,
          lastEventId: botItemEventId(record!.lastEventId),
          othersLastEventId: botItemEventId(record!.lastEventId),
          snoozedUntil: record!.snoozedUntil,
          lastActivityAt: record!.lastActivityAt,
          createdAt: record!.createdAt,
          updatedAt: record!.updatedAt,
          closedAt: record!.closedAt
        })),
      changed: () => {},
      sendOwedMail: async () => {
        const { mails } = items.owedMail(0)
        for (const owed of mails) {
          const { sendBotItemMail } = await import('../../../runtime/rpc/methods/bots-items-mail')
          if (await sendBotItemMail(runtime, owed)) {
            items.markMailSent(owed.changes.map(({ event }) => event.id))
          }
        }
      }
    }
  } as unknown as OrcaRuntimeService

  const methods = [
    ...BOT_METHODS.filter((method) => method.name === 'bots.list'),
    ...BOT_ITEMS_OWNER_METHODS
  ]
  const runtimeRpc = options?.botShareScope
    ? async (method: string, params: unknown) => {
        const dispatcher = new RpcDispatcher({
          runtime,
          methods,
          callerScope: { kind: 'bot-share', botId: BOT.id, accountId: 'acct-teammate' }
        })
        const res = await dispatcher.dispatch({ id: 'r1', authToken: 't', method, params })
        if (!res.ok) {
          throw Object.assign(new Error(res.error.message), { code: res.error.code })
        }
        return res.result
      }
    : pluginRuntimeRpc(runtime, methods)

  const images = options?.images ? createAnswerImages(chats) : null
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the bots methods only read runtimeRpc and botAnswerImages from services.
  const services = {
    runtimeRpc,
    botAnswerImages: images?.staging ?? null
  } as unknown as PluginHostServices

  const harness: PluginHarness = {
    items,
    mail,
    notified,
    auditEntries,
    services,
    images,
    createNeedsYouItem: () => {
      const { uid } = items.add(
        {
          ownerBotId: BOT.id,
          chatId: CHAT_ID,
          source: { kind: 'home', title: null },
          title: 'Pick rollout strategy',
          status: 'working',
          links: []
        },
        AGENT
      )
      items.set(
        uid,
        {
          status: 'needs_you',
          ask: {
            questions: [
              {
                prompt: 'Which rollout?',
                options: [{ label: 'Canary' }, { label: 'All at once' }]
              }
            ]
          }
        },
        AGENT
      )
      const setupMails = items.owedMail(0).mails
      items.markMailSent(setupMails.flatMap((m) => m.changes.map(({ event }) => event.id)))
      const record = items.get(uid)!
      return {
        uid,
        number: record.number,
        questionEventId: botItemEventId(record.questionEvent!)
      }
    },
    dispose: () => {
      items.dispose()
      mail.close()
      if (images) {
        rmSync(images.dir, { recursive: true, force: true })
      }
    }
  }
  harnesses.push(harness)
  return harness
}

describe('plugin host API bots.answerItem', () => {
  it('answers an open Needs you item for an authorized worker plugin, audits the mutation, and replays idempotently', async () => {
    const h = createPluginHarness()
    const created = h.createNeedsYouItem()
    const audit = {
      record: async (entry: PluginAuditEntry) => {
        h.auditEntries.push(entry)
      }
    }

    const first = await executePluginHostCall({
      pluginId: 'acme.decision-board',
      method: 'bots.answerItem',
      params: {
        bot: 'decisionbot',
        item: String(created.number),
        questionEventId: created.questionEventId,
        replies: ['Canary'],
        idempotencyKey: 'tap-1'
      },
      surface: 'worker',
      grantedCapabilities: ['bots:answer'],
      services: h.services,
      audit
    })

    expect(first).toEqual({
      ok: true,
      value: {
        itemUid: created.uid,
        itemNumber: created.number,
        status: 'working',
        eventId: expect.stringMatching(/^e\d+$/),
        replayed: false
      }
    })
    expect(h.items.get(created.uid)?.status).toBe('working')
    expect(h.notified).toEqual([`orca_session_id:${CHAT_ID}`])
    expect(h.auditEntries.map((entry) => [entry.actor, entry.method, entry.outcome])).toEqual([
      ['plugin:acme.decision-board', 'bots.answerItem', 'attempt'],
      ['plugin:acme.decision-board', 'bots.answerItem', 'ok']
    ])

    // Retrying with the same key returns the recorded answer cleanly.
    const retry = await executePluginHostCall({
      pluginId: 'acme.decision-board',
      method: 'bots.answerItem',
      params: {
        bot: BOT.id,
        item: created.uid,
        questionEventId: created.questionEventId,
        replies: ['Canary'],
        idempotencyKey: 'tap-1'
      },
      surface: 'worker',
      grantedCapabilities: ['bots:answer'],
      services: h.services,
      audit
    })
    expect(retry).toEqual({
      ok: true,
      value: {
        itemUid: created.uid,
        itemNumber: created.number,
        status: 'working',
        eventId: first.ok ? (first.value as { eventId: string }).eventId : '',
        replayed: true
      }
    })
    expect(h.notified).toHaveLength(1)

    // Another plugin reusing the same raw key does not collide (idempotency keys are scoped per plugin);
    // since the item is already working, it receives conflict.
    const otherPlugin = await executePluginHostCall({
      pluginId: 'other.board',
      method: 'bots.answerItem',
      params: {
        bot: BOT.id,
        item: created.uid,
        questionEventId: created.questionEventId,
        replies: ['Canary'],
        idempotencyKey: 'tap-1'
      },
      surface: 'worker',
      grantedCapabilities: ['bots:answer'],
      services: h.services,
      audit
    })
    expect(otherPlugin).toMatchObject({ ok: false, code: 'conflict' })
  })

  it('refuses plugins without bots:answer capability, non-worker surfaces, revoked plugins, and bot-share scopes', async () => {
    const h = createPluginHarness()
    const created = h.createNeedsYouItem()
    const audit = {
      record: async (entry: PluginAuditEntry) => {
        h.auditEntries.push(entry)
      }
    }
    const params = {
      bot: BOT.id,
      item: created.uid,
      questionEventId: created.questionEventId,
      replies: ['Canary']
    }

    // 1. Missing capability.
    const deniedCap = await executePluginHostCall({
      pluginId: 'acme.unprivileged',
      method: 'bots.answerItem',
      params,
      surface: 'worker',
      grantedCapabilities: ['workspace:read'],
      services: h.services,
      audit
    })
    expect(deniedCap).toMatchObject({ ok: false, code: 'capability_denied' })

    // 2. Non-worker surface (panel).
    const deniedSurface = await executePluginHostCall({
      pluginId: 'acme.panel',
      method: 'bots.answerItem',
      params,
      surface: 'panel',
      grantedCapabilities: ['bots:answer'],
      services: h.services,
      audit
    })
    expect(deniedSurface).toMatchObject({ ok: false, code: 'not_permitted' })

    // 3. Revoked plugin approval.
    const revokedScope: PluginHostCallScope = {
      assertActive: () => {
        throw pluginHostCallRevoked()
      }
    }
    const revoked = await executePluginHostCall({
      pluginId: 'acme.revoked',
      method: 'bots.answerItem',
      params,
      surface: 'worker',
      grantedCapabilities: ['bots:answer'],
      services: h.services,
      audit,
      scope: revokedScope
    })
    expect(revoked).toMatchObject({ ok: false, code: 'consent_required' })

    // 4. Unprivileged bot-share caller scope cannot forge owner answers.
    const shareHarness = createPluginHarness({ botShareScope: true })
    const shareItem = shareHarness.createNeedsYouItem()
    const forged = await executePluginHostCall({
      pluginId: 'acme.decision-board',
      method: 'bots.answerItem',
      params: {
        bot: BOT.id,
        item: shareItem.uid,
        questionEventId: shareItem.questionEventId,
        replies: ['Canary']
      },
      surface: 'worker',
      grantedCapabilities: ['bots:answer'],
      services: shareHarness.services,
      audit
    })
    expect(forged.ok).toBe(false)
    expect(shareHarness.items.get(shareItem.uid)?.status).toBe('needs_you')
    expect(h.items.get(created.uid)?.status).toBe('needs_you')
  })

  it('keeps namespaced idempotency keys within the 256-char RPC limit for max-length plugin ids and keys', async () => {
    const h = createPluginHarness()
    const created = h.createNeedsYouItem()
    const audit = {
      record: async (entry: PluginAuditEntry) => {
        h.auditEntries.push(entry)
      }
    }
    const maxPluginId = `${'a'.repeat(64)}.${'b'.repeat(64)}`
    const otherMaxPluginId = `${'a'.repeat(64)}.${'c'.repeat(64)}`
    const maxKey = 'k'.repeat(128)
    expect(maxPluginId).toHaveLength(129)
    expect(maxKey).toHaveLength(128)

    const first = await executePluginHostCall({
      pluginId: maxPluginId,
      method: 'bots.answerItem',
      params: {
        bot: BOT.id,
        item: created.uid,
        questionEventId: created.questionEventId,
        replies: ['Canary'],
        idempotencyKey: maxKey
      },
      surface: 'worker',
      grantedCapabilities: ['bots:answer'],
      services: h.services,
      audit
    })
    expect(first).toMatchObject({ ok: true, value: { replayed: false, status: 'working' } })

    const commentEvent = h.items
      .events(created.uid, 0, 20)
      .find((entry) => entry.kind === 'commented' && entry.actor.kind === 'owner')!
    const storedKey = commentEvent.data.requestId
    expect(typeof storedKey).toBe('string')
    expect((storedKey as string).length).toBeLessThanOrEqual(256)

    // Same max-length plugin + key replays cleanly.
    const retry = await executePluginHostCall({
      pluginId: maxPluginId,
      method: 'bots.answerItem',
      params: {
        bot: BOT.id,
        item: created.uid,
        questionEventId: created.questionEventId,
        replies: ['Canary'],
        idempotencyKey: maxKey
      },
      surface: 'worker',
      grantedCapabilities: ['bots:answer'],
      services: h.services,
      audit
    })
    expect(retry).toMatchObject({ ok: true, value: { replayed: true } })

    // Distinct max-length plugin with the exact same key does not collide.
    const otherPlugin = await executePluginHostCall({
      pluginId: otherMaxPluginId,
      method: 'bots.answerItem',
      params: {
        bot: BOT.id,
        item: created.uid,
        questionEventId: created.questionEventId,
        replies: ['Canary'],
        idempotencyKey: maxKey
      },
      surface: 'worker',
      grantedCapabilities: ['bots:answer'],
      services: h.services,
      audit
    })
    expect(otherPlugin).toMatchObject({ ok: false, code: 'conflict' })
  })
})

const PLUGIN = 'acme.decision-board'
const MiB = 1024 * 1024

/** Bytes whose signature is the named type's, padded to `size`. */
function imageBytes(type: 'png' | 'jpeg' | 'webp' | 'gif', size = 64): ArrayBuffer {
  const head = {
    png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    jpeg: [0xff, 0xd8, 0xff, 0xe0],
    webp: [...'RIFF']
      .map((c) => c.charCodeAt(0))
      .concat(
        [0, 0, 0, 0],
        [...'WEBP'].map((c) => c.charCodeAt(0))
      ),
    gif: [...'GIF89a'].map((c) => c.charCodeAt(0))
  }[type]
  const bytes = new Uint8Array(size)
  bytes.set(head)
  return bytes.buffer
}

const noAudit = { record: async () => {} }

function stage(
  h: PluginHarness,
  params: Record<string, unknown>,
  overrides: {
    pluginId?: string
    surface?: 'panel' | 'worker'
    capabilities?: PluginCapabilityKind[]
  } = {}
) {
  return executePluginHostCall({
    pluginId: overrides.pluginId ?? PLUGIN,
    method: 'bots.stageAnswerImage',
    params,
    surface: overrides.surface ?? 'panel',
    grantedCapabilities: overrides.capabilities ?? ['bots:answer'],
    services: h.services,
    audit: noAudit
  })
}

async function stagedId(h: PluginHarness, pluginId = PLUGIN): Promise<string> {
  const staged = await stage(
    h,
    { name: 'shot.png', mimeType: 'image/png', data: imageBytes('png') },
    { pluginId }
  )
  if (!staged.ok) {
    throw new Error(`staging failed: ${staged.code}`)
  }
  return (staged.value as { attachmentId: string }).attachmentId
}

function answer(
  h: PluginHarness,
  created: { uid: string; questionEventId: string },
  extra: Record<string, unknown> = {},
  pluginId = PLUGIN
) {
  return executePluginHostCall({
    pluginId,
    method: 'bots.answerItem',
    params: {
      bot: BOT.id,
      item: created.uid,
      questionEventId: created.questionEventId,
      replies: ['Canary'],
      ...extra
    },
    surface: 'worker',
    grantedCapabilities: ['bots:answer'],
    services: h.services,
    audit: noAudit
  })
}

function ownerAnswerEvents(h: PluginHarness, uid: string) {
  return h.items
    .events(uid, 0, 50)
    .filter((entry) => entry.kind === 'commented' && entry.actor.kind === 'owner')
}

function storedUploads(h: PluginHarness): string[] {
  const root = h.images!.store.rootDir
  return existsSync(root) ? readdirSync(root).sort() : []
}

describe('plugin host API bots.stageAnswerImage', () => {
  it("stages PNG, JPEG, WebP and GIF from a panel, keeping only the file name with the type's extension", async () => {
    const h = createPluginHarness({ images: true })
    for (const [type, mimeType] of [
      ['png', 'image/png'],
      ['jpeg', 'image/jpeg'],
      ['webp', 'image/webp'],
      ['gif', 'image/gif']
    ] as const) {
      const staged = await stage(h, {
        name: `../../etc/${type}-shot.bin`,
        mimeType,
        data: imageBytes(type)
      })
      expect(staged).toMatchObject({
        ok: true,
        value: { attachmentId: expect.any(String), expiresAt: h.images!.clock.now + 60 * 60 * 1000 }
      })
      const id = (staged as { value: { attachmentId: string } }).value.attachmentId
      const [path] = h.images!.staging.resolve(PLUGIN, [id])
      expect(path!.startsWith(h.images!.store.rootDir)).toBe(true)
      expect(basename(path!)).toBe(`${type}-shot.${type === 'jpeg' ? 'jpg' : type}`)
      expect(existsSync(path!)).toBe(true)
    }
  })

  it('refuses an image over 5 MiB, bytes that are not the named type, workers, and plugins without bots:answer', async () => {
    const h = createPluginHarness({ images: true })
    const png = { name: 'a.png', mimeType: 'image/png' }
    expect(await stage(h, { ...png, data: imageBytes('png', 5 * MiB + 1) })).toMatchObject({
      ok: false,
      code: 'too_large'
    })
    expect(await stage(h, { ...png, data: imageBytes('jpeg') })).toMatchObject({
      ok: false,
      code: 'invalid_params'
    })
    expect(
      await stage(h, { ...png, data: imageBytes('png') }, { surface: 'worker' })
    ).toMatchObject({ ok: false, code: 'not_permitted' })
    expect(
      await stage(h, { ...png, data: imageBytes('png') }, { capabilities: ['workspace:read'] })
    ).toMatchObject({ ok: false, code: 'capability_denied' })
    expect(storedUploads(h)).toEqual([])
    // A full 5 MiB image is accepted.
    expect(await stage(h, { ...png, data: imageBytes('png', 5 * MiB) })).toMatchObject({ ok: true })
  })

  it('holds at most 8 unused staged images per plugin', async () => {
    const h = createPluginHarness({ images: true })
    for (let index = 0; index < 8; index++) {
      await stagedId(h)
    }
    expect(
      await stage(h, { name: 'a.png', mimeType: 'image/png', data: imageBytes('png') })
    ).toMatchObject({ ok: false, code: 'rate_limited' })
    // Another plugin has its own allowance.
    await expect(stagedId(h, 'other.board')).resolves.toEqual(expect.any(String))
  })

  it('reclaims a staged image nobody answered with once the store sweep finds it unclaimed', async () => {
    const h = createPluginHarness({ images: true })
    const id = await stagedId(h)
    const [path] = h.images!.staging.resolve(PLUGIN, [id])
    const { journal, store } = h.images!
    const sweep = (now: number) =>
      sweepAgentSessionAttachments(
        store,
        {
          legacyCustodyKnown: () => true,
          endLegacyCustody: () => {},
          candidate: (upload, at, mark) =>
            mark
              ? journal.writeAutocommit((db) => markUnclaimedUploadForSweep(db, upload, at))
                ? 'unclaimed'
                : 'protected'
              : 'unclaimed',
          resume: () => 'unclaimed',
          listBeingSwept: () => listUploadsBeingSwept(journal.db),
          finishSweep: (upload) => journal.writeAutocommit((db) => finishUploadSweep(db, upload)),
          pruneClaims: () => {
            journal.writeAutocommit((db) =>
              pruneAgentSessionAttachmentClaims(db, {
                root: store.rootDir,
                recordedSessionIds: new Set([CHAT_ID])
              })
            )
            return true
          }
        },
        now
      )

    // The id expires after an hour; the unclaimed file stays until the sweep's age limit.
    utimesSync(join(path!, '..'), new Date(STAGED_AT), new Date(STAGED_AT))
    h.images!.clock.now += 60 * 60 * 1000
    expect(() => h.images!.staging.resolve(PLUGIN, [id])).toThrow()
    await sweep(STAGED_AT + 60 * 60 * 1000)
    expect(existsSync(path!)).toBe(true)
    const { removed } = await sweep(STAGED_AT + UNCLAIMED_ATTACHMENT_MAX_AGE_MS + 60_000)
    expect(removed.map((dir) => basename(dir))).toEqual([basename(join(path!, '..'))])
    expect(existsSync(path!)).toBe(false)
  })
})

describe('plugin host API bots.answerItem attachments', () => {
  it("writes staged images into the answer, claims them for the item's chat, and mails them to the bot", async () => {
    const h = createPluginHarness({ images: true })
    const created = h.createNeedsYouItem()
    const ids = [await stagedId(h), await stagedId(h)]
    const paths = h.images!.staging.resolve(PLUGIN, ids)

    const result = await answer(h, created, { attachments: ids, idempotencyKey: 'send-1' })
    expect(result).toMatchObject({ ok: true, value: { status: 'working', replayed: false } })

    const [event] = ownerAnswerEvents(h, created.uid)
    expect((event!.data.images as { path: string }[]).map((image) => image.path)).toEqual(paths)
    expect(h.images!.claimedFor).toEqual([CHAT_ID])
    const claimed = h
      .images!.journal.db.prepare(
        'SELECT upload_id FROM agent_session_attachment_claims WHERE session_id=?'
      )
      .all(CHAT_ID)
      .map((row) => (row as { upload_id: string }).upload_id)
    expect(claimed.sort()).toEqual(paths.map((path) => basename(join(path, '..'))).sort())
    const delivered = h.mail.getMessageById(botItemMailId(event!.id))
    expect(JSON.parse(delivered!.payload!).images).toEqual(paths)
  })

  it("refuses another plugin's, expired and repeated ids before anything is written or claimed", async () => {
    const h = createPluginHarness({ images: true })
    const created = h.createNeedsYouItem()
    const mine = await stagedId(h)
    const theirs = await stagedId(h, 'other.board')
    const uploads = storedUploads(h)

    for (const attachments of [[theirs], [mine, mine]]) {
      expect(await answer(h, created, { attachments })).toMatchObject({
        ok: false,
        code: 'invalid_params'
      })
    }
    h.images!.clock.now += 60 * 60 * 1000 + 1
    expect(await answer(h, created, { attachments: [mine] })).toMatchObject({
      ok: false,
      code: 'invalid_params'
    })

    expect(h.items.get(created.uid)?.status).toBe('needs_you')
    expect(ownerAnswerEvents(h, created.uid)).toEqual([])
    expect(h.images!.claimedFor).toEqual([])
    expect(storedUploads(h)).toEqual(uploads)
  })

  it('replays a retry with the same key and images without a new event or claim', async () => {
    const h = createPluginHarness({ images: true })
    const created = h.createNeedsYouItem()
    const ids = [await stagedId(h)]
    const first = await answer(h, created, { attachments: ids, idempotencyKey: 'send-1' })
    const retry = await answer(h, created, { attachments: ids, idempotencyKey: 'send-1' })

    expect(retry).toMatchObject({
      ok: true,
      value: { replayed: true, eventId: (first as { value: { eventId: string } }).value.eventId }
    })
    expect(ownerAnswerEvents(h, created.uid)).toHaveLength(1)
    expect(h.images!.claimedFor).toEqual([CHAT_ID])
    // An answered image no longer counts toward the staged cap.
    for (let index = 0; index < 8; index++) {
      await stagedId(h)
    }
  })

  it('leaves images unclaimed when the item has moved on, so a later answer or the sweep can have them', async () => {
    const h = createPluginHarness({ images: true })
    const created = h.createNeedsYouItem()
    expect(await answer(h, created, {}, 'other.board')).toMatchObject({ ok: true })
    const ids = [await stagedId(h)]

    expect(await answer(h, created, { attachments: ids })).toMatchObject({
      ok: false,
      code: 'conflict'
    })
    expect(h.images!.claimedFor).toEqual([])
    expect(
      h
        .images!.journal.db.prepare('SELECT COUNT(*) AS n FROM agent_session_attachment_claims')
        .get()
    ).toEqual({ n: 0 })
    // Still staged and unused.
    expect(h.images!.staging.resolve(PLUGIN, ids)).toHaveLength(1)
  })

  it('answers without attachments exactly as before and never needs the image store', async () => {
    const h = createPluginHarness()
    const created = h.createNeedsYouItem()
    expect(await answer(h, created)).toMatchObject({ ok: true, value: { replayed: false } })
    const [event] = ownerAnswerEvents(h, created.uid)
    expect(event!.data.images).toBeUndefined()
    // A host with no staging refuses attachments instead of dropping them.
    const other = h.createNeedsYouItem()
    expect(await answer(h, other, { attachments: ['x'] })).toMatchObject({
      ok: false,
      code: 'unavailable'
    })
    expect(h.items.get(other.uid)?.status).toBe('needs_you')
  })
})

describe('host API 1.14 for plugins written against 1.13', () => {
  it('offers staging to panels only, counts attachments toward minor 14, and takes no raw image paths', async () => {
    expect(PLUGIN_HOST_API_MINOR).toBe(14)
    expect(pluginFrameMethodsFor('panel', true)).toContain('bots.stageAnswerImage')
    expect(pluginHostMethodsFor('worker')).not.toContain('bots.stageAnswerImage')
    expect(pluginHostApiMinorFor(['bots.answerItem'], 'worker')).toBe(14)

    const h = createPluginHarness({ images: true })
    const created = h.createNeedsYouItem()
    expect(await answer(h, created, { images: ['/etc/hosts'] })).toMatchObject({
      ok: false,
      code: 'invalid_params'
    })
    expect(await answer(h, created, { attachments: [] })).toMatchObject({
      ok: false,
      code: 'invalid_params'
    })
    expect(ownerAnswerEvents(h, created.uid)).toEqual([])
  })
})
