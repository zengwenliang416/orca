import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { PLUGIN_THEME_GLASS_SINCE, pluginFieldDoc } from '../manifest/plugin-schema-field-docs'

const SINCE = PLUGIN_THEME_GLASS_SINCE

/** Blur radius in pixels. */
export const PLUGIN_THEME_GLASS_BLUR = { min: 0, max: 32, default: 12 } as const
/** Share of each glass surface's own color; the floor keeps text readable over a bright frame. */
export const PLUGIN_THEME_GLASS_TINT = { min: 0.5, max: 1, default: 0.75 } as const

const createGlassFields = () => ({
  blur: z
    .number()
    .min(PLUGIN_THEME_GLASS_BLUR.min)
    .max(PLUGIN_THEME_GLASS_BLUR.max)
    .optional()
    .meta(
      pluginFieldDoc(
        `How much the background behind a glass surface is blurred, in pixels, ${PLUGIN_THEME_GLASS_BLUR.min} to ${PLUGIN_THEME_GLASS_BLUR.max}. Defaults to ${PLUGIN_THEME_GLASS_BLUR.default}.`,
        SINCE,
        [12]
      )
    ),
  tint: z
    .number()
    .min(PLUGIN_THEME_GLASS_TINT.min)
    .max(PLUGIN_THEME_GLASS_TINT.max)
    .optional()
    .meta(
      pluginFieldDoc(
        `How much of each surface's own color covers the background, ${PLUGIN_THEME_GLASS_TINT.min} to ${PLUGIN_THEME_GLASS_TINT.max}. Defaults to ${PLUGIN_THEME_GLASS_TINT.default}. 1 is opaque.`,
        SINCE,
        [0.75]
      )
    )
})

/** `validate:plugin` shape: unknown keys fail authoring. */
export const pluginThemeGlassSchema = lazyZodSchema(() =>
  z
    .strictObject(createGlassFields())
    .meta(
      pluginFieldDoc(
        'With a `background`, the agent chat, its message bubbles and composer, and the sidebars become translucent and blur the background behind them. Without a background it does nothing.',
        SINCE
      )
    )
)

export type PluginThemeGlass = z.infer<typeof pluginThemeGlassSchema>

// Why per-field catch: a value added later falls back to its default instead of dropping the rest.
const tolerantGlassSchema = lazyZodSchema(() => {
  const fields = createGlassFields()
  return z.object({ blur: fields.blur.catch(undefined), tint: fields.tint.catch(undefined) })
})

/** Installed themes and the renderer: keeps every readable field; anything else reads as unset. */
export function tolerantPluginThemeGlass(value: unknown): PluginThemeGlass | undefined {
  const parsed = tolerantGlassSchema.safeParse(value)
  return parsed.success ? parsed.data : undefined
}

/** Registration field: an unreadable glass block leaves surfaces opaque, never drops the theme. */
export const tolerantPluginThemeGlassRegistration = lazyZodSchema(() =>
  tolerantGlassSchema.optional().catch(undefined)
)
