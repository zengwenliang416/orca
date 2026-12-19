import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { BOT_ITEM_LIMITS, BOT_ITEM_STATUSES } from '../../bots/bot-items'
import { isPluginPlainLine } from './plugin-host-api-workspace-methods'
import { spec, WORKER_ONLY } from './plugin-host-method-spec'
import {
  PLUGIN_BOT_ANSWER_IMAGE_LIMITS,
  PLUGIN_BOT_ANSWER_IMAGE_MIME_TYPES
} from './plugin-bot-answer-image'

/** Host API 1.11: answer a bot item's open Needs you question as the host owner. Host API 1.14:
 *  a panel stages images that the answer then carries. */

const stagedImageId = () => z.string().trim().min(1).max(PLUGIN_BOT_ANSWER_IMAGE_LIMITS.idMaxLength)

const botItemAnswerParams = lazyZodSchema(() =>
  z
    .strictObject({
      /** The bot whose item it is, by id or name. */
      bot: z.string().trim().min(1).max(200),
      /** The item number (e.g. `"42"`) or uid. */
      item: z.string().trim().min(1).max(200),
      /** The open Needs you question's event id (e.g. `"e41"`). Refused if stale or no longer Needs you. */
      questionEventId: z.string().trim().min(1).max(128),
      /** Quick-reply option label(s) to pick (or `"<question> → <label>"` for multi-question asks). */
      replies: z.array(z.string().trim().min(1).max(700)).min(1).max(20).optional(),
      /** Owner reply text, alone or alongside `replies`. */
      text: z.string().max(BOT_ITEM_LIMITS.text).optional(),
      /** Client-supplied idempotency key; a matching retry returns the recorded answer without duplicating it. Keys are scoped to this plugin. */
      idempotencyKey: z
        .string()
        .trim()
        .min(1)
        .max(128)
        .refine(isPluginPlainLine, 'idempotencyKey must be plain text')
        .optional(),
      /** Ids from `bots.stageAnswerImage` of this plugin; the answer carries those images. */
      attachments: z
        .array(stagedImageId())
        .min(1)
        .max(PLUGIN_BOT_ANSWER_IMAGE_LIMITS.perAnswer)
        .optional()
    })
    .refine(
      (value) =>
        (value.replies !== undefined && value.replies.length > 0) || Boolean(value.text?.trim()),
      'provide replies, text, or both'
    )
)

const botItemAnswerResult = lazyZodSchema(() =>
  z.object({
    itemUid: z.string().min(1),
    itemNumber: z.number().int().positive(),
    status: z.enum(BOT_ITEM_STATUSES),
    eventId: z.string().min(1),
    /** True when the idempotency key matched an already-recorded answer and nothing new was written. */
    replayed: z.boolean()
  })
)

const stageAnswerImageParams = lazyZodSchema(() =>
  z.strictObject({
    /** The image's file name; only its last path segment is kept, with the extension `mimeType` names. */
    name: z
      .string()
      .trim()
      .min(1)
      .max(PLUGIN_BOT_ANSWER_IMAGE_LIMITS.nameMaxLength)
      .refine(isPluginPlainLine, 'name must be plain text'),
    mimeType: z.enum(PLUGIN_BOT_ANSWER_IMAGE_MIME_TYPES),
    // Why Uint8Array too: IPC between Orca's own processes may hand bytes over as a view.
    data: z
      .custom<ArrayBuffer | Uint8Array>(
        (value) => value instanceof ArrayBuffer || value instanceof Uint8Array,
        'data must be an ArrayBuffer'
      )
      // Names the type in the generated reference, which otherwise prints unrepresentable as JSON.
      .meta({ type: 'ArrayBuffer' })
  })
)

const stageAnswerImageResult = lazyZodSchema(() =>
  z.object({
    attachmentId: stagedImageId(),
    /** Epoch ms after which the id is refused; stage again then. */
    expiresAt: z.number().int()
  })
)

export const PLUGIN_BOT_ITEMS_API = {
  'bots.answerItem': spec({
    summary:
      'Answers a bot item\'s open Needs you question as the host owner, moving the item back to In progress and delivering item mail to wake the bot. Refuses with `conflict` if the item is closed, no longer Needs you, or `questionEventId` no longer matches. When two open questions offer the same label, pass "<question> → <label>" in `replies`. Pass `idempotencyKey` so retries return the recorded answer without duplicating events or mail. `attachments` names up to 4 images staged by `bots.stageAnswerImage`; an unknown, expired or other plugin\'s id is `invalid_params` and nothing is written.',
    since: 11,
    scope: 'desktop',
    capability: 'bots:answer',
    mutation: true,
    paramsSince: { attachments: 14 },
    surfaces: WORKER_ONLY,
    params: botItemAnswerParams,
    result: botItemAnswerResult
  }),
  'bots.stageAnswerImage': spec({
    summary:
      'Stages one image (PNG, JPEG, WebP or GIF, up to 5 MiB, its bytes matching `mimeType`) for a later `bots.answerItem` of this plugin, which names it in `attachments`. Returns an id valid for an hour and only for this plugin; a plugin holds up to 8 staged images (`rate_limited` beyond), and a larger image is `too_large`. Desktop app only.',
    since: 14,
    scope: 'desktop',
    capability: 'bots:answer',
    mutation: true,
    surfaces: ['panel'],
    params: stageAnswerImageParams,
    result: stageAnswerImageResult
  })
}
