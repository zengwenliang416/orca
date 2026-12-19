/** Host API 1.14: images a panel stages for a later `bots.answerItem` of the same plugin. */

/** Rides its own frame lane: an image is far over the 64 KiB general one. */
export const PLUGIN_STAGE_ANSWER_IMAGE_METHOD = 'bots.stageAnswerImage'

export const PLUGIN_BOT_ANSWER_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif'
] as const

export type PluginBotAnswerImageMimeType = (typeof PLUGIN_BOT_ANSWER_IMAGE_MIME_TYPES)[number]

export const PLUGIN_BOT_ANSWER_IMAGE_LIMITS = {
  /** One staged image; the staging lane's message cap is this plus an envelope. */
  maxBytes: 5 * 1024 * 1024,
  /** Images one answer may carry. */
  perAnswer: 4,
  /** Images one plugin may hold staged at once. */
  stagedPerPlugin: 8,
  /** How long an unused staged id stays valid. The file itself stays until the attachment store's sweep
   *  removes unclaimed uploads. */
  ttlMs: 60 * 60 * 1000,
  idMaxLength: 128,
  nameMaxLength: 200
} as const

const EXTENSIONS: Record<PluginBotAnswerImageMimeType, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif'
}

function startsWith(bytes: Uint8Array, prefix: readonly number[], offset = 0): boolean {
  return prefix.every((byte, index) => bytes[offset + index] === byte)
}

const ascii = (text: string): number[] => [...text].map((char) => char.charCodeAt(0))

/** The image type the bytes' signature names, or null for anything else. */
export function sniffPluginBotAnswerImageType(
  bytes: Uint8Array
): PluginBotAnswerImageMimeType | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'image/png'
  }
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return 'image/jpeg'
  }
  if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) {
    return 'image/webp'
  }
  if (startsWith(bytes, ascii('GIF87a')) || startsWith(bytes, ascii('GIF89a'))) {
    return 'image/gif'
  }
  return null
}

/** The file name the image is stored under: the last path segment, its extension set by `mimeType`. */
export function pluginBotAnswerImageFileName(
  name: string,
  mimeType: PluginBotAnswerImageMimeType
): string {
  const base = name.split(/[\\/]/).pop()?.trim() ?? ''
  const stem =
    base
      .replace(/\.[^.]*$/, '')
      .replace(/^\.+/, '')
      .trim() || 'image'
  return `${stem}${EXTENSIONS[mimeType]}`
}
