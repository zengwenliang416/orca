import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import type { PluginThemeRegistration } from '../../../shared/plugins/artifacts/plugin-theme-artifact'
import type { PluginHostParams } from '../../../shared/plugins/workers/plugin-host-api'
import { PluginHostCallError } from '../workers/host-api/plugin-host-call-scope'

/** The settings patch that selects the caller's own installed app themes in the named slots.
 *  `installed` must be the installed themes of approved plugins, without runtime overlays. */
export function prepareOwnThemeSelection(
  pluginKey: string,
  input: PluginHostParams<'appearance.selectTheme'>,
  installed: readonly PluginThemeRegistration[]
): Partial<GlobalSettings> {
  const patch: Partial<GlobalSettings> = {}
  for (const mode of ['light', 'dark'] as const) {
    const id = input[mode]
    if (id === undefined) {
      continue
    }
    const theme = installed.find((entry) => entry.id === id)
    if (!theme || theme.pluginKey !== pluginKey || !id.startsWith(`plugin:${pluginKey}/`)) {
      throw new PluginHostCallError(
        'invalid_params',
        `${mode}: not an app theme this plugin contributes`
      )
    }
    if (theme.base !== mode) {
      throw new PluginHostCallError('invalid_params', `${mode}: theme is a ${theme.base} theme`)
    }
    patch[mode === 'dark' ? 'pluginAppThemeDark' : 'pluginAppThemeLight'] = id
  }
  return patch
}
