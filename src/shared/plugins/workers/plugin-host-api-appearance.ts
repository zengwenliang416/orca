import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { spec, WORKER_ONLY } from './plugin-host-method-spec'

/** First release with the appearance methods (v1.4.251), the floor for `appearance:write`. */
export const PLUGIN_APPEARANCE_SINCE = '1.4.251'
const revision = lazyZodSchema(() => z.string().regex(/^[a-f0-9]{64}$/))
const installedThemeId = lazyZodSchema(() =>
  z.templateLiteral(['plugin:', z.string().min(1).max(249)])
)
const artifact = lazyZodSchema(() =>
  z
    .string()
    .min(1)
    .max(16 * 1024)
)

/** Conditional-update params: the read revision must still be current at apply time. */
export const pluginAppearanceApplyParams = lazyZodSchema(() =>
  z.strictObject({
    expectedRevision: revision,
    app: artifact,
    terminal: artifact
  })
)

/** At least one mode; each id names an app theme the caller itself contributes, of that mode. */
export const pluginAppearanceSelectThemeParams = lazyZodSchema(() =>
  z
    .strictObject({ light: installedThemeId.optional(), dark: installedThemeId.optional() })
    .refine((value) => value.light !== undefined || value.dark !== undefined, {
      message: 'name a light or dark theme'
    })
)

const themeModeParams = lazyZodSchema(() =>
  z.strictObject({ mode: z.enum(['light', 'dark', 'system']) })
)

/** Worker-only appearance methods; spread into the host API table. */
export const PLUGIN_APPEARANCE_API = {
  'appearance.read': spec({
    summary: 'Reads the current desktop appearance revision for a conditional update.',
    since: 4,
    scope: 'desktop',
    capability: 'appearance:write',
    mutation: false,
    surfaces: WORKER_ONLY,
    params: z.strictObject({}).optional(),
    result: z.strictObject({ revision })
  }),
  'appearance.apply': spec({
    summary:
      'Publishes owned app/editor and terminal colors and selects them in the desktop. Returns publication, not renderer acknowledgement.',
    since: 4,
    scope: 'desktop',
    capability: 'appearance:write',
    mutation: true,
    surfaces: WORKER_ONLY,
    params: pluginAppearanceApplyParams,
    result: z.strictObject({
      revision,
      themeId: z.templateLiteral(['plugin:', z.string()]),
      mode: z.enum(['dark', 'light']),
      delivery: z.literal('published')
    })
  }),
  'appearance.applyKeepingBackground': spec({
    summary:
      'Same params and checks as `appearance.apply`, and the app theme it publishes keeps the background image or video of the installed theme selected in that mode until now (applying again keeps the same one). `backgroundFrom` names that theme, or is null when none was selected. `app` may not set a background itself.',
    since: 12,
    scope: 'desktop',
    capability: 'appearance:write',
    mutation: true,
    surfaces: WORKER_ONLY,
    params: pluginAppearanceApplyParams,
    result: lazyZodSchema(() =>
      z.strictObject({
        revision,
        themeId: z.templateLiteral(['plugin:', z.string()]),
        mode: z.enum(['dark', 'light']),
        delivery: z.literal('published'),
        backgroundFrom: installedThemeId.nullable()
      })
    )
  }),
  'appearance.selectTheme': spec({
    summary:
      "Selects app themes this plugin contributes (`contributes.themes`) for light mode, dark mode or both, as the Settings picker does, with their backgrounds. Ids are `plugin:<this plugin's key>/<theme id>`; a theme of another plugin, a runtime theme from `appearance.apply`, or a theme whose mode differs from its slot is refused with `invalid_params`. Leaves the light/dark mode and terminal colors as they are. Returns the ids it selected, null for a slot it left alone; selection, not renderer acknowledgement.",
    since: 12,
    scope: 'desktop',
    capability: 'appearance:write',
    mutation: true,
    surfaces: WORKER_ONLY,
    params: pluginAppearanceSelectThemeParams,
    result: lazyZodSchema(() =>
      z.strictObject({
        light: installedThemeId.nullable(),
        dark: installedThemeId.nullable(),
        delivery: z.literal('selected')
      })
    )
  }),
  'appearance.setBackgroundOpacity': spec({
    summary:
      'Sets Background Opacity (Settings › Terminal › Window), 0 to 1: how much a theme background or window material shows through terminals and chats. 1 makes them opaque. Desktop only; the user can change it again in Settings.',
    since: 12,
    scope: 'desktop',
    capability: 'appearance:write',
    mutation: true,
    surfaces: WORKER_ONLY,
    params: lazyZodSchema(() => z.strictObject({ opacity: z.number().min(0).max(1) })),
    result: lazyZodSchema(() =>
      z.strictObject({ opacity: z.number().min(0).max(1), delivery: z.literal('set') })
    )
  }),
  'appearance.setThemeMode': spec({
    summary:
      'Switches the app to light mode, dark mode or following the system, as Settings › Appearance does, so the app theme selected for that mode paints. Desktop only; the user can change it again in Settings. Returns the mode it set.',
    since: 13,
    scope: 'desktop',
    capability: 'appearance:write',
    mutation: true,
    surfaces: WORKER_ONLY,
    params: themeModeParams,
    result: themeModeParams
  })
}
