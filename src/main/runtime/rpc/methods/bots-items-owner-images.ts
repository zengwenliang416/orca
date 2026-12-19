// Owner-sent images on the bot's host: admitted as a comment's are, for the item's chat.
import {
  admitBotItemCommentAttachments,
  type BotItemCommentAttached
} from '../../../bots/bot-item-comment-attachments'
import type { BotItemRecord } from '../../../bots/bot-items-schema'
import { botMailSession } from '../../../bots/bot-mail-chat'
import {
  getAgentSessionAttachmentClaimer,
  getAgentSessionAttachmentStore
} from '../../../native-chat/agent-session-attachments/agent-session-attachment-store-registry'
import type { RpcContext } from '../core'

/** The item's chat's live session; null when that chat is gone. */
export async function botItemChatOf(
  runtime: RpcContext['runtime'],
  item: BotItemRecord
): Promise<{ sessionId: string; title: null } | null> {
  const bot = runtime.bots.list().find((entry) => entry.id === item.ownerBotId)
  return bot ? { sessionId: await botMailSession(runtime, bot, item.chatId), title: null } : null
}

/** `paths` are uploads already committed in this host's store, never copied from disk; each is
 *  claimed for the item's chat before the caller writes the event that names it. */
export async function admitOwnerStoredImages(
  runtime: RpcContext['runtime'],
  item: BotItemRecord,
  text: string,
  paths: readonly string[]
): Promise<BotItemCommentAttached> {
  await runtime.ensureStructuredAgentSessionHost().catch(() => undefined)
  return admitBotItemCommentAttachments(
    {
      store: getAgentSessionAttachmentStore(),
      local: false,
      claim: getAgentSessionAttachmentClaimer(),
      chat: () => botItemChatOf(runtime, item)
    },
    text,
    paths
  )
}
