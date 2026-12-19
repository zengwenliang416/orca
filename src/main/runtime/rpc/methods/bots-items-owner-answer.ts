// `bots.items.owner.answer`: answer an open Needs you question as the owner from a plain CLI
// process (local or paired --environment) or an authorized plugin worker. Refuses agent sessions,
// Orca terminals, and bot-share callers so an agent or teammate cannot forge an owner answer.
import type { z } from 'zod'
import {
  botItemEventId,
  isOpenBotItemStatus,
  parseBotItemEventId
} from '../../../../shared/bots/bot-items'
import { BotItemsOwnerAnswer } from '../../../../shared/rpc-contract/bots-items-params'
import { BotItemError } from '../../../bots/bot-item-error'
import type { BotItemCommentAttached } from '../../../bots/bot-item-comment-attachments'
import { rememberAdmittedCommentClaim } from '../../../bots/bot-item-comment-admitted-claims'
import type { BotItemsRemote } from '../../../bots/bot-items-ops'
import type { BotItemRecord } from '../../../bots/bot-items-schema'
import type { BotItemOwnerActor } from '../../../bots/bot-items-input'
import { defineMethod, type RpcContext } from '../core'
import { assertItemsOfBot, pairedPersonOf } from './bots-items-owner-person'
import { botItemsForClient } from './bots-items-waiting-compat'
import { resolveItem } from './bots-items-write-support'
import { admitOwnerStoredImages } from './bots-items-owner-images'

function ownerAnswerActor(context: RpcContext): BotItemOwnerActor {
  if (context.callerScope?.kind === 'bot-share') {
    throw new BotItemError(
      'not_owner',
      'Only the host owner can answer a Needs you question this way.'
    )
  }
  if (context.orchestrationCaller !== undefined) {
    throw new BotItemError(
      'not_owner',
      'Only your owner can answer a Needs you question; an agent session or worker cannot answer on the owner’s behalf.'
    )
  }
  const evidence = context.orchestrationCompatibilityEvidence
  if (
    evidence?.agentSessionId !== undefined ||
    evidence?.terminalHandle !== undefined ||
    evidence?.paneKey !== undefined ||
    evidence?.launchToken !== undefined
  ) {
    throw new BotItemError(
      'not_owner',
      'Only your owner can answer a Needs you question; run this outside an agent session or Orca terminal, or from an authorized plugin.'
    )
  }
  context.runtime.bots.assertEnabled()
  const person = pairedPersonOf(context)
  return {
    kind: 'owner',
    ...(context.pairedDeviceId ? { device: context.pairedDeviceId } : {}),
    ...(person ? { person } : {})
  }
}

/** The answer's images, claimed for the item's chat; null for a retry of an answer already
 *  recorded, which writes nothing new. An item that has moved on is refused before any claim. */
async function admitAnswerImages(
  { runtime }: RpcContext,
  store: BotItemsRemote,
  item: BotItemRecord,
  questionEventId: number,
  params: z.output<typeof BotItemsOwnerAnswer>
): Promise<BotItemCommentAttached | null> {
  if (
    params.idempotencyKey !== undefined &&
    (await store.ownerCommentByRequest(item.uid, params.idempotencyKey)) !== null
  ) {
    return null
  }
  if (!isOpenBotItemStatus(item.status)) {
    throw new BotItemError('item_closed', `Item ${item.number} is closed.`)
  }
  if (item.status !== 'needs_you' || item.questionEvent !== questionEventId) {
    throw new BotItemError(
      'item_changed',
      `Item ${item.number} is no longer waiting on question ${botItemEventId(questionEventId)}.`
    )
  }
  return admitOwnerStoredImages(runtime, item, params.text ?? '', params.images ?? [])
}

export const BOT_ITEM_OWNER_ANSWER_METHOD = defineMethod({
  name: 'bots.items.owner.answer',
  permission: 'workspace',
  share: 'not-shared',
  params: BotItemsOwnerAnswer,
  handler: async (params, context) => {
    const actor = ownerAnswerActor(context)
    const questionEventId = parseBotItemEventId(params.questionEventId)
    if (questionEventId === null) {
      throw new BotItemError('invalid_argument', '--question-event takes an event id such as e41.')
    }
    const { botItems } = context.runtime
    const store = botItems.store()
    const item = await resolveItem(store, params.item)
    assertItemsOfBot(params.botId, [item])
    const attached = params.images
      ? await admitAnswerImages(context, store, item, questionEventId, params)
      : null
    // Recheck plugin approval after async item lookup, right before mutating store state.
    context.plugin?.assertActive?.()
    const outcome = await store.ownerAnswer(
      item.uid,
      {
        questionEventId,
        ...(params.replies ? { replies: params.replies } : {}),
        ...(params.text !== undefined ? { text: params.text } : {}),
        ...(params.idempotencyKey !== undefined ? { idempotencyKey: params.idempotencyKey } : {}),
        ...(attached ? { images: attached.images } : {})
      },
      actor
    )
    if (attached?.claimed && !outcome.replayed) {
      rememberAdmittedCommentClaim(store, outcome.eventId, attached.claimed)
    }
    const updated = (await store.get(item.uid)) ?? item
    if (!outcome.replayed) {
      botItems.changed([updated])
    }
    // Drain owed mail on matching retries too so an initial mail-delivery failure recovers without duplicating accepted mail.
    await botItems.sendOwedMail()
    const [shown] = botItemsForClient(await botItems.views([updated]), context)
    return {
      item: shown!,
      eventId: botItemEventId(outcome.eventId),
      replayed: outcome.replayed
    }
  }
})
