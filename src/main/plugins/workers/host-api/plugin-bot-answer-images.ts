import { randomUUID } from 'node:crypto'
import {
  PLUGIN_BOT_ANSWER_IMAGE_LIMITS,
  pluginBotAnswerImageFileName,
  sniffPluginBotAnswerImageType,
  type PluginBotAnswerImageMimeType
} from '../../../../shared/plugins/workers/plugin-bot-answer-image'
import { PluginHostCallError } from './plugin-host-call-scope'

/** Writes one image into the chat attachment store as an unclaimed upload; returns its store path. */
export type PluginBotAnswerImageWriter = (fileName: string, bytes: Buffer) => Promise<string>

/** `used`: an answer carries it; it resolves for that answer's retries until it expires. */
type StagedImage = { path: string; expiresAt: number; used: boolean }

/**
 * The images each plugin's panels staged for `bots.answerItem`, by id. The files sit unclaimed in
 * the chat attachment store until an answer claims the ones it names for the item's chat; the
 * store's sweep removes the rest. Ids live in memory, expire, and work only for the plugin that
 * staged them.
 */
export class PluginBotAnswerImageStaging {
  private readonly staged = new Map<string, Map<string, StagedImage>>()

  constructor(
    private readonly write: PluginBotAnswerImageWriter,
    private readonly now: () => number = Date.now
  ) {}

  async stage(
    pluginId: string,
    image: { name: string; mimeType: PluginBotAnswerImageMimeType; data: ArrayBuffer | Uint8Array }
  ): Promise<{ attachmentId: string; expiresAt: number }> {
    const bytes = image.data instanceof Uint8Array ? image.data : new Uint8Array(image.data)
    if (bytes.byteLength === 0) {
      throw new PluginHostCallError('invalid_params', 'data is empty')
    }
    if (bytes.byteLength > PLUGIN_BOT_ANSWER_IMAGE_LIMITS.maxBytes) {
      throw new PluginHostCallError('too_large', 'an answer image is at most 5 MiB')
    }
    if (sniffPluginBotAnswerImageType(bytes) !== image.mimeType) {
      throw new PluginHostCallError('invalid_params', `data is not a ${image.mimeType} image`)
    }
    const images = this.live(pluginId)
    const full = () =>
      [...images.values()].filter((entry) => !entry.used).length >=
      PLUGIN_BOT_ANSWER_IMAGE_LIMITS.stagedPerPlugin
    const refuseFull = () =>
      new PluginHostCallError(
        'rate_limited',
        'this plugin already holds 8 staged images; answer with them or wait for them to expire'
      )
    if (full()) {
      throw refuseFull()
    }
    const path = await this.write(
      pluginBotAnswerImageFileName(image.name, image.mimeType),
      Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    )
    // A concurrent stage may have filled the table during the write; the unclaimed file is swept.
    if (full()) {
      throw refuseFull()
    }
    const attachmentId = randomUUID()
    const expiresAt = this.now() + PLUGIN_BOT_ANSWER_IMAGE_LIMITS.ttlMs
    images.set(attachmentId, { path, expiresAt, used: false })
    this.staged.set(pluginId, images)
    return { attachmentId, expiresAt }
  }

  /** The store paths of `ids`, in order; refuses the whole set if any is unknown, expired, another
   *  plugin's, or named twice. Nothing is consumed: `markUsed` does that once an answer lands. */
  resolve(pluginId: string, ids: readonly string[]): string[] {
    if (new Set(ids).size !== ids.length) {
      throw new PluginHostCallError('invalid_params', 'attachments names an image twice')
    }
    const images = this.live(pluginId)
    return ids.map((id) => {
      const image = images.get(id)
      if (!image) {
        throw new PluginHostCallError(
          'invalid_params',
          'attachments names an image this plugin has not staged, or one that expired'
        )
      }
      return image.path
    })
  }

  /** Ids an answer carries: their files now belong to the item's chat, so they stop counting
   *  toward the staged cap, and stay resolvable only so that answer's retries replay. */
  markUsed(pluginId: string, ids: readonly string[]): void {
    const images = this.staged.get(pluginId)
    for (const id of ids) {
      const image = images?.get(id)
      if (image) {
        image.used = true
      }
    }
  }

  private live(pluginId: string): Map<string, StagedImage> {
    let images = this.staged.get(pluginId)
    if (!images) {
      images = new Map<string, StagedImage>()
      this.staged.set(pluginId, images)
    }
    const now = this.now()
    for (const [id, image] of images) {
      if (image.expiresAt <= now) {
        images.delete(id)
      }
    }
    return images
  }
}
