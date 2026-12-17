import { parseBotItemEventId } from '../../../../shared/bots/bot-items'
import { BotItemsOwnerOpened } from '../../../../shared/rpc-contract/bots-items-params'
import { SHARE_BY_BOT } from '../../../../shared/bots/bot-share-rpc-methods'
import { BotItemError } from '../../../bots/bot-item-error'
import { defineMethod } from '../core'
import { markItemsSeen, ownerActor } from './bots-items-owner-person'

/** Records how far the owner has read a bot's item activity. */
export const BOT_ITEM_OWNER_OPENED_METHOD = defineMethod({
  name: 'bots.items.owner.opened',
  permission: 'workspace',
  share: SHARE_BY_BOT,
  params: BotItemsOwnerOpened,
  handler: async (params, context) => {
    ownerActor(context)
    const { runtime } = context
    const requested =
      params.seenEventId !== undefined ? parseBotItemEventId(params.seenEventId) : null
    if (params.seenEventId !== undefined && requested === null) {
      throw new BotItemError('invalid_argument', 'seenEventId takes an event id such as e41.')
    }
    const latest = await runtime.botItems.store().latestEventId(params.botId)
    const target = requested !== null ? Math.min(requested, latest) : latest
    return { seenEventId: await markItemsSeen(context, params.botId, target) }
  }
})
