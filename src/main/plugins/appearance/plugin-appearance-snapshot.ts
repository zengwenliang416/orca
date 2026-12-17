import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'

const colors = lazyZodSchema(() =>
  z.strictObject({
    app: z.string().max(16384),
    terminal: z.string().max(16384),
    backgroundFrom: z.templateLiteral(['plugin:', z.string().max(249)]).optional()
  })
)

/** One owner's published runtime colors per mode, persisted in its data folder as appearance.json. */
export const pluginAppearanceSnapshotSchema = lazyZodSchema(() =>
  z.strictObject({
    schemaVersion: z.literal(1),
    dark: colors.optional(),
    light: colors.optional()
  })
)

export type PluginAppearanceSnapshot = z.infer<typeof pluginAppearanceSnapshotSchema>
